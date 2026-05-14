# Prompt 01 — Project Setup & Infrastructure

## Context

You are building the JT Collective CRM — an internal lead management and claim recovery system for a Florida-based unclaimed property finder firm. The app is a full-stack Next.js 14 application backed by a PostgreSQL database on Google Cloud SQL, containerized for deployment on Google Cloud Run.

## Your task

Scaffold the complete project from scratch. Do everything in this prompt before moving on.

---

## Stack

- **Framework:** Next.js 14 (App Router)
- **Language:** TypeScript throughout — no plain JS files
- **Styling:** Tailwind CSS
- **Database:** PostgreSQL on Google Cloud SQL (connection via `DATABASE_URL` env var using `pg` or `postgres` npm package — no Prisma ORM, use raw SQL with a thin query helper)
- **Auth:** Custom JWT-based auth (no Supabase — we are on Google Cloud). Use `jose` for JWT signing/verification and `bcryptjs` for password hashing. Store sessions in an `httpOnly` cookie named `jtcrm_session`.
- **PDF generation:** `@react-pdf/renderer` for letter and agreement PDFs
- **Deployment:** Google Cloud Run (containerized). Must include a production-ready `Dockerfile`.

---

## What to build

### 1. Initialize the project

```bash
npx create-next-app@latest jtcrm --typescript --tailwind --app --no-src-dir --import-alias "@/*"
```

Then install dependencies:

```bash
npm install pg bcryptjs jose uuid
npm install -D @types/pg @types/bcryptjs @types/uuid
npm install @react-pdf/renderer
npm install clsx
```

### 2. Environment variables

Create `.env.local` with these keys (leave values as placeholders):

