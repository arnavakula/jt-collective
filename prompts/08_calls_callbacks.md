# Prompt 08 — Call Log & Callback Triage

## Context

Inbound calls from leads are logged manually. Operators need to quickly log a call, link it to a lead, and flag if a callback is needed. The callbacks view surfaces overdue and upcoming callbacks in priority order.

---

## What to build

### 1. Calls page — `app/(dashboard)/calls/page.tsx`

Server component. Two tabs: **Log a Call** and **Callbacks**.

---

#### Callbacks tab (default)

The primary view. Sorted by urgency — overdue floats to top in red, today's calls in amber, future in neutral.

**Fetch query:**
```sql
SELECT c.*, l.owner_name, l.value, l.status as lead_status,
  u.first_name || ' ' || u.last_name as answered_by_name
FROM calls c
LEFT JOIN leads l ON c.lead_id = l.id
LEFT JOIN users u ON c.answered_by = u.id
WHERE c.callback_required = TRUE
  AND c.callback_completed = FALSE
ORDER BY
  CASE
    WHEN c.callback_due_at < NOW() THEN 0          -- overdue
    WHEN DATE(c.callback_due_at) = CURRENT_DATE THEN 1  -- today
    ELSE 2                                          -- future
  END ASC,
  c.callback_due_at ASC
```

**Table columns:**
- Priority indicator (red dot = overdue, amber = today, gray = future)
- Lead name (link to lead detail) — "Unknown" if no lead linked
- Which line (JT / Turner / Other)
- Call date
- Notes (truncated to 100 chars, "Show more" expands inline)
- Callback due date (formatted: "Overdue by 2 days" / "Today" / "In 3 days")
- "Mark Complete" button — calls `POST /api/calls/[id]/complete`

**Stats row above table:**
- Overdue: X (red)
- Due Today: X (amber)
- Upcoming: X (neutral)

---

#### All Calls tab

Full history of all logged calls, newest first. Filterable by:
- Date range
- Line (JT / Turner / Other)
- Direction (inbound / outbound)
- Has callback (yes/no)

Table columns: Date, Lead, Direction, Line, Answered By, Notes (truncated), Callback Required, Callback Due.

---

### 2. Log a Call modal — `components/calls/LogCallModal.tsx`

Used both from the Calls page and from the Lead detail page (Calls tab). The modal is triggered by a "Log a Call" button.

**Form fields:**

- **Which line was called** — radio buttons:
  - JT's line (651-274-8583)
  - Turner's line (774-262-9550)
  - Other

- **Direction** — radio buttons: Inbound / Outbound (default: Inbound)

- **Answered by** — select dropdown, pre-filled with current user. Admin can select any user. Employee can only select themselves.

- **Date/Time** — defaults to now. Editable (in case logging after the fact).

- **Link to a lead** — typeahead search field. As the user types an owner name, call `GET /api/leads?search=...&limit=10` and show dropdown results. Selecting a lead links the call. This field is optional — some calls can't be matched to a lead.

- **Notes** — textarea (required, minimum 10 characters)

- **Callback required?** — toggle switch (default: off)
  - When toggled on, show: **Callback due date** — date picker, defaults to tomorrow

**On submit:** Call `POST /api/calls`. Close modal. Show success toast: "Call logged" (or "Call logged with callback due [date]").

If opened from the Lead detail page, the lead field is pre-filled and locked (not editable).

---

### 3. Calls API

**`POST /api/calls`** — authenticated (any role).

Inserts a row into the `calls` table. Required: `line`, `answered_by`, `call_at`, `notes`. Optional: `lead_id`, `callback_required`, `callback_due_at`, `call_direction`.

Validation:
- If `callback_required = true`, `callback_due_at` must be provided and must be in the future.
- `answered_by` must be the current user unless the current user is an admin.

Logs to audit_log: action `'created'`, entityType `'calls'`.

Returns `201` with the created call record.

**`POST /api/calls/[id]/complete`** — authenticated (any role).

Sets `callback_completed = true`, `updated_at = NOW()`. Logs to audit_log. Returns `200`.

**`GET /api/calls`** — authenticated. Supports query params: `callback_pending` (boolean), `line`, `direction`, `lead_id`, `from_date`, `to_date`, `page`.

**`GET /api/calls/[id]`** — authenticated. Returns single call with linked lead and user info.

---

### 4. Floating "Log Call" button

Add a floating action button (bottom-right corner, indigo, phone icon) to the dashboard layout that opens the Log Call modal from anywhere in the app. This is a common workflow — operators need to log calls quickly without navigating away from their current page.

Implement this in the dashboard layout as a Client Component. Import `LogCallModal` and render it globally.

---

## Done when

- Callbacks tab shows calls sorted by urgency with correct color coding
- Overdue count appears on the admin dashboard (from Prompt 03)
- "Mark Complete" button updates the record and removes it from the callbacks view
- Log a Call modal works from both the Calls page and Lead detail page
- Typeahead lead search works in the call form
- Callback due date field appears and is required when callback is toggled on
- Floating log call button works from any page
- All call events are logged to audit_log
