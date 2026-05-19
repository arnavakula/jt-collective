# Deploy to GCP Cloud Run

Assumes a Next.js + Prisma + Postgres app. Replace `PROJECT_ID`, `PROJECT_NUMBER`, `SERVICE_NAME`, `DB_INSTANCE`, `DB_NAME`, `DB_PASSWORD`, `REGION` with your values.

## 1. App-level prerequisites

Make sure these files exist in your repo:

**`next.config.mjs`** — standalone output for smaller image
```js
const nextConfig = { output: "standalone" };
export default nextConfig;
```

**`prisma/schema.prisma`** — correct binary target for Alpine
```
generator client {
  provider      = "prisma-client-js"
  binaryTargets = ["native", "linux-musl-openssl-3.0.x"]
}
```

**`Dockerfile`** — multi-stage, installs OpenSSL, fixes permissions for non-root user. See existing `Dockerfile` in this repo.

**`.dockerignore`** — excludes `node_modules`, `.next`, `.git`, `.env`, `env.yaml`.

**`env.yaml`** — not committed, holds env vars for Cloud Run:
```yaml
DATABASE_URL: "postgresql://postgres:DB_PASSWORD@localhost/DB_NAME?host=/cloudsql/PROJECT_ID:REGION:DB_INSTANCE"
NEXTAUTH_SECRET: "some-long-random-string"
NEXTAUTH_URL: "https://SERVICE_NAME-PROJECT_NUMBER.REGION.run.app"
``` 

Important: keep the DB password URL-safe (alphanumeric + hyphens only). Special chars like `#`, `%`, `+`, `>`, `^` break URL parsing.

## 2. GCP project setup

```bash
# Set active project
gcloud config set project PROJECT_ID

# Get project number (save it)
gcloud projects describe PROJECT_ID --format="value(projectNumber)"

# Enable required APIs
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com sqladmin.googleapis.com --project=PROJECT_ID
```

## 3. IAM permissions

Grant the default compute service account everything Cloud Run + Cloud SQL + Cloud Build needs.

```bash
# Cloud SQL access (so Cloud Run and migration jobs can connect)
gcloud projects add-iam-policy-binding PROJECT_ID --member="serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com" --role="roles/cloudsql.client"

# Artifact Registry push access (newer projects use compute SA for builds)
gcloud projects add-iam-policy-binding PROJECT_ID --member="serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com" --role="roles/artifactregistry.writer"

# Cloud Build execution (needed by compute SA in newer projects)
gcloud projects add-iam-policy-binding PROJECT_ID --member="serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com" --role="roles/cloudbuild.builds.builder"

# Cloud Build SA deploy permissions
gcloud projects add-iam-policy-binding PROJECT_ID --member="serviceAccount:PROJECT_NUMBER@cloudbuild.gserviceaccount.com" --role="roles/run.admin"
gcloud projects add-iam-policy-binding PROJECT_ID --member="serviceAccount:PROJECT_NUMBER@cloudbuild.gserviceaccount.com" --role="roles/iam.serviceAccountUser"
gcloud projects add-iam-policy-binding PROJECT_ID --member="serviceAccount:PROJECT_NUMBER@cloudbuild.gserviceaccount.com" --role="roles/artifactregistry.writer"
```

## 4. Cloud SQL

```bash
# Create Postgres instance (takes ~5 min)
gcloud sql instances create DB_INSTANCE --database-version=POSTGRES_15 --tier=db-f1-micro --region=REGION --project=PROJECT_ID

# Set password for postgres user (URL-safe chars only)
gcloud sql users set-password postgres --instance=DB_INSTANCE --password="DB_PASSWORD" --project=PROJECT_ID

# Create database
gcloud sql databases create DB_NAME --instance=DB_INSTANCE --project=PROJECT_ID
```

## 5. First deploy

```bash
gcloud run deploy SERVICE_NAME --source . --region REGION --allow-unauthenticated --add-cloudsql-instances PROJECT_ID:REGION:DB_INSTANCE --memory 1Gi --env-vars-file env.yaml --project=PROJECT_ID
```

After this finishes, verify the printed **Service URL** matches `NEXTAUTH_URL` in `env.yaml`. If not, update `env.yaml` and redeploy once.

## 6. Allow public access (if needed)

If your org has domain-restricted sharing, you need to disable it and grant `allUsers`:

```bash
# Grant yourself orgpolicy admin (org-level, not project-level)
gcloud organizations list
gcloud organizations add-iam-policy-binding ORG_ID --member="user:YOUR_EMAIL" --role="roles/orgpolicy.policyAdmin"

# Create org-policy.yaml:
cat > org-policy.yaml <<EOF
name: projects/PROJECT_ID/policies/iam.allowedPolicyMemberDomains
spec:
  rules:
  - allowAll: true
EOF

gcloud org-policies set-policy org-policy.yaml --project=PROJECT_ID

# Wait ~60s then grant public access
gcloud run services add-iam-policy-binding SERVICE_NAME --region=REGION --member=allUsers --role=roles/run.invoker --project=PROJECT_ID
```

## 7. Run migrations

Prisma migrations don't run on container startup — they run as a Cloud Run Job using the same image.

```bash
# Create the migration job (one-time)
gcloud run jobs create run-migrate --image $(gcloud run services describe SERVICE_NAME --region REGION --format='value(spec.template.spec.containers[0].image)' --project=PROJECT_ID) --region REGION --set-cloudsql-instances PROJECT_ID:REGION:DB_INSTANCE --env-vars-file env.yaml --command "node" --args "node_modules/prisma/build/index.js,migrate,deploy" --memory 1Gi --project=PROJECT_ID

# Execute it
gcloud run jobs execute run-migrate --region REGION --wait --project=PROJECT_ID
```

For subsequent schema changes: deploy the new image first, then update and re-run the job:

```bash
gcloud run jobs update run-migrate --image $(gcloud run services describe SERVICE_NAME --region REGION --format='value(spec.template.spec.containers[0].image)' --project=PROJECT_ID) --region REGION --project=PROJECT_ID
gcloud run jobs execute run-migrate --region REGION --wait --project=PROJECT_ID
```

## 8. Subsequent deploys

After the initial setup, every code change only needs:

```bash
gcloud run deploy SERVICE_NAME --source . --region REGION --project=PROJECT_ID
```

(Env vars and Cloud SQL config persist across deploys unless you change them.)

## Common errors we hit

| Error | Fix |
|-------|-----|
| `artifactregistry.repositories.uploadArtifacts denied` | Grant `artifactregistry.writer` to the compute SA |
| `P1001: Can't reach database server` | Add `--add-cloudsql-instances` flag; grant `cloudsql.client` role |
| `P1000: Authentication failed` | Wrong password or DB user doesn't exist on instance |
| `P1013: invalid port number` or `empty host in database URL` | Password has URL-unsafe chars; use alphanumeric + hyphens |
| `libssl.so.1.1: No such file` | Add `binaryTargets = [..., "linux-musl-openssl-3.0.x"]` in schema.prisma |
| `Can't write to /app/node_modules/@prisma/engines` | `chown` Prisma dirs to the runtime user in Dockerfile |
| `Memory limit of 512 MiB exceeded` | Use `--memory 1Gi` |
| `FAILED_PRECONDITION: users do not belong to a permitted customer` | Disable `iam.allowedPolicyMemberDomains` org policy |
