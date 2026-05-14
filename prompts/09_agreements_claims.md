# Prompt 09 — Recovery Agreement & Claim Tracking

## Context

Once a lead responds and wants to proceed, JT Collective generates the official FL-DFS Recovery Agreement PDF, collects the client's signature (wet signature in v1 — PDF is printed, signed, scanned back), and then files the claim with the state. This prompt builds the agreement creation flow, PDF generation, and claim tracking.

---

## What to build

### 1. Recovery Agreement creation — `components/agreements/AgreementForm.tsx`

Client component, rendered inside the Agreement tab of the Lead detail page (admin only).

**Form fields:**

- **Claim Amount** — pre-filled from `lead.value`. Editable (the actual filed amount may differ slightly from the scraped estimate). Show as currency input.

- **Fee Percentage** — number input, default `25`. Hard-capped at `30` (input max attribute + server-side validation). Display a real-time warning in amber at 29%, red at 30%: "This is the maximum fee allowed under FL 717.135(2)(j)."

- **Calculated fee amount** — read-only, computed in real-time: `claim_amount × fee_percent / 100`. Formatted as currency.

- **Net amount to claimant** — read-only, computed: `claim_amount - fee_amount`. Formatted as currency. This is the main value the client will see.

- **Claimant SSN / TIN** — text input, masked (shows `•••-••-XXXX` after entry, like a card number). Required. Note below field: "This information is encrypted at rest and required on the official FL-DFS form."

- **Claimant's representative info** — read-only block pulled from system config (see below): name, address, email, phone, license number.

- **Claimant name** — pre-filled from `lead.owner_name`. Editable.

**Before generating the PDF**, validate:
1. `fee_percent ≤ 30` — hard block
2. All required fields are filled
3. SSN/TIN is provided

On "Generate Agreement PDF" button click: calls `POST /api/agreements`.

### 2. Representative config — system settings

Add a simple settings table or use environment variables for the representative info required on agreements:

```
REP_NAME=
REP_ADDRESS=
REP_EMAIL=
REP_PHONE=
REP_LICENSE_NUMBER=
REP_LICENSE_TYPE=   # PI_CLASS_C | FL_CPA | FL_BAR
```

Add a `GET /api/admin/settings` and `PATCH /api/admin/settings` (admin only) for these values, stored in a `settings` key-value table:

