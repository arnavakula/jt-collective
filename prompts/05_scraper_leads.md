# Prompt 05 — FL Treasure Hunt Scraper & Lead Ingestion

## Context

The scraper is the highest-leverage feature in v1. It runs nightly at 6 AM ET, navigates fltreasurehunt.gov (a JavaScript-rendered React app), and ingests new unclaimed property records into the `leads` table. Because Playwright cannot run inside a Next.js serverless function on Cloud Run, the scraper runs as a **separate standalone Node.js service** that is either:
- A scheduled Cloud Run Job (preferred), OR
- A Cloud Run service with a `/run` endpoint triggered by Cloud Scheduler

This prompt builds the scraper service and the leads list UI. The scraper service is a separate folder in the monorepo: `scraper/`.

---

## What to build

### 1. Scraper service — `scraper/`

Create a standalone Node.js + TypeScript service (separate `package.json`) in the `scraper/` folder.

**Dependencies:**
```bash
npm install playwright @playwright/test pg uuid
npm install -D typescript ts-node @types/pg @types/uuid @types/node
```

**Entry point:** `scraper/src/index.ts`

The scraper service exposes a simple HTTP server (using Node's built-in `http` module) on port `8081`. Two endpoints:
- `GET /health` — returns `{ status: 'ok' }` (for Cloud Run health check)
- `POST /run` — triggers a scrape run (protected by a `SCRAPER_SECRET` header matching the `SCRAPER_SECRET` env var)

When a run is triggered:
1. Create a new batch record in `batches` table with status `'running'`.
2. Launch Playwright (Chromium, headless).
3. Navigate and scrape (see scraper logic below).
4. Insert new leads.
5. Update batch record to `'completed'` with `record_count`.
6. On any unhandled error: update batch to `'failed'`, set `error_message`.

**Environment variables for scraper:**
```
DATABASE_URL=
SCRAPER_SECRET=
ALERT_EMAIL_TO=jt@jtcollective.com,turner@jtcollective.com
EMAIL_PROVIDER=none
```

### 2. Scraper logic — `scraper/src/scrape.ts`

```typescript
export async function runScrape(batchId: string): Promise<number>
```

**Target URL:** `https://www.fltreasurehunt.gov/ClaimSearch`

The site is a React SPA. Use Playwright to:

1. Launch browser with these options:
   ```typescript
   {
     headless: true,
     args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
   }
   ```

2. Navigate to the search page. Wait for the search form to load (`networkidle` or wait for a known element selector).

3. The search strategy: search by **last name wildcard or common surnames** to pull broad results. Start with a blank/wildcard search or the broadest filter the site allows. The goal is to pull ALL available records and filter them inside the CRM.

   > **Note:** fltreasurehunt.gov's search interface changes periodically. The scraper must be resilient — wrap each interaction in try/catch, log the step that failed, and surface a clear error. If the selectors break, an engineer will need to update them. Add a comment block at the top of this file: `// SELECTOR MAINTENANCE: Update selectors here if the site changes`.

4. For each search result page:
   - Extract all property records visible in the results table
   - For each record, extract:
     - `fl_property_id` — the state's property ID
     - `owner_name`
     - `property_type` (Checking, Savings, Insurance, etc.)
     - `reported_by` (holder name)
     - `value` (dollar amount — parse as float, strip `$` and commas)
     - `original_address` (if shown)
   - Click "Next page" if available, repeat until all pages are done

5. For each extracted record:
   - Skip if `fl_property_id` already exists in `leads` table (deduplication)
   - Skip if `value < 100` (configurable threshold via env var `MIN_VALUE_THRESHOLD`, default `100`)
   - Insert new lead with `status = 'scraped'`, `batch_id = batchId`

6. Return the count of new records inserted.

**Batch ID format helper:**
```typescript
function generateBatchCode(date: Date): string {
  // Format: FL-W{weekNumber}-{year}
  // e.g. FL-W20-2026
  const weekNum = getISOWeek(date); // implement simple ISO week calc
  return `FL-W${weekNum}-${date.getFullYear()}`;
}
```

### 3. Scraper Dockerfile — `scraper/Dockerfile`

```dockerfile
FROM mcr.microsoft.com/playwright:v1.44.0-jammy

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx tsc

EXPOSE 8081
CMD ["node", "dist/index.js"]
```

### 4. Manual trigger API — `app/api/scraper/trigger/route.ts`

`POST /api/scraper/trigger` — admin only.

Calls the scraper service's `/run` endpoint with the `SCRAPER_SECRET` header. The scraper URL comes from env var `SCRAPER_SERVICE_URL`.

Returns immediately with `{ message: 'Scrape run started', batchId }` — it does not wait for the scrape to complete (it's async).

### 5. Batch status API — `app/api/scraper/batches/route.ts`

`GET /api/scraper/batches` — admin only.

Returns the last 10 batches with id, batch_code, run_date, status, record_count, error_message.

### 6. Leads list page — `app/(dashboard)/leads/page.tsx`

Server component. Accessible to all roles.

**Filters (URL search params):**
- `status` — filter by lead status (multi-select)
- `confidence` — HIGH / MID / LOW
- `batch` — filter by batch_id
- `search` — text search on `owner_name`
- `page` — pagination (default page size: 50)

**Leads table columns:**
- Owner Name (link to lead detail page)
- Property Type
- Reported By (holder)
- Value (formatted as currency)
- Confidence badge (if set)
- Status badge
- Batch code
- Created date

Sort by `value DESC` by default. Allow clicking column headers to sort by that column.

**Above the table:**
- Filter bar (status multi-select, search input)
- "Total pipeline value" stat for the current filtered view
- Record count

**Empty state:** If no leads, show a message: "No leads found. Run the scraper to import records from fltreasurehunt.gov."

### 7. Leads list API — `app/api/leads/route.ts`

`GET /api/leads` — supports query params: `status`, `confidence`, `batch_id`, `search`, `page`, `sort`, `order`.

Returns paginated leads with total count. Use `COUNT(*) OVER()` window function for efficient total counting.

```sql
SELECT *, COUNT(*) OVER() as total_count
FROM leads
WHERE
  ($1::text IS NULL OR status = ANY($1::text[]))
  AND ($2::text IS NULL OR confidence = $2)
  AND ($3::uuid IS NULL OR batch_id = $3)
  AND ($4::text IS NULL OR owner_name ILIKE '%' || $4 || '%')
ORDER BY value DESC
LIMIT 50 OFFSET $5
```

---

## Done when

- `scraper/` service starts and responds to `GET /health`
- `POST /run` with correct `SCRAPER_SECRET` launches a Playwright scrape and inserts records
- New leads appear in the `leads` table with correct `batch_id`
- Records with duplicate `fl_property_id` are skipped
- Admin can trigger a manual scrape from the dashboard
- Leads list page shows all leads with filters working
- Pagination works correctly
