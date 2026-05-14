# Prompt 07 — Letters, Cadence Engine & Print Queue

## Context

When a lead is marked `ready`, the cadence engine automatically queues a First Notice. If no response is received, Second and Final Notices follow at 14 and 28 days. All letters are generated as PDFs for in-office printing. This prompt builds the template editor, the cadence engine, and the print queue.

---

## What to build

### 1. Cadence engine — `lib/cadence.ts`

A function that runs when called (triggered by API routes or a nightly cron):

```typescript
export async function processCadence(): Promise<void>
```

**Logic:**

1. **Queue First Notice for newly-ready leads:**
   ```sql
   SELECT l.* FROM leads l
   LEFT JOIN letter_sends ls ON ls.lead_id = l.id
     AND ls.template_id = (SELECT id FROM letter_templates WHERE type = 'first_notice' LIMIT 1)
   WHERE l.status = 'ready'
     AND ls.id IS NULL  -- no first notice has been queued yet
   ```
   For each result: insert a row into `letter_sends` with `status = 'queued'`, `template_id` = first_notice template, `operator_id` = system (use a system user ID or NULL).

2. **Queue Second Notice (Day +14):**
   ```sql
   SELECT l.* FROM leads l
   JOIN letter_sends first_send ON first_send.lead_id = l.id
     AND first_send.template_id = (SELECT id FROM letter_templates WHERE type = 'first_notice' LIMIT 1)
     AND first_send.status = 'mailed'
   LEFT JOIN letter_sends second_send ON second_send.lead_id = l.id
     AND second_send.template_id = (SELECT id FROM letter_templates WHERE type = 'second_notice' LIMIT 1)
   WHERE l.status = 'mailed_1st'
     AND second_send.id IS NULL
     AND first_send.sent_at <= NOW() - INTERVAL '14 days'
   ```

3. **Queue Final Notice (Day +28):**
   Same pattern: 14 days after second notice was mailed, status is `mailed_2nd`.

4. **Auto-archive (Day +42):**
   ```sql
   UPDATE leads SET status = 'no_response', updated_at = NOW()
   WHERE status = 'mailed_final'
     AND id IN (
       SELECT lead_id FROM letter_sends
       WHERE template_id = (SELECT id FROM letter_templates WHERE type = 'final_notice' LIMIT 1)
         AND sent_at <= NOW() - INTERVAL '14 days'
     )
   ```
   Log each archive action to audit_log with `user_id = NULL` (system action).

**Cadence cron endpoint — `app/api/cron/cadence/route.ts`:**
`POST` — protected by `CRON_SECRET` header (set via env var). Calls `processCadence()`. Returns count of actions taken.

Schedule this via Google Cloud Scheduler to hit `POST /api/cron/cadence` daily at 6 AM ET.

### 2. Letters page — `app/(dashboard)/letters/page.tsx`

Two sub-sections: **Print Queue** and **Templates** (tab-based).

---

#### Print Queue tab

Server component. Shows all `letter_sends` with `status = 'queued'` for today.

**Table columns:**
- Owner Name (link to lead)
- Address (confirmed_address from lead)
- Template (First / Second / Final Notice)
- Queued date/time
- Checkbox (for selection)

**Above the table:**
- "Select All" checkbox
- "Generate PDF Batch" button (enabled only when at least one item is selected)
- Count: "X letters in queue today"

**Generate PDF Batch flow:**
1. User selects letters and clicks "Generate PDF Batch"
2. Calls `POST /api/letters/generate-batch` with array of `letter_send_ids`
3. Server generates a single PDF containing all selected letters (see PDF generation below)
4. Returns a download URL for the PDF
5. Browser downloads the file
6. Each `letter_send` record in the batch is updated to `status = 'printed'` (reversible — operator can manually revert if needed)

**"All Letters" sub-tab:**
A full history table of all letter_sends, filterable by status and date range. Shows lead name, template, status, sent date, operator.

---

#### Templates tab (Admin only)

