# Prompt 10 — Audit Log Viewer, Final Wiring & Deployment

## Context

This is the final prompt. It builds the audit log viewer, wires up any remaining gaps, and prepares the app for deployment to Google Cloud Run with Google Cloud SQL.

---

## What to build

### 1. Audit log viewer — `app/(dashboard)/audit/page.tsx`

Server component. Admin only — redirect non-admins.

**Filters (URL search params):**
- `user_id` — filter by user
- `entity_type` — leads / agreements / users / calls / letter_sends / claims
- `action` — created / updated / submitted / deleted / sent / login / logout
- `from_date` — date range start
- `to_date` — date range end
- `entity_id` — filter to a specific record (deep-link from lead detail History tab)
- `page` — pagination (page size: 100)

**Fetch query:**
```sql
SELECT
  al.*,
  u.first_name || ' ' || u.last_name as user_name,
  u.role as user_role
FROM audit_log al
LEFT JOIN users u ON al.user_id = u.id
WHERE
  ($1::uuid IS NULL OR al.user_id = $1)
  AND ($2::text IS NULL OR al.entity_type = $2)
  AND ($3::text IS NULL OR al.action = $3)
  AND ($4::timestamptz IS NULL OR al.timestamp >= $4)
  AND ($5::timestamptz IS NULL OR al.timestamp <= $5)
  AND ($6::uuid IS NULL OR al.entity_id = $6)
ORDER BY al.timestamp DESC
LIMIT 100 OFFSET $7
```

**Table layout:**
- Timestamp (formatted: "May 14, 2026 at 2:34 PM")
- User (avatar + name + role badge — "System" for null user_id)
- Action (verb badge — color-coded: created=green, updated=blue, deleted=red, login=gray, etc.)
- Entity type + Entity ID (entity_id shown as truncated UUID with copy-to-clipboard)
- Description (human-readable summary generated from action + entity_type + before/after)
- "View Changes" expander — shows before/after JSON diff when clicked (only for 'updated' actions)

**Human-readable descriptions:**
```typescript
function describeAction(entry: AuditLogEntry): string {
  const who = entry.user_name ?? 'System';
  switch (entry.entity_type) {
    case 'leads':
      if (entry.action === 'created') return `${who} added a new lead`;
      if (entry.action === 'updated') return `${who} updated a lead`;
      return `${who} ${entry.action} a lead`;
    case 'agreements':
      return `${who} ${entry.action} a Recovery Agreement`;
    case 'users':
      if (entry.action === 'created') return `${who} created a user account`;
      return `${who} ${entry.action} a user account`;
    case 'calls':
      return `${who} logged a call`;
    case 'letter_sends':
      return `${who} queued/sent a letter`;
    default:
      return `${who} performed ${entry.action} on ${entry.entity_type}`;
  }
}
```

**Before/After diff view:**
When the user clicks "View Changes" on an `updated` entry, show a two-column diff:
- Left: `before` JSON keys/values
- Right: `after` JSON keys/values
- Highlight changed fields in yellow
- Hide fields where before === after

**Export button:**
"Export to CSV" — calls `GET /api/audit/export` which generates a CSV of the current filtered view (no pagination limit on export) and returns it as a file download.

### 2. Audit log export API — `app/api/audit/export/route.ts`

Admin only. Runs the same filtered query without pagination limit. Generates CSV using simple string concatenation (no library needed):

```typescript
const headers = ['Timestamp', 'User', 'Role', 'Action', 'Entity Type', 'Entity ID', 'IP Address', 'Notes'];
const rows = entries.map(e => [
  e.timestamp,
  e.user_name ?? 'System',
  e.user_role ?? '',
  e.action,
  e.entity_type,
  e.entity_id ?? '',
  e.ip_address ?? '',
  e.notes ?? ''
]);
const csv = [headers, ...rows].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
```