```sql
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

Add a Settings page at `app/(dashboard)/settings/page.tsx` (admin only) where JT and Turner can fill in the representative credentials. Show a warning banner if any required rep fields are empty: "⚠ Representative credentials are not fully configured. Recovery Agreements cannot be generated."

### 3. Agreements API — `app/api/agreements/route.ts`

`POST /api/agreements` — admin only.

1. Validate all required fields.
2. Validate `fee_percent ≤ 30` (reject with 400 if exceeded).
3. Validate lead doesn't already have an agreement.
4. Encrypt `ssn_tin` using AES-256-GCM before storing (since we're not on Supabase Vault, use Node's built-in `crypto` module):
   ```typescript
   // lib/crypto.ts
   import crypto from 'crypto';
   const KEY = Buffer.from(process.env.ENCRYPTION_KEY!, 'hex'); // 32-byte hex key
   
   export function encrypt(text: string): string {
     const iv = crypto.randomBytes(16);
     const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
     const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
     const authTag = cipher.getAuthTag();
     return iv.toString('hex') + ':' + authTag.toString('hex') + ':' + encrypted.toString('hex');
   }
   
   export function decrypt(stored: string): string {
     const [ivHex, authTagHex, encryptedHex] = stored.split(':');
     const iv = Buffer.from(ivHex, 'hex');
     const authTag = Buffer.from(authTagHex, 'hex');
     const encrypted = Buffer.from(encryptedHex, 'hex');
     const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
     decipher.setAuthTag(authTag);
     return decipher.update(encrypted).toString('utf8') + decipher.final('utf8');
   }
   ```
   Add `ENCRYPTION_KEY` to env vars (64 hex chars = 32 bytes).

5. Generate the agreement PDF (see below).
6. Upload PDF to GCS at `agreements/{lead_id}/{uuid}.pdf`.
7. Insert into `agreements` table.
8. Update lead status to `'responded'`.
9. Log to audit_log.
10. Return `201` with the agreement record + signed GCS URL for download.

### 4. Agreement PDF generation — `lib/pdf/agreement.tsx`

Uses `@react-pdf/renderer`.

```typescript
export async function generateAgreementPDF(
  agreement: Agreement,
  lead: Lead,
  repInfo: RepresentativeInfo,
  claimantSsn: string  // decrypted for PDF only, never logged
): Promise<Buffer>
```

The PDF must include all fields required by FL 717.135(2):

**Page layout:**
- Header: "FLORIDA UNCLAIMED PROPERTY RECOVERY AGREEMENT" (bold, centered)
- Subtitle: "Pursuant to Florida Statute § 717.135"
- Horizontal rule

**Required disclosure block (these exact labels):**
- Total dollar amount of unclaimed property accounts claimed: `$XX,XXX.XX`
- Total percentage of authorized fees and costs: `XX%`
- Total dollar amount of fees and costs: `$XX,XXX.XX`
- Net dollar amount to be received by claimant: `$XX,XXX.XX`
- Unclaimed property account number: `[FL Property ID]`

**Claimant's Representative section:**
- Name, Address, Email, Phone, License Number, License Type

**Claimant section:**
- Claimant name
- SSN / TIN: `[rendered as provided — include a note that this is sensitive]`

**Signature block:**
- "Claimant Signature: _________________________ Date: __________"
- "By signing above, I authorize [Rep Name] to file a claim on my behalf..."

**Footer:**
- "This agreement is governed by Florida Statute § 717.135. Any fee exceeding 30% of the recovered amount will be reduced to 30% by the Florida Department of Financial Services."
- Page number

> **Note:** This is a replica of the required disclosures, not the literal FL-DFS form. Per the PRD, because generic DocuSign is not permitted and the approved e-signature product is not yet confirmed, v1 uses wet signatures. The PDF is printed, signed by hand, and scanned back. A note should appear on the generated PDF: "DRAFT — Requires wet signature before filing."

### 5. Upload signed agreement

`POST /api/agreements/[id]/upload-signed` — admin only.

Accepts `multipart/form-data` with a `file` (the scanned signed PDF). Uploads to GCS. Updates `agreements.signed_pdf_path` and `claimant_signed_at = NOW()`. Updates lead status to `'signed'`. Logs to audit_log.

### 6. Claim tracking — `app/api/claims/route.ts`

`POST /api/claims` — admin only. Creates a claim record after the agreement is signed and the claim package is ready to file.

Fields:
- `agreement_id` (required)
- `submitted_at` (defaults to now)
- `state_claim_number` (optional — assigned by state after filing)

Updates lead status to `'claim_filed'`.

`PATCH /api/claims/[id]` — admin only. Updates claim status, state_claim_number, status_notes, payout_amount, payout_date. When status is set to `'paid'`, updates lead status to `'paid'`.

**Claim status display on Lead detail Agreement tab:**
After a claim exists, show a status tracker on the Agreement tab:
- Preparing → Submitted → Under Review → Approved → Paid
- Visual step indicator (horizontal stepper)
- Current status highlighted
- "Check State Status" link that deep-links to:
  `https://www.fltreasurehunt.gov/ControlServlet?ActionForm=ClaimChkStatusExternal&Action=DIRECT`
- Admin can manually update the status via a dropdown + notes field

---

## Done when

- Agreement creation form validates fee cap and required fields
- SSN is encrypted before storage
- Agreement PDF generates with all required FL 717.135(2) disclosures
- PDF downloads correctly
- Signed agreement can be uploaded back to the lead record
- Claim tracking shows status progression
- Lead status advances through signed → claim_filed → paid
- Settings page lets admins configure representative credentials
- Missing credentials show a warning banner
- All agreement and claim actions logged to audit_log
