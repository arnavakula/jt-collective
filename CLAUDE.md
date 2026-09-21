# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

JT Collective CRM — a Florida unclaimed-property ("treasure hunt") recovery workflow tool. It scrapes leads from `fltreasurehunt.gov`, enriches them, runs a timed direct-mail letter cadence, tracks calls/callbacks, generates FL 717.135-compliant Recovery Agreements, and files/tracks claims — all under an immutable audit log. There is **no test suite**; verification is manual (see `docs/deployment.md` §7).

## Commands

Web app (repo root):
```sh
npm run dev      # next dev (localhost:3000)
npm run build    # next build
npm run lint     # next lint (eslint-config-next)
npm start        # next start (prod)
```

Database — runs against `DATABASE_URL` (loaded from `.env.local` by the migration runner):
```sh
npx ts-node lib/migrations/run.ts   # apply pending SQL migrations in lib/migrations/ (tracked in schema_migrations)
npx ts-node lib/seed.ts             # bootstrap admin users (JT, Turner; temp pw ChangeMe123!) + 3 letter templates
```

Scraper (separate package + Docker image, in `scraper/`):
```sh
cd scraper && npm run dev    # ts-node src/index.ts — HTTP server on :8081
npm run build && npm start   # tsc -> node dist/index.js
```

## Architecture

Two independently-deployed Cloud Run services backed by one Cloud SQL (Postgres) instance and one GCS bucket:

- **`jtcrm-web`** — this Next.js 14 App Router project (UI + API routes).
- **`jtcrm-scraper`** — `scraper/`, a standalone Playwright service. Triggered by Cloud Scheduler (`POST /run`, gated by `x-scraper-secret`/`SCRAPER_SECRET`). It responds `202` immediately and runs the scrape in the background, writing a row to `batches` and inserting `leads`.

CI/CD: `cloudbuild.yaml` builds both images and deploys to `us-east1` on push to main. `jtcrm-scraper` is `--no-allow-unauthenticated` (Scheduler-only); `jtcrm-web` is public and relies on its own JWT auth.

### Auth (three layers — keep them in sync)
JWT (HS256, `jose`) signed with `JWT_SECRET`, stored in the `jtcrm_session` cookie, 30-min TTL (`SESSION_TTL` in `lib/auth.ts`). Client refreshes every 25 min via `components/audit/SessionRefresher.tsx`.
1. `middleware.ts` — coarse gate. Redirects unauthenticated page requests to `/login`, returns 401 for `/api/*`. Note its matcher **excludes `/api/auth/*`**; add any other public API path there too.
2. `lib/api-auth.ts` — `requireSession()` / `requireAdmin()`. Every API route handler must start by calling one of these and returning `auth.response` on the `'response' in auth` branch. This is the real authorization layer (role checks live here, not in middleware).
3. `lib/auth.ts` — token sign/verify + `SessionUser` shape (`{ id, email, role: 'admin'|'employee', name }`).

### Data layer
`lib/db.ts` exposes a singleton `pg.Pool` (`getPool()`), `query<T>()` for one-shots, and `getClient()` for transactions (BEGIN/COMMIT/ROLLBACK — see `lib/cadence.ts` for the pattern). Schema is plain SQL in `lib/migrations/` (`001_initial_schema.sql` is the full 11-table base; later files are incremental). There is no ORM — write SQL directly with parameterized queries.

### Lead lifecycle
`leads.status` is a CHECK-constrained state machine:
`scraped → enriching → ready → mailed_1st → mailed_2nd → mailed_final → responded → signed → claim_filed → paid → closed/archived`, plus `no_response` and `deceased`. Most status transitions are side-effects of workflow actions (queuing/mailing letters, recording claims) and must be mirrored in `audit_log`.

### Letter cadence engine
`lib/cadence.ts::processCadence()` is invoked by `POST /api/cron/cadence` (gated by `CRON_SECRET` via `x-cron-secret` or `Authorization: Bearer`), scheduled daily. In one transaction it: queues First Notices for `ready` leads; queues Second/Final Notices 14 days after the prior notice's `status='mailed'` + `sent_at`; auto-moves `mailed_final` leads to `no_response` at day +42. **The cascade keys off `letter_sends.status = 'mailed'`** — printing alone (`status='printed'`) does not advance it. Operators close the gap on the Print Queue tab's **Awaiting mailing** list, which calls `POST /api/letters/mark-mailed` (`app/api/letters/mark-mailed/route.ts`) to flip `printed → mailed` and re-stamp `sent_at = NOW()` so the 14-day clock runs from the actual mail date.