Return with headers: `Content-Type: text/csv`, `Content-Disposition: attachment; filename="audit-log-{date}.csv"`.

### 3. Lead detail — History tab

Add a sixth tab to the Lead detail page: **History**.

Shows all audit_log entries where `entity_id = lead.id` OR where any related entity (agreement, letter_sends, calls, documents for this lead) was affected.

Use a UNION query:
```sql
SELECT al.* FROM audit_log al WHERE al.entity_id = $1
UNION
SELECT al.* FROM audit_log al
  JOIN letter_sends ls ON al.entity_id = ls.id AND ls.lead_id = $1
UNION
SELECT al.* FROM audit_log al
  JOIN calls c ON al.entity_id = c.id AND c.lead_id = $1
UNION
SELECT al.* FROM audit_log al
  JOIN agreements a ON al.entity_id = a.id AND a.lead_id = $1
ORDER BY timestamp DESC
```

Show in a simple timeline format (date on left, description on right).

### 4. Wiring audit log on all remaining actions

Audit every action that wasn't already logged in earlier prompts. Review all API routes and ensure `logAction()` is called for:

- `POST /api/calls` (action: 'created', entityType: 'calls')
- `POST /api/calls/[id]/complete` (action: 'updated')
- `POST /api/agreements` (action: 'created')
- `POST /api/agreements/[id]/upload-signed` (action: 'updated')
- `POST /api/claims` (action: 'created')
- `PATCH /api/claims/[id]` (action: 'updated')
- `POST /api/letters/generate-batch` (action: 'sent', entityType: 'letter_sends', once per letter)
- `PATCH /api/letters/templates/[id]` (action: 'updated', entityType: 'letter_templates')
- Cadence engine automated actions (action: 'created', user_id: null)

### 5. Final wiring — missing pieces

Ensure these cross-cutting concerns are complete:

**Session refresh:** The JWT expires in 30 minutes. Add a client-side interval (every 25 minutes) that calls `POST /api/auth/refresh` to issue a new token. Create that endpoint — it reads the current valid session and issues a fresh JWT with a new 30-minute expiry.

**Error boundary:** Add a global `error.tsx` in the dashboard layout that shows a clean error page instead of a Next.js stack trace in production.

**Not found page:** `not-found.tsx` at the app root.

