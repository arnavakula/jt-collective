# JT Collective CRM — Claude Code Prompt Set

Use these 10 prompts sequentially in Claude Code. Each prompt builds on the previous one. Do not skip ahead — later prompts assume code from earlier prompts exists.

---

## Prompt Order

| # | File | What it builds | Est. complexity |
|---|------|---------------|-----------------|
| 01 | `01_project_setup.md` | Next.js scaffold, DB schema (all 11 tables), auth helpers, Dockerfile | Foundation |
| 02 | `02_auth_login.md` | Login UI, JWT session, invite/set-password flows | Auth |
| 03 | `03_dashboard_shell.md` | Sidebar, navigation, shared UI components, admin dashboard stats | Shell |
| 04 | `04_team_management.md` | Invite employees, profiles, activity stats, deactivation | Team |
| 05 | `05_scraper_leads.md` | Playwright scraper service, leads list page with filters | Scraper |
| 06 | `06_lead_detail_enrichment.md` | Lead detail (5 tabs), enrichment worklist, GCS uploads | Core |
| 07 | `07_letters_cadence.md` | Letter templates, cadence engine, print queue, PDF batch | Letters |
| 08 | `08_calls_callbacks.md` | Call log modal, callback triage, floating log button | Calls |
| 09 | `09_agreements_claims.md` | Recovery Agreement PDF, SSN encryption, claim tracking, settings | Compliance |
| 10 | `10_audit_deployment.md` | Audit log viewer, CSV export, session refresh, Cloud Run deploy | Final |

---

## Key Architecture Decisions (deviations from original PRD)

1. **No Supabase** — custom JWT auth + `pg` library against Google Cloud SQL.
2. **Scraper is a separate service** (`scraper/`) deployed as its own Cloud Run service — not a Vercel cron. Playwright cannot run in serverless functions reliably.
3. **SSN/TIN encryption** uses Node's built-in `crypto` (AES-256-GCM) instead of Supabase Vault.
4. **Recovery Agreement PDF** is a compliant replica (all required FL 717.135(2) disclosures) — not a fillable form overlay. Treat as a working draft until reviewed by Florida counsel.
5. **`no_response` status added** to distinguish aged-out leads from deliberately closed ones.
6. **Deceased leads** get a `deceased` status — they sit in a holding state pending the v1.1 heir workflow.

---

## Before You Start

Confirm these are resolved (from PRD Section 10):
- [ ] JT or Turner's qualifying credential (PI Class C / FL CPA / FL Bar) — needed for Settings page
- [ ] Google Cloud project created with Cloud SQL instance provisioned
- [ ] GCS bucket created for document and PDF storage
- [ ] SMTP credentials for invite emails (or use `EMAIL_PROVIDER=none` for local dev)

---

## How to pass prompts to Claude Code

In your terminal with Claude Code running:

```
claude < 01_project_setup.md
```

Or paste the contents of each file directly into the Claude Code session. After each prompt completes and you've verified it works, move to the next one.