### Letters & compliance
`lib/letters/compliance.ts` enforces FL 717.135(6): `BANNED_PATTERNS` rejects fee %, "contract", "contingency", "recovery agreement", etc. Run `isCompliant()` on template bodies before save. `lib/letters/substitute.ts` does placeholder substitution; PDFs render via `@react-pdf/renderer` (`lib/pdf/`) and batch to GCS (`lib/storage.ts`, `print-batches/{date}-batch.pdf`).

### Agreements, claims & SSN encryption
`lib/crypto.ts` — AES-256-GCM via `ENCRYPTION_KEY` (exactly 64 hex chars / 32 bytes; `openssl rand -hex 32`). SSN/TIN is stored only as `agreements.ssn_tin_encrypted`; `/api/agreements` returns 503 if the key is unset. **Never log decrypted values; never rotate `ENCRYPTION_KEY` after agreements exist** without a re-encryption migration. Recovery Agreement PDFs (`lib/pdf/agreement.tsx`) are FL 717.135 disclosure replicas pending legal review and require the representative fields in the `settings` KV table to be filled first.

### Audit log
`lib/audit.ts::logAction()` is best-effort (swallows its own errors) and append-only — every mutating action writes a row. The `audit_log` table must never receive UPDATE/DELETE; immutability is currently app-enforced only.

## Conventions
- App Router throughout: route handlers are `app/api/**/route.ts` exporting `GET`/`POST`/etc.; pages are server components by default with `loading.tsx`/`error.tsx` siblings. Route groups `(auth)` and `(dashboard)` set their own layouts.
- Import alias `@/*` maps to the repo root (`tsconfig.json`).
- Shared UI primitives live in `components/ui/`; feature components are grouped by domain (`components/leads/`, `components/letters/`, etc.).
- The `prompts/` dir contains the original build spec (01–10); README "Pending setup" sections track deferred work per prompt — consult them before touching cadence, agreements, or deployment.

## Lead ingestion (important)
Leads are ingested from **Florida's official unclaimed-property data file**, not by scraping.
Direct scraping of fltreasurehunt.gov / claimyourcashfl.gov is not viable: it's an Azure AD B2C-
authenticated JSON API (`upmisprodextapi.fldfs.com`) behind an F5 WAF, `fp-clientlib` fingerprinting,
and a **conditional reCAPTCHA** (fires even on a single automated search). The Playwright service in
`scraper/` is superseded and inserts 0 records.

Two ingestion entry points, both streaming the file through the shared `lib/import/bulk.ts` engine
(batched `INSERT … ON CONFLICT`, memory-bounded):
- **Manual/large:** the CLI `scripts/import-bulk.ts` (run via the Cloud SQL proxy) and the `/import`
  page's **Bulk import** card (`POST /api/leads/import-bulk`).
- **Automated (no upload):** `lib/import/fetch.ts::bulkImportFromSource()` pulls a configured
  `BULK_DATA_URL` and imports it — on demand via `POST /api/leads/fetch-bulk` (the **Fetch latest
  leads** button, `components/leads/ScrapeButton.tsx`) or on a schedule via `POST /api/cron/import-bulk`
  (gated by `CRON_SECRET`). Column mapping (incl. FL/NAUPA composite name/address) lives in
  `lib/import/columns.ts`. Requires `BULK_DATA_URL` (+ optional `BULK_DATA_AUTH_HEADER`) in the env.

Note: `middleware.ts`'s matcher excludes `/api/cron/*` so Cloud Scheduler can reach cron routes without
a session cookie (they self-gate on `CRON_SECRET`).

## Environment
Required: `DATABASE_URL`, `JWT_SECRET`. Feature-gated: `ENCRYPTION_KEY` (agreements), `CRON_SECRET` (cadence cron), `SCRAPER_SECRET` (scraper trigger), `GCS_BUCKET_NAME` (PDF storage), `NEXT_PUBLIC_APP_URL`, `EMAIL_PROVIDER`/`FROM_EMAIL`/SMTP vars (`lib/email.ts`). Full list in `docs/env-vars.md`; deploy details in `docs/deployment.md`. Local config goes in `.env.local`.