List the three templates (First / Second / Final Notice). Each shows:
- Template name
- Cadence day (Day 0 / Day 14 / Day 28)
- Last edited date
- "Edit" button

**Template editor modal — `components/letters/TemplateEditor.tsx`:**

Rich text editing using a simple `contenteditable` div or a lightweight library (`react-quill` or `tiptap` — prefer tiptap as it's more modern). 

**Merge fields available (shown as a toolbar above the editor):**
- `{Owner Name}` — click to insert at cursor
- `{Confirmed Mailing Address}`
- `{Property Type}`
- `{Reported By}`

**Compliance gate:** Before saving, scan the template body for any of these patterns:
```typescript
const BANNED_PATTERNS = [
  /\d+\s*%/,                    // any percentage (e.g. "25%")
  /fee[s]?\s+(of|is|are)/i,     // fee language
  /recovery\s+agreement/i,      // agreement language
  /contingency/i,
  /you\s+owe/i,
  /you\s+will\s+pay/i,
  /contract/i,
];
```

If any pattern matches, refuse to save and show: "Template contains prohibited language. Letters may not include fee terms, percentages, or contract language (FL 717.135(6))."

On save, call `PATCH /api/letters/templates/[id]`.

### 3. PDF letter generation — `lib/pdf/letter.tsx`

Uses `@react-pdf/renderer`. 

```typescript
export async function generateLetterPDF(lead: Lead, template: LetterTemplate): Promise<Buffer>
```

Letter layout:
- JT Collective header (company name, address placeholder)
- Date (today's date)
- Recipient name and confirmed address (right-aligned — for window envelope alignment)
- Letter body (from template, with merge fields substituted)
- Signature block: "Sincerely, JT Collective"

**Merge field substitution:**
```typescript
function substituteFields(html: string, lead: Lead): string {
  return html
    .replace(/\{Owner Name\}/g, lead.owner_name)
    .replace(/\{Confirmed Mailing Address\}/g, lead.confirmed_address ?? '')
    .replace(/\{Property Type\}/g, lead.property_type ?? '')
    .replace(/\{Reported By\}/g, lead.reported_by ?? '');
}
```

Strip HTML tags from the body before rendering in react-pdf (react-pdf uses its own layout engine, not HTML).

### 4. PDF batch generation — `app/api/letters/generate-batch/route.ts`

`POST` — accepts `{ letterSendIds: string[] }`.

1. Fetch all `letter_sends` by ID with their linked `lead` and `template`.
2. Validate: all leads must have a `confirmed_address`. Reject any that don't (return a 400 with a list of leads missing addresses).
3. Generate individual letter PDFs using `generateLetterPDF()`.
4. Merge all PDFs into a single document using `pdf-lib`:
   - Cover sheet (page 1): "JT Collective — Print Batch — [date] — [N] letters"
   - Table of contents on cover: recipient name + page number for each letter
   - Then each letter as a separate page(s)
5. Upload the merged PDF to GCS at `print-batches/{date}-batch.pdf`.
6. Update each `letter_send.status = 'printed'` and set `sent_at = NOW()`.
7. Update lead status:
   - If template was `first_notice`: lead status → `mailed_1st`
   - If `second_notice`: → `mailed_2nd`
   - If `final_notice`: → `mailed_final`
8. Log to audit_log.
9. Return signed GCS URL for download.

### 5. Template API

`PATCH /api/letters/templates/[id]` — admin only. Updates `body_html` and optionally `subject`, `cadence_day`. Runs compliance check server-side (same banned patterns). Logs to audit_log.

`GET /api/letters/templates` — returns all active templates. Used by the template editor and the batch generator.

---

## Done when

- Cadence engine correctly queues letters based on status and timing
- Print queue shows today's letters with checkboxes
- "Generate PDF Batch" produces a downloadable, print-ready PDF
- Each letter has correct merge fields substituted
- Template editor saves changes with compliance gate enforced
- Banned language (%, "contract", "fee", etc.) is blocked at save
- Lead status advances when letters are printed (mailed_1st, mailed_2nd, mailed_final)
- All letter send events are logged to audit_log
