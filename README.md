This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Pending setup (post Prompt 07 — Letters & Cadence)

These steps are deferred until ready to run:

- [ ] Apply migration `lib/migrations/002_letters_cadence.sql` (makes `letter_sends.operator_id` nullable, adds two indexes). Run via `npx ts-node lib/migrations/run.ts` (or the project's migration script).
- [ ] Add `CRON_SECRET=<random-string>` to `.env.local` (and to the deployed Cloud Run env).
- [ ] Schedule Google Cloud Scheduler to `POST` to `/api/cron/cadence` daily at 6 AM ET. Include header `x-cron-secret: <value>` (or `Authorization: Bearer <value>`).
- [ ] Verify `GCS_BUCKET_NAME` is set so batch PDFs upload to `print-batches/{date}-batch.pdf`. Without it, `lib/storage.ts` logs a warning and returns a `gs://unconfigured/...` URL.
- [ ] Edit the seeded First/Second/Final Notice templates (Letters → Templates tab, admin only) to replace the placeholder Lorem ipsum bodies with production copy. The compliance gate blocks fee %, "contract", "recovery agreement", contingency, etc. (FL 717.135(6)).
- [ ] Manual smoke test: queue a letter from a lead detail page → confirm it appears in Print Queue → "Generate PDF Batch" → confirm PDF downloads, lead advances to `mailed_1st`, and `letter_sends.status = 'printed'`.
- [x] **RESOLVED (Prompt 13):** `letter_sends.status` now transitions `printed → mailed` via the **Awaiting mailing** section on the Letters → Print Queue tab (`components/letters/AwaitingMailingClient.tsx` → `POST /api/letters/mark-mailed`). Marking mailed re-stamps `sent_at = NOW()` so the cadence's Day 14 / 28 / 42 logic counts from the actual mail date. This is a manual confirmation step (an operator clicks "Mark as mailed" after a batch goes out) — the cadence cascade does not advance until they do. No auto-timeout/reminder exists yet if they forget.

## Pending setup (post Prompt 08 — Calls & Callback Triage)

These items are deferred for you to address later:

- [ ] Manual smoke test: use the floating "Log call" button on every dashboard page, log calls with and without a callback, mark the callback complete, and verify the dashboard's "Pending Callbacks" tile reflects the live count.
- [ ] Verify on a Lead detail → Calls tab that the "Log a call" button opens the modal with the lead pre-filled and the lead field locked.
- [ ] `LogCallModal` callback due date currently fixes the time at 17:00 local (so the API's "must be in the future" check passes for any future calendar date). If you want a precise time-of-day picker (datetime-local instead of date) for callbacks, change the field type in `components/calls/LogCallModal.tsx`.
- [ ] The Callbacks tab does not currently auto-refresh as time crosses midnight — overdue/today badges only update on navigation/refresh. Acceptable for now; revisit if operators leave the page open all day.
- [ ] Lead typeahead in the modal hits `GET /api/leads?search=…`, which returns the standard 50-row page; the modal slices to 10 client-side. If you want server-side `limit=10`, extend `fetchLeads` to accept a limit and thread it through `app/api/leads/route.ts`.
- [ ] Decide whether non-admin employees should be allowed to log calls on behalf of admins (e.g., logging a call JT took). Currently blocked server-side; relax in `app/api/calls/route.ts` if needed.

## Pending setup (post Prompt 09 — Agreements, SSN encryption, Claims)

These items are deferred for you to address later:

- [ ] Apply migration `lib/migrations/003_settings_table.sql` (creates `settings` KV table; adds `idx_claims_agreement`). Re-run the migration script.
- [ ] Add `ENCRYPTION_KEY` to `.env.local` and to your Cloud Run env. Must be exactly 64 hex characters (32 bytes). Generate with: `openssl rand -hex 32`. Without it, `/api/agreements` returns 503.
- [ ] After deploy, log in as admin → Settings page → fill in all six representative fields (REP_NAME, REP_ADDRESS, REP_EMAIL, REP_PHONE, REP_LICENSE_NUMBER, REP_LICENSE_TYPE). Recovery Agreements cannot be generated until these are complete (UI and `/api/agreements` both gate on it).
- [ ] **Legal review:** the generated PDF is a *replica* of the FL 717.135 disclosures, not the literal FL-DFS form. Have Florida counsel review `lib/pdf/agreement.tsx` before any agreement is filed. Treat all early outputs as drafts (banner says so).
- [ ] **E-signature path:** v1 uses wet signatures. When the approved e-sign product is selected, replace `SignedAgreementUpload` with the integration and keep the manual upload as a fallback.
- [ ] The `claim_amount` we send to `/api/agreements` is a JS number — fine for amounts up to ~$9 quadrillion, but if you ever need 4+ decimal precision use a string + numeric column instead. Currently `agreements.claim_amount` is `DECIMAL(12,2)`.
- [ ] **SSN handling:** decryption is only used when re-rendering the PDF (currently no such flow — POST renders inline using the plaintext from the request). If you later add a "re-download PDF" or "view SSN" path, make sure it never logs the decrypted value and uses `requireAdmin`. The `GET /api/agreements/[id]/pdf` endpoint only returns the signed PDF URL — not the unsigned one — so SSNs aren't re-rendered after creation.
- [ ] Manual smoke test sequence: Settings → fill rep info → open a lead in `responded` status → Agreement tab → fill form → confirm PDF downloads with all FL 717.135 disclosures → upload the signed scan → confirm lead status moves `signed` → Record claim → cycle status through `submitted` → `paid` → confirm lead status reaches `paid`.
- [ ] Decide whether the original (unsigned) Recovery Agreement PDF should be persistently retrievable. Currently it's uploaded to `agreements/{lead_id}/{uuid}.pdf` in GCS and the path is included in the audit_log entry, but it's not stored on the `agreements` row — so retrieval requires either an audit-log lookup or re-rendering with the SSN, which we no longer have in plaintext. If retrieval matters, add an `unsigned_pdf_path` column.

## Pending setup (post Prompt 10 — Audit viewer, polish & deployment)

These items are deferred for you to address later:

- [ ] Wire `cloudbuild.yaml` to a Cloud Build trigger on the main branch. Confirm the build SA has Cloud Run admin + service-account-user + storage admin (push to GCR).
- [ ] Provision the Cloud SQL instance (`jtcrm-db` in `us-east1` to match `cloudbuild.yaml`) and the GCS bucket. Update the instance name in `cloudbuild.yaml` if it differs.
- [ ] Configure the two Cloud Scheduler jobs documented in `docs/deployment.md` (scrape 6 AM ET, cadence 7 AM ET). Use OIDC auth so `jtcrm-scraper` can stay `--no-allow-unauthenticated`.
- [ ] Set every variable in `docs/env-vars.md` in production via Secret Manager. `ENCRYPTION_KEY=$(openssl rand -hex 32)`; do NOT rotate it after agreements have been signed without a re-encryption migration (SSNs in `agreements.ssn_tin_encrypted` will become unreadable).
- [ ] Decide whether `jtcrm-web` should be `--no-allow-unauthenticated` and sit behind IAP / Cloudflare Access. Currently `cloudbuild.yaml` leaves it public; the app's own JWT auth is the only gate.
- [ ] Add a database role with no UPDATE/DELETE on `audit_log` and use that role for normal queries, so audit-log immutability is enforced at the DB level (currently only enforced at the app layer).
- [ ] Manual end-to-end smoke test (see `docs/deployment.md` step 7): login → scrape → enrich → letter print → call log → agreement → claim → audit log. Confirm the History tab on a lead shows the full sequence and that CSV export downloads correctly.
- [ ] Session refresh runs every 25 minutes on the client; if a user closes the tab and reopens it after 30 minutes they'll need to re-login. Consider extending `SESSION_TTL` (currently 30 min in `lib/auth.ts`) or adding a "remember me" longer-lived refresh token if that's painful in daily use.
- [ ] The audit viewer doesn't expose a user filter dropdown (it accepts `?user_id=` directly via deep-link). If JT/Turner want to slice by operator, add a user-select chip group in `components/audit/AuditFilters.tsx` backed by `/api/users`.
- [ ] After deploying, set `NEXT_PUBLIC_APP_URL` and rebuild — anywhere we hard-code `https://www.fltreasurehunt.gov/...` deep links is fine, but anything that depends on the app's own URL (invite emails, agreement download links) needs it.

## Pending setup (post Prompt 11 — Bulk import & IDI verification)

Adds: bulk lead import, an IDI export/import round-trip, and heir-addressed letters.
New flow reuses the status machine: `scraped → enriching` (exported to IDI) `→ ready` (IDI
results imported = verified). Admin UI at **/import**. These items are deferred for you:

- [ ] Apply migration `lib/migrations/004_idi_verification.sql` (adds `heir_name`,
  `heir_relationship`, `verified_at`, `verification_source` to `leads`). Re-run the migration
  script. **Note:** `npx ts-node` defaults to ESM here (the project is `module: esnext`) and
  fails on extensionless imports — prefix migration/seed/script runs with
  `TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node"}'`.
- [ ] **Confirm the real IDI formats against a vendor sample.** The export layout lives in
  `lib/idi/export.ts` (`IDI_COLUMNS`) and the importer's accepted headers in
  `lib/import/columns.ts` (`HEADER_ALIASES`). Adapting to IDI's real headers is an edit there —
  no other code changes. Mapping was built from `reference/JT Collective Operations System .xlsx`
  (`APPROVED_IMPORT` / `Leads- Outreach`), and `scripts/test-import.ts` asserts it still parses.
- [ ] **Confidence scale is an assumption.** IDI's score came back numeric (observed 2–4). We
  bucket `>=4 → HIGH`, `3 → MID`, `<=2 → LOW` via `CONFIDENCE_HIGH_MIN` / `CONFIDENCE_MID_MIN`
  in `lib/import/columns.ts`. Confirm the true range (1–5?) and adjust.
- [ ] **IDI output assumed to be a single `.xlsx`/`.csv`.** If IDI actually returns a *folder*
  (zip), add unzip handling to the import path (e.g. `adm-zip`/`jszip` feeding `parseSheet` per
  file). The importer currently rejects non-spreadsheet uploads.
- [ ] **Letter templates must use `{Recipient Name}`** to address the heir (falls back to the
  owner when no heir). The seed templates were updated, but any templates already saved in the
  DB still say `{Owner Name}` — edit them in Letters → Templates (compliance gate still applies).
- [ ] `owner_city` is parsed from import sheets but **not stored** (no column on `leads`; city is
  usually already in the address). Add a column if you need it as a discrete field.
- [ ] Test the round-trip without the vendor: export Scraped leads at /import → run
  `TS_NODE_COMPILER_OPTIONS=... npx ts-node --transpile-only scripts/fake-idi-return.ts` →
  upload the generated file via "Import IDI results" → confirm leads reach `ready` with heir +
  confirmed address, then run cadence and confirm the PDF is addressed to the heir.
- [ ] Behavior notes / assumptions baked in: import **upserts** and never downgrades a lead's
  status; base fields (value, property_type, …) are filled only when currently empty, while
  enrichment fields (confirmed_address, heir_name, confidence) overwrite; bulk import auto-creates
  a grouping batch (`IMPORT-YYYYMMDD-XXXX`) and lands rows as `ready` when a confirmed address is
  present, else `scraped`. The IDI **export uses POST** (not a GET link) so a browser prefetch
  can't trigger the `scraped → enriching` transition; the UI downloads from the response blob.
- [ ] (Deferred, tracked separately) Rotate the secrets committed in `env.yaml` and move them to
  Secret Manager / `.gitignore`.

## Pending setup (post Prompt 12 — Ops workbook migration)

Adds the **Migrate operations workbook** flow (`/import` top card → `POST /api/import/workbook`,
`lib/import/workbook.ts`) that ingests the multi-tab JT ops spreadsheet. Migration of the initial
workbook was run against prod: **1,541 leads, 11 batches (1,420 leads linked), 954 letter_sends,
19 calls.** Re-running is idempotent. What was intentionally left out / still open:

- [ ] **Client / claims tabs were NOT migrated.** `Active Clients` and `Closed- Paid` are empty
  templates; `Claims Tracker` has 2 rows but no name/phone/amount and no account number, so they
  can't be linked to a lead (`agreements.lead_id` is required). If those 2 claims matter, enter
  them by hand once the matching lead is identified. `Revenue Dashboard` / `Audit Check` are
  computed — never migrate them.
- [ ] **19 imported calls have `lead_id = NULL`** (Call Log has no account number and the leads have
  no `confirmed_phone` to match on). The client name/phone/outcome are preserved in `calls.notes`.
  Re-link them to leads manually if needed.
- [ ] Imported calls are attributed to the **importing admin** (`answered_by`), `line='other'`,
  `call_direction='outbound'` — adjust if you need accurate attribution.
- [ ] **Confidence bucketing is still an assumption** (`CONFIDENCE_HIGH_MIN`/`MID_MIN` in
  `lib/import/columns.ts`): numeric `≥4 HIGH, 3 MID, ≤2 LOW`, plus best-effort free-text mapping
  ("TOP TIER"→HIGH, "mid high"→MID, grades A/B/C). Revisit if the buckets look wrong in the UI.
- [ ] **Heir/deceased parsing from the `notes` column** (`deriveHeirFromNotes`) is heuristic — it
  moves 2–4 word name-like notes into `heir_name` and flags "Deceased". Spot-check a sample of the
  282 leads that got an heir; fix outliers via the lead detail page.
- [ ] `tsconfig.json` now sets `"baseUrl": "."` (needed so `ts-node -r tsconfig-paths/register`
  resolves `@/*` in scripts). Run the fixture test with:
  `TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node"}' npx ts-node --transpile-only -r tsconfig-paths/register scripts/test-import.ts`
- [ ] Skipped tabs (documented, do not re-add): `Leads- Outreach` and `LEADS_MASTER` (lossless
  copies of Research), `LETTER_CADENCE_TRACKER` / `SEND_NOW` / `Due Soon` (derived views the
  cadence engine recomputes).

## Bulk official-data import (post Prompt 14 — "web scraper" → bulk import)

**Decision:** direct scraping of fltreasurehunt.gov / claimyourcashfl.gov is not viable — it's an
Azure AD B2C-authenticated JSON API (`upmisprodextapi.fldfs.com`) behind an F5 WAF, `fp-clientlib`
fingerprinting, and a **conditional reCAPTCHA** that fired even on a single automated search. Leads
are instead ingested from Florida's **official unclaimed-property data file** (public record) via a
scalable bulk importer. This is faster (whole dataset at once), reliable, and above-board.

New pieces (all built on the existing `CanonicalRow` + normalizers in `lib/import/columns.ts`):
- `lib/import/columns.ts` — added FL/NAUPA header aliases + `buildFieldIndex()` / `canonicalizeRecord()`
  (composite `owner_name` from last/first/middle, `original_address` from address lines + city/state/zip).
- `lib/import/bulk.ts` — streaming, set-based upsert engine: `bulkImport(records, opts)`. Buffers into
  batches, one multi-row `INSERT … ON CONFLICT (fl_property_id) DO UPDATE` per batch (COALESCE-fill base
  fields, overwrite enrichment, `deceased` monotonic-OR — mirrors `lib/idi/match.ts`). Autocommit per
  batch (memory-bounded, incremental), clamps to ≤4285 rows/statement (Postgres param limit), `xmax=0`
  insert-vs-update counting, error cap 100.
- `lib/import/stream.ts` — `csvRecordStream` (streaming, `csv-parse`) + `xlsxRecordStream` (SheetJS, for
  smaller top-ups). Added dependency: `csv-parse@^7`.
- `scripts/import-bulk.ts` — **the workhorse** for the large statewide file. Run against prod via the
  Cloud SQL proxy (like the ops-workbook migration):
  `TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node"}' npx ts-node --transpile-only -r tsconfig-paths/register scripts/import-bulk.ts <file> --commit [--min-value=100] [--delimiter=,] [--batch-size=1000]`
  (omit `--commit` for a dry-run preview). Requires `DATABASE_URL` (point at the proxy).
- `app/api/leads/import-bulk/route.ts` + the green **Bulk import** card on `/import` — UI path for
  smaller top-up files (`requireAdmin`, dry-run preview → confirm).
- Test: `scripts/test-bulk-import.ts` (no DB; run with the same ts-node prefix).

Assumptions to verify against the **real** state file (adjust `HEADER_ALIASES` if they differ — nothing
else changes):
- [ ] Records with no owner name are **skipped** (`owner_name` is NOT NULL). If the file carries
  business-name-only rows in a separate column, add a `business name` alias to `owner_name`.
- [ ] `normalizeAccountNumber` keeps digits (drops a mixed alpha prefix if any digits are present). Fine
  for numeric FL account numbers; revisit if the real property IDs are alphanumeric.
- [ ] New rows land as `status='scraped'` (base data has no confirmed address) → they flow through the
  normal Enrichment → IDI → letters pipeline.

### Automated fetch (no manual upload)

So operators don't have to upload a CSV, the same engine can pull the official file itself:
- `lib/import/fetch.ts` — `bulkImportFromSource()` downloads a configured source and streams it through
  `bulkImport` (CSV streamed; xlsx buffered). Config (env): **`BULK_DATA_URL`** (the file URL),
  optional **`BULK_DATA_AUTH_HEADER`** (`"x-api-key: …"` or `"Authorization: Bearer …"`), and
  `MIN_VALUE_THRESHOLD`.
- On-demand: `POST /api/leads/fetch-bulk` (`requireAdmin`) — backs the **Fetch latest leads** button on
  the Leads page (repurposed from the old "Run scraper" button, `components/leads/ScrapeButton.tsx`).
- Scheduled: `POST /api/cron/import-bulk` (gated by `CRON_SECRET`, same as cadence). Point Cloud
  Scheduler at it on the cadence the state refreshes the data.
- **Middleware fix:** the matcher now excludes `/api/cron/*` (`/api/((?!auth/|cron/).*)`) so Scheduler
  can reach cron routes without a session cookie — previously it would have 401'd `/api/cron/cadence`
  before the `CRON_SECRET` check (latent bug, now fixed for both cron routes).

To turn it on: set `BULK_DATA_URL` (+ auth header if needed) in the deployed env, redeploy, then either
click **Fetch latest leads** or create the Scheduler job. Until `BULK_DATA_URL` is set the button/cron
return a clear "no source configured" error and the manual upload keeps working.

- [ ] **Needs the real data-source location** (a stable HTTPS URL / signed URL / bucket the state or
  the bureau provides). Direct scraping of the public site is not viable (B2C + WAF + conditional
  reCAPTCHA — see above). Zipped sources aren't supported yet (point at a `.csv`/`.xlsx`).

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
