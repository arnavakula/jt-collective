# Deployment

JT Collective runs as two Cloud Run services backed by a single Cloud SQL instance and a Google Cloud Storage bucket.

| Service | Image | Purpose |
|---------|-------|---------|
| `jtcrm-web` | `gcr.io/$PROJECT_ID/jtcrm-web` | Next.js app — UI + API routes |
| `jtcrm-scraper` | `gcr.io/$PROJECT_ID/jtcrm-scraper` | Playwright scraper invoked by Cloud Scheduler |

## 1. Cloud SQL (PostgreSQL)

1. Create a PostgreSQL 15 instance (recommended: `db-custom-1-3840`, regional HA in production).
2. Create the database: `jtcrm`.
3. Create a user (e.g. `jtcrm_app`) with a strong password.
4. Add the Cloud Run service account to the instance's authorized users (Cloud SQL Client role).
5. For local development, use the Cloud SQL Auth Proxy:
   ```sh
   cloud_sql_proxy -instances=PROJECT:REGION:INSTANCE=tcp:5432
   ```

**`DATABASE_URL` format for Cloud Run (via Unix socket):**
```
postgresql://USER:PASSWORD@/jtcrm?host=/cloudsql/PROJECT:REGION:INSTANCE
```

After the instance is reachable, run migrations from a local shell with `DATABASE_URL` pointing at the proxy:
```sh
npx ts-node lib/migrations/run.ts
```

## 2. Google Cloud Storage

1. Create a bucket (e.g. `jtcrm-docs-PROJECT`). Disable public access.
2. Grant the Cloud Run service account `roles/storage.objectAdmin` on the bucket.
3. Set `GCS_BUCKET_NAME` to the bucket name in the Cloud Run service env.

## 3. Cloud Run deployment

CI/CD is wired through `cloudbuild.yaml` at the repo root. Pushing a commit to the main branch (or running `gcloud builds submit`) will:

1. Build both Docker images (`jtcrm-web` and `jtcrm-scraper`).
2. Push them to Container Registry / Artifact Registry.
3. Deploy `jtcrm-web` as public (require auth in front via OAuth proxy if you want SSO).
4. Deploy `jtcrm-scraper` with `--no-allow-unauthenticated` — only Cloud Scheduler with the appropriate service account can invoke it.

Both services attach to the Cloud SQL instance via `--add-cloudsql-instances`.

## 4. Cloud Scheduler

Create the following Cloud Scheduler jobs (HTTP targets, OIDC auth with a service account that can invoke the target Cloud Run service):

### Nightly scrape

```
Name:     jtcrm-nightly-scrape
Schedule: 0 6 * * *      # 6 AM ET = 11 AM UTC
Target:   POST {SCRAPER_SERVICE_URL}/run
Headers:  Authorization: Bearer {SCRAPER_SECRET}
```

### Cadence processing

```
Name:     jtcrm-cadence
Schedule: 0 7 * * *      # 7 AM ET = 12 PM UTC
Target:   POST {APP_URL}/api/cron/cadence
Headers:  x-cron-secret: {CRON_SECRET}
```

## 5. Secrets

Use Secret Manager for `JWT_SECRET`, `ENCRYPTION_KEY`, `SMTP_PASS`, `SCRAPER_SECRET`, `CRON_SECRET`, and the database password. Mount them as env vars on the Cloud Run service. See `docs/env-vars.md` for the full list.

## 6. First-time admin bootstrap

Once the DB is reachable and migrations have run:

```sh
DATABASE_URL=... npx ts-node lib/seed.ts
```

This inserts the JT and Turner admin accounts with the temporary password `ChangeMe123!`. They must change it on first login. The same script seeds the three placeholder letter templates.

Then sign in as admin → **Settings** and fill in the representative credentials before any Recovery Agreement is generated.

## 7. Smoke test (production)

1. Sign in → Dashboard renders.
2. Admin: Trigger Scrape → wait for batch to complete → confirm leads imported.
3. Open a scraped lead → enrichment → confirm address → mark Ready.
4. Cadence cron fires (or trigger manually) → letter queued.
5. Letters → Print Queue → Generate PDF Batch → PDF opens.
6. Floating "Log Call" button → log a call with a callback → callback shows on the dashboard.
7. Move a lead to `responded` → Agreement tab → fill form → PDF downloads with FL 717.135 disclosures.
8. Upload signed scan → Record claim → progress claim through `paid` → lead reaches `paid`.
9. Admin → Audit Log → confirm every action above appears, export CSV.
