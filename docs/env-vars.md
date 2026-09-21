# Environment variables

Every variable required to run the app in production. Mount sensitive values from Secret Manager, not as plaintext on the Cloud Run revision.

```
# Database
DATABASE_URL=postgresql://user:pass@/jtcrm?host=/cloudsql/project:region:instance

# Auth
JWT_SECRET=                    # 32+ char random string
ENCRYPTION_KEY=                # 64 hex chars (32 bytes) for SSN/TIN encryption — generate with: openssl rand -hex 32

# App
NEXT_PUBLIC_APP_URL=           # https://your-cloud-run-url.run.app

# Storage
GCS_BUCKET_NAME=               # Google Cloud Storage bucket name

# Email
EMAIL_PROVIDER=smtp            # 'smtp' or 'none' (none = log to console, for local dev)
SMTP_HOST=
SMTP_PORT=
SMTP_USER=
SMTP_PASS=
FROM_EMAIL=noreply@jtcollective.com

# Lead ingestion (automated bulk-data fetch — the "Fetch latest leads" button
# and /api/cron/import-bulk both read these)
BULK_DATA_URL=                 # URL of the official FL unclaimed-property data file (.csv/.txt/.tsv or .xlsx)
BULK_DATA_AUTH_HEADER=         # Optional single auth header for that URL, e.g. "x-api-key: abc" or "Authorization: Bearer <token>"
MIN_VALUE_THRESHOLD=100        # Minimum FL property value to import

# Scraper (legacy Playwright service — superseded by the bulk-data fetch above)
SCRAPER_SERVICE_URL=           # Internal Cloud Run URL for the scraper service
SCRAPER_SECRET=                # Shared secret for the scraper trigger endpoint

# Cron
CRON_SECRET=                   # Secret for /api/cron/cadence AND /api/cron/import-bulk — must match Cloud Scheduler header

# Representative credentials (can also be set via the in-app Settings page; DB values win)
REP_NAME=
REP_ADDRESS=
REP_EMAIL=
REP_PHONE=
REP_LICENSE_NUMBER=
REP_LICENSE_TYPE=
```

## Notes

- `ENCRYPTION_KEY` must be exactly 64 hex characters. If wrong length, `/api/agreements` responds 503 and refuses to store SSNs.
- `CRON_SECRET` is accepted via either the `x-cron-secret` header or `Authorization: Bearer …`.
- `GCS_BUCKET_NAME` unset: PDF / document uploads fall back to a logged warning and the path `gs://unconfigured/...` — useful for local dev but never deploy without it.
- `EMAIL_PROVIDER=none` is fine for local dev (invite tokens land in server logs) but should be `smtp` in production.
- Setting `REP_*` env vars is supported but the Settings UI writes to the `settings` table and that DB value takes precedence over env at runtime.