**Loading states:** Add `loading.tsx` files in each major route folder showing a skeleton loader (use Tailwind's `animate-pulse` on placeholder divs).

**IP address capture:** In all API routes that call `logAction()`, pass the IP from the request headers:
```typescript
const ip = request.headers.get('x-forwarded-for')?.split(',')[0] ?? request.headers.get('x-real-ip') ?? 'unknown';
```

---

### 6. Google Cloud deployment setup

#### Cloud SQL (PostgreSQL)

Create `docs/deployment.md` with instructions:

```markdown
## Google Cloud SQL Setup

1. Create a PostgreSQL 15 instance in Cloud SQL
2. Create database: `jtcrm`
3. Create user with password
4. Whitelist Cloud Run service account
5. Use Cloud SQL Auth Proxy for local development:
   cloud_sql_proxy -instances=PROJECT:REGION:INSTANCE=tcp:5432

DATABASE_URL format for Cloud Run (via Unix socket):
postgresql://USER:PASSWORD@/jtcrm?host=/cloudsql/PROJECT:REGION:INSTANCE
```

#### Cloud Run deployment

Add a `cloudbuild.yaml` for CI/CD:

```yaml
steps:
  # Build main app
  - name: 'gcr.io/cloud-builders/docker'
    args: ['build', '-t', 'gcr.io/$PROJECT_ID/jtcrm-web:$COMMIT_SHA', '.']
  
  # Build scraper
  - name: 'gcr.io/cloud-builders/docker'
    args: ['build', '-t', 'gcr.io/$PROJECT_ID/jtcrm-scraper:$COMMIT_SHA', './scraper']
  
  # Push images
  - name: 'gcr.io/cloud-builders/docker'
    args: ['push', 'gcr.io/$PROJECT_ID/jtcrm-web:$COMMIT_SHA']
  - name: 'gcr.io/cloud-builders/docker'
    args: ['push', 'gcr.io/$PROJECT_ID/jtcrm-scraper:$COMMIT_SHA']
  
  # Deploy web app
  - name: 'gcr.io/google.com/cloudsdktool/cloud-sdk'
    entrypoint: gcloud
    args:
      - run
      - deploy
      - jtcrm-web
      - --image=gcr.io/$PROJECT_ID/jtcrm-web:$COMMIT_SHA
      - --region=us-east1
      - --platform=managed
      - --add-cloudsql-instances=$PROJECT_ID:us-east1:jtcrm-db
      - --set-env-vars=NODE_ENV=production
      - --min-instances=1
      - --max-instances=10
      - --memory=1Gi
  
  # Deploy scraper
  - name: 'gcr.io/google.com/cloudsdktool/cloud-sdk'
    entrypoint: gcloud
    args:
      - run
      - deploy
      - jtcrm-scraper
      - --image=gcr.io/$PROJECT_ID/jtcrm-scraper:$COMMIT_SHA
      - --region=us-east1
      - --platform=managed
      - --add-cloudsql-instances=$PROJECT_ID:us-east1:jtcrm-db
      - --memory=2Gi
      - --cpu=2
      - --no-allow-unauthenticated
```

#### Cloud Scheduler setup (docs only)

Document two scheduler jobs to create in GCP console:

1. **Nightly scrape:** `0 6 * * *` (6 AM ET = 11 AM UTC) → POST `{SCRAPER_SERVICE_URL}/run` with `Authorization: Bearer {SCRAPER_SECRET}` header.

2. **Cadence processing:** `0 7 * * *` (7 AM ET = 12 PM UTC) → POST `{APP_URL}/api/cron/cadence` with `x-cron-secret: {CRON_SECRET}` header.

#### Required environment variables — full list

Create `docs/env-vars.md` documenting every env var needed in production:

```
# Database
DATABASE_URL=postgresql://user:pass@/jtcrm?host=/cloudsql/project:region:instance

# Auth
JWT_SECRET=                    # 32+ char random string
ENCRYPTION_KEY=                # 64 hex chars (32 bytes) for SSN/TIN encryption

# App
NEXT_PUBLIC_APP_URL=           # https://your-cloud-run-url.run.app

# Storage
GCS_BUCKET_NAME=               # Google Cloud Storage bucket name

# Email
EMAIL_PROVIDER=smtp            # or 'none' for local dev
SMTP_HOST=
SMTP_PORT=
SMTP_USER=
SMTP_PASS=
FROM_EMAIL=noreply@jtcollective.com

# Scraper
SCRAPER_SERVICE_URL=           # Internal Cloud Run URL for scraper
SCRAPER_SECRET=                # Shared secret for scraper auth
MIN_VALUE_THRESHOLD=100        # Minimum property value to import

# Cron
CRON_SECRET=                   # Secret for cadence cron endpoint

# Representative credentials (can also be set via Settings UI)
REP_NAME=
REP_ADDRESS=
REP_EMAIL=
REP_PHONE=
REP_LICENSE_NUMBER=
REP_LICENSE_TYPE=
```

---

## Done when

- Audit log viewer loads with filters working
- Before/after diff viewer shows changed fields
- CSV export downloads correctly
- Lead History tab shows all actions across related entities
- Session refresh works client-side
- Error and loading states exist for all major routes
- `cloudbuild.yaml` builds and deploys both services
- `docs/deployment.md` and `docs/env-vars.md` are complete
- The application is fully functional end-to-end:
  - Login → Dashboard → Trigger Scrape → Enrich Lead → Letters Queued → Print Batch PDF → Log Call → Create Agreement → Track Claim → View Audit Log