```
DATABASE_URL=postgres://user:password@host:5432/jtcrm
JWT_SECRET=replace_with_32_char_secret
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

Create `.env.example` with the same keys (no values). Add `.env.local` to `.gitignore`.

### 3. Database connection helper

Create `lib/db.ts` — a singleton PostgreSQL pool using the `pg` library. Export:
- `query(text, params)` — executes a parameterized query, returns rows
- `getClient()` — returns a pool client for transactions

Use connection pooling appropriate for Cloud Run (max 10 connections).

### 4. Auth helpers

Create `lib/auth.ts` with:
- `hashPassword(password: string): Promise<string>` — bcrypt with salt rounds 12
- `verifyPassword(password: string, hash: string): Promise<boolean>`
- `signToken(payload: object): Promise<string>` — signs a JWT with 30-minute expiry using `JWT_SECRET`
- `verifyToken(token: string): Promise<any>` — verifies and returns payload, throws on invalid
- `getSession(request: Request): Promise<SessionUser | null>` — reads `jtcrm_session` cookie, verifies token, returns user object or null

Define and export a `SessionUser` type: `{ id: string; email: string; role: 'admin' | 'employee'; name: string }`

### 5. Middleware

Create `middleware.ts` at the project root. Protect all routes under `/dashboard/*` and `/api/*` (except `/api/auth/*`). If no valid session cookie, redirect to `/login` for page routes or return `401` for API routes.

### 6. Database schema migrations

Create `lib/migrations/001_initial_schema.sql` with the full schema for all 11 tables:

**users**
```sql
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'employee')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  invited_by UUID REFERENCES users(id),
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

**user_invites**
```sql
CREATE TABLE user_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  token TEXT UNIQUE NOT NULL,
  invited_by UUID NOT NULL REFERENCES users(id),
  method TEXT NOT NULL CHECK (method IN ('email_link', 'set_now')),
  temp_password_hash TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

**batches**
```sql
CREATE TABLE batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_code TEXT UNIQUE NOT NULL,
  run_date DATE NOT NULL,
  record_count INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
  error_message TEXT,
  triggered_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

**leads**
```sql
CREATE TABLE leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fl_property_id TEXT UNIQUE NOT NULL,
  property_type TEXT,
  reported_by TEXT,
  value DECIMAL(12, 2),
  owner_name TEXT NOT NULL,
  original_address TEXT,
  confirmed_address TEXT,
  confirmed_phone TEXT,
  confidence TEXT CHECK (confidence IN ('HIGH', 'MID', 'LOW')),
  status TEXT NOT NULL DEFAULT 'scraped' CHECK (status IN (
    'scraped', 'enriching', 'ready', 'mailed_1st', 'mailed_2nd',
    'mailed_final', 'responded', 'signed', 'claim_filed', 'paid',
    'closed', 'archived', 'no_response', 'deceased'
  )),
  deceased BOOLEAN NOT NULL DEFAULT FALSE,
  batch_id UUID REFERENCES batches(id),
  assigned_to UUID REFERENCES users(id),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

**letter_templates**
```sql
CREATE TABLE letter_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('first_notice', 'second_notice', 'final_notice')),
  subject TEXT NOT NULL,
  body_html TEXT NOT NULL,
  cadence_day INTEGER NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

**letter_sends**
```sql
CREATE TABLE letter_sends (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES leads(id),
  template_id UUID NOT NULL REFERENCES letter_templates(id),
  sent_at TIMESTAMPTZ,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  operator_id UUID NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'printed', 'mailed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

**calls**
```sql
CREATE TABLE calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID REFERENCES leads(id),
  line TEXT NOT NULL CHECK (line IN ('jt', 'turner', 'other')),
  answered_by UUID NOT NULL REFERENCES users(id),
  call_direction TEXT NOT NULL DEFAULT 'inbound' CHECK (call_direction IN ('inbound', 'outbound')),
  call_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT,
  callback_required BOOLEAN NOT NULL DEFAULT FALSE,
  callback_due_at TIMESTAMPTZ,
  callback_completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

**agreements**
```sql
CREATE TABLE agreements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL UNIQUE REFERENCES leads(id),
  fee_percent DECIMAL(5,2) NOT NULL CHECK (fee_percent <= 30),
  claim_amount DECIMAL(12,2) NOT NULL,
  fee_amount DECIMAL(12,2) GENERATED ALWAYS AS (claim_amount * fee_percent / 100) STORED,
  net_amount DECIMAL(12,2) GENERATED ALWAYS AS (claim_amount - (claim_amount * fee_percent / 100)) STORED,
  ssn_tin_encrypted TEXT,
  claimant_signed_at TIMESTAMPTZ,
  signed_pdf_path TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

**claims**
```sql
CREATE TABLE claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id UUID NOT NULL REFERENCES agreements(id),
  submitted_at TIMESTAMPTZ,
  state_claim_number TEXT,
  status TEXT NOT NULL DEFAULT 'preparing' CHECK (status IN (
    'preparing', 'submitted', 'under_review', 'additional_docs_requested',
    'approved', 'paid', 'denied', 'closed'
  )),
  status_notes TEXT,
  payout_amount DECIMAL(12,2),
  payout_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

**documents**
```sql
CREATE TABLE documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES leads(id),
  doc_type TEXT NOT NULL CHECK (doc_type IN (
    'government_id', 'proof_of_address', 'signed_agreement',
    'death_certificate', 'probate_document', 'other'
  )),
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

**audit_log**
```sql
CREATE TABLE audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id),
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  before_state JSONB,
  after_state JSONB,
  ip_address TEXT,
  notes TEXT
);
-- No UPDATE or DELETE allowed on audit_log — enforce via app layer and DB role
```

Also add indexes:
```sql
CREATE INDEX idx_leads_status ON leads(status);
CREATE INDEX idx_leads_batch_id ON leads(batch_id);
CREATE INDEX idx_leads_assigned_to ON leads(assigned_to);
CREATE INDEX idx_audit_log_entity ON audit_log(entity_type, entity_id);
CREATE INDEX idx_audit_log_user ON audit_log(user_id);
CREATE INDEX idx_letter_sends_lead ON letter_sends(lead_id);
CREATE INDEX idx_calls_lead ON calls(lead_id);
CREATE INDEX idx_calls_callback ON calls(callback_required, callback_due_at) WHERE callback_required = TRUE AND callback_completed = FALSE;
```

### 7. Migration runner

Create `lib/migrations/run.ts` — a simple script that reads and executes all `.sql` files in the migrations folder in order. Run it with `npx ts-node lib/migrations/run.ts`.

### 8. Audit log helper

Create `lib/audit.ts` with a single exported function:

```typescript
logAction(params: {
  userId: string | null;    // null for system actions
  action: string;
  entityType: string;
  entityId: string;
  before?: object;
  after?: object;
  ipAddress?: string;
  notes?: string;
}): Promise<void>
```

This inserts a row into `audit_log`. It should never throw — wrap in try/catch and `console.error` on failure so it never breaks the calling flow.

### 9. Seed script

Create `lib/seed.ts` — seeds two admin users:
- JT Lallak: `jt@jtcollective.com`, role `admin`
- Turner Sambrook: `turner@jtcollective.com`, role `admin`

Both get a temporary password `ChangeMe123!` (hashed). Print a warning to stdout reminding that passwords must be changed on first login.

Also seed the three default letter templates (body text can be placeholder lorem ipsum for now — templates will be edited in the UI):
- First Notice (cadence_day: 0)
- Second Notice (cadence_day: 14)
- Final Notice (cadence_day: 28)

### 10. Dockerfile

Create a production-ready `Dockerfile`:

```dockerfile
FROM node:20-alpine AS base

FROM base AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production

FROM base AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
USER nextjs
EXPOSE 8080
ENV PORT=8080
CMD ["node", "server.js"]
```

Add `output: 'standalone'` to `next.config.ts`.

### 11. Basic project structure

Ensure the following folder structure exists (create empty `index.ts` or `.gitkeep` files as needed):

```
app/
  (auth)/
    login/
      page.tsx
  (dashboard)/
    layout.tsx
    dashboard/
      page.tsx
    leads/
      page.tsx
    team/
      page.tsx
    letters/
      page.tsx
    calls/
      page.tsx
    audit/
      page.tsx
components/
  ui/           (shared UI components)
  layout/       (sidebar, header, etc.)
lib/
  db.ts
  auth.ts
  audit.ts
  migrations/
types/
  index.ts      (shared TypeScript types matching DB schema)
```

Define TypeScript types in `types/index.ts` for every table (Lead, User, Batch, LetterTemplate, LetterSend, Call, Agreement, Claim, Document, AuditLogEntry).

---

## Done when

- `npm run dev` starts without errors
- `npx ts-node lib/migrations/run.ts` creates all tables against a real or local Postgres instance
- `npx ts-node lib/seed.ts` inserts the two admin users and three letter templates
- `docker build` completes successfully
- Middleware redirects unauthenticated requests to `/login`
