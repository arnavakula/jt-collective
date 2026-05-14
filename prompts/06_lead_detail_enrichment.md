# Prompt 06 — Lead Detail Page & Enrichment Worklist

## Context

Each lead has a detail page with five tabs. The enrichment worklist is the daily operator workflow: reviewing scraped leads sorted by value, looking them up on BeenVerified (manual, new tab), and confirming their address and confidence before marking them ready for outreach.

---

## What to build

### 1. Lead detail page — `app/(dashboard)/leads/[id]/page.tsx`

Server component. Fetches the lead record, plus related data (letter_sends, calls, documents, agreement, audit_log for this lead).

**Layout:**
- Back link: "← All Leads"
- Page title: owner name + value badge (formatted currency)
- Status badge (large)
- Five tabs: Overview | Letters | Calls | Documents | Agreement

Implement tabs as URL-based: `?tab=overview` (default), `?tab=letters`, etc. This makes deep-linking work.

---

#### Tab 1: Overview

Two-column layout:

**Left column — Property Details card:**
- FL Property ID
- Property Type
- Reported By (holder)
- Dollar Value
- Batch Code (link to batch)
- Scraped date

**Left column — Contact Info card:**
- Owner Name
- Original Address (shown with strikethrough styling — this is the stale state record address)
- Confirmed Address (editable inline — see below)
- Confirmed Phone (editable inline)
- Confidence (editable — HIGH / MID / LOW dropdown)
- Deceased toggle

**Right column — Outreach Timeline card:**
Visual cadence timeline showing:
- Day 0: First Notice — status (Queued / Sent / N/A) + date
- Day 14: Second Notice — status + date
- Day 28: Final Notice — status + date
- Day 42: Auto-archive (if no response)

Each step is a dot on a vertical timeline. Completed steps are filled (green), pending are outlined, current is highlighted.

**Right column — Compliance Banner:**
- Green: "✓ All compliance checks passed"
- Red: "⚠ Compliance issue: [specific problem]" — e.g., "No confirmed address", "Recovery Agreement fee exceeds 30%"

Check these compliance conditions:
1. Confirmed address is set (required before mailing)
2. If an agreement exists: fee_percent ≤ 30
3. Lead is not deceased (heir workflow pending)

**Right column — Notes:**
- Free-text notes textarea
- Auto-saves on blur (debounced, calls `PATCH /api/leads/[id]`)

**Inline editing for contact fields:**
- Confirmed address, confirmed phone, confidence: show as read-only text with a pencil icon
- Clicking the pencil makes the field editable (input or select)
- "Save" button appears inline; on save calls `PATCH /api/leads/[id]` and logs to audit_log

---

#### Tab 2: Letters

Table of all letter_sends for this lead:
- Template name (First / Second / Final Notice)
- Queued date
- Status (Queued / Printed / Mailed) — each status is a clickable badge that advances it
- Operator who queued it

"Queue Letter Manually" button (dropdown) — lets an operator manually queue a specific template. Calls `POST /api/leads/[id]/queue-letter`.

---

#### Tab 3: Calls

List of all calls linked to this lead, newest first. Each entry shows:
- Direction (inbound/outbound badge)
- Which line (JT / Turner / Other)
- Who answered
- Date/time
- Notes
- Callback status (if callback was required)

"Log a Call" button — opens a modal (same form as the calls module, pre-linked to this lead). See Prompt 08 for the call form.

---

#### Tab 4: Documents

Grid of uploaded documents. Each card shows:
- Doc type label (Government ID, Proof of Address, etc.)
- File name
- Uploaded by + date
- Download link (links to the file path)

"Upload Document" button — opens a file upload modal. Calls `POST /api/leads/[id]/documents`. Saves file to Google Cloud Storage (see storage helper below).

---

#### Tab 5: Agreement

If no agreement exists:
- "Create Recovery Agreement" button (admin only)
- Opens the agreement creation form (built in Prompt 09)

If agreement exists:
- Show all agreement fields (read-only): claim amount, fee %, fee $, net amount to claimant
- Signing status (signed / pending)
- Signed date
- Download Agreement PDF button
- "Upload Signed Copy" button — lets operator upload the scanned signed agreement

---

### 2. Lead update API — `app/api/leads/[id]/route.ts`

`GET` — returns full lead record.

`PATCH` — updates allowed fields: `confirmed_address`, `confirmed_phone`, `confidence`, `notes`, `status`, `deceased`. 

Always:
- Log the change to audit_log with `before` and `after` state
- Update `updated_at`
- Return the updated lead

Admin-only fields: `status` transitions to `claim_filed`, `paid`, `closed`.

### 3. Enrichment worklist page — `app/(dashboard)/enrichment/page.tsx`

The daily operator workflow. Server component.

Fetches leads with `status = 'scraped'` ordered by `value DESC`. Shows a count badge: "X leads awaiting enrichment."

**Worklist table columns:**
- Owner Name
- Property Type
- Reported By
- Value (desc sorted)
- Original Address (the stale state record address)
- Confidence (editable dropdown inline)
- Actions

**Action buttons per row:**
- **"Look Up"** — opens `https://www.beenverified.com/app/optout/search?firstName=FIRST&lastName=LAST` in a new tab, pre-filled with the owner's name parsed from `owner_name`. (Parse `owner_name` by splitting on space — last word is last name, rest is first name. This is a best-effort parse.)
- **"Enrich"** — opens an inline expansion panel (accordion row) with fields:
  - Confirmed Address (text input)
  - Confirmed Phone (text input)
  - Confidence (HIGH / MID / LOW select)
  - Outcome: radio buttons — **Ready for Outreach** | **Skip** | **Deceased**
  - Save button

On save, call `PATCH /api/leads/[id]` with the enrichment data:
- If "Ready": set `confirmed_address`, `confirmed_phone`, `confidence`, `status = 'ready'`
- If "Skip": set `status = 'archived'`
- If "Deceased": set `deceased = true`, `status = 'deceased'`

After saving, the row disappears from the worklist (it's no longer `status = 'scraped'`).

**Keyboard shortcut:** Pressing Enter in the last field of the inline form submits it.

**Worklist header:**
- Total count of leads awaiting enrichment
- "Total potential value" — sum of `value` for all `status = 'scraped'` leads

### 4. Google Cloud Storage helper — `lib/storage.ts`

```typescript
import { Storage } from '@google-cloud/storage';

const storage = new Storage();
const bucket = storage.bucket(process.env.GCS_BUCKET_NAME!);

export async function uploadFile(
  file: Buffer,
  fileName: string,
  folder: string,
  contentType: string
): Promise<string> // returns the public or signed URL path
```

Use `@google-cloud/storage` npm package. The bucket name comes from `GCS_BUCKET_NAME` env var. Files are stored at `{folder}/{uuid}-{fileName}`. Return the GCS path (not a public URL — generate signed URLs for download on demand).

Add signed URL generation:
```typescript
export async function getSignedUrl(filePath: string): Promise<string>
// Returns a signed URL valid for 1 hour
```

Document upload API — `app/api/leads/[id]/documents/route.ts`:
`POST` — accepts `multipart/form-data` with `file` and `doc_type`. Uploads to GCS. Inserts record into `documents` table. Returns the document record.

---

## Done when

- Lead detail page loads with all five tabs functional
- Overview tab shows property details, contact info (editable), timeline, compliance banner
- Notes auto-save on blur
- Letters tab shows send history
- Documents tab supports file upload to GCS
- Enrichment worklist shows scraped leads sorted by value
- "Look Up" opens BeenVerified in a new tab
- Inline enrichment form updates lead status correctly
- All field edits are logged to audit_log
