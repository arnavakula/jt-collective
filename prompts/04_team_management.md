# Prompt 04 — Team Management (Employees Module)

## Context

Admin-only section. JT and Turner need to invite employees, view their profiles, track their activity, and deactivate accounts. This prompt builds the full team management module.

---

## What to build

### 1. Team list page — `app/(dashboard)/team/page.tsx`

Server component. Admin only — redirect non-admins to `/dashboard/leads`.

Fetch all users (both active and inactive) ordered by `created_at ASC`.

**Page layout:**
- Page header: "Team" + "Invite Employee" button (opens the invite modal)
- A table with columns:
  - Avatar (initials)
  - Name (link to their profile page)
  - Email
  - Role badge
  - Status badge (Active / Inactive)
  - Last login (formatted as relative time, e.g. "3 hours ago", or "Never")
  - Actions: "View Profile" link

Show inactive users at the bottom, visually dimmed.

### 2. Invite employee modal — `components/team/InviteModal.tsx`

Client component modal triggered by the "Invite Employee" button.

Form fields:
- First Name (required)
- Last Name (required)
- Email (required, validated as email format)
- Password setup method — radio buttons:
  - **"Send invite link"** — system emails a secure link (48-hour expiry)
  - **"Set password now"** — admin enters a temporary password; employee must change on first login

When "Set password now" is selected, show a password field (min 12 chars).

On submit, call `POST /api/team/invite`.

Show success toast: "Invite sent to [email]" or "Account created for [name]". Close modal and refresh the team list.

### 3. Invite API — `app/api/team/invite/route.ts`

`POST /api/team/invite` — admin only.

Logic:
1. Verify session is admin.
2. Validate fields.
3. Check email is not already in use in `users` table.
4. **Method: email_link:**
   - Create user row with `password_hash = null`, `status = 'active'`, `must_change_password = true`
   - Generate a random UUID token
   - Insert into `user_invites` with `method = 'email_link'`, `expires_at = NOW() + INTERVAL '48 hours'`
   - Send invite email (see email helper below)
5. **Method: set_now:**
   - Hash the temp password
   - Create user row with `password_hash = hash`, `status = 'active'`, `must_change_password = true`
   - Insert into `user_invites` with `method = 'set_now'`, `temp_password_hash = hash`
6. Log to audit_log: action `'created'`, entityType `'users'`
7. Return `201` with the new user's id.

### 4. Email helper — `lib/email.ts`

Simple email sender using Node's built-in `https` to call a transactional email API. Support two providers via env vars:

```
EMAIL_PROVIDER=smtp  # or 'sendgrid' or 'none'
SMTP_HOST=
SMTP_PORT=
SMTP_USER=
SMTP_PASS=
FROM_EMAIL=noreply@jtcollective.com
```

If `EMAIL_PROVIDER=none` (default for local dev), log the email to the console instead of sending. Export:

```typescript
sendEmail(to: string, subject: string, htmlBody: string): Promise<void>
```

Invite email template:
- Subject: "You've been invited to JT Collective CRM"
- Body: name, a clear call-to-action button linking to `{APP_URL}/accept-invite?token={token}`, and a note that the link expires in 48 hours.

### 5. Employee profile page — `app/(dashboard)/team/[id]/page.tsx`

Server component. Admin-only.

Fetch:
- The user record
- Their lifetime stats (aggregate queries)
- Recent activity from audit_log

**Layout — three sections:**

**Section 1: Identity block**
- Large avatar (initials)
- Full name, email
- Role badge, Status badge
- "Added by [name] on [date]"
- Last login timestamp
- This week's action count (count of audit_log entries in last 7 days for this user)

**Section 2: Stats row** (four cards)
- Leads enriched (all-time) — count from audit_log where action='updated' and entity_type='leads' by this user
- Calls logged — count from calls table by this user
- Letters generated — count from letter_sends by this user
- Total dollar value worked — sum of lead values where the lead was enriched/assigned to this user

**Section 3: Activity feed**
- Filterable by category: All / Enrichment / Calls / Letters / Edits / Logins
- Show last 50 entries
- Each row: icon for category, description of action, timestamp (relative + absolute on hover)
- Paginate with "Load more" (fetch next 50)

**Admin action buttons** (right side of the identity block):
- "Reset Password" — opens a confirmation modal, then calls `POST /api/team/[id]/reset-password`
- "Deactivate Account" — red button, opens a confirmation modal with a warning, then calls `POST /api/team/[id]/deactivate`
- If account is already inactive, show "Reactivate Account" button instead

### 6. Reset password API — `app/api/team/[id]/reset-password/route.ts`

`POST` — admin only.

Generates a new random 12-character temp password (letters + numbers). Hashes it. Updates `password_hash` and sets `must_change_password = true`. Does NOT email it (v1 — admin shares out-of-band). Returns `200` with `{ tempPassword }` so the admin can copy it from a modal.

Show the temp password in a modal with a "Copy to clipboard" button and a warning: "Share this securely. It won't be shown again."

### 7. Deactivate API — `app/api/team/[id]/deactivate/route.ts`

`POST` — admin only.

Sets `status = 'inactive'` on the user. Logs to audit_log. Returns 200.

The user's session is invalidated on their next request (middleware checks user status from DB on each request, or more simply: the JWT will still be valid for up to 30 minutes — acceptable for MVP).

### 8. Reactivate API — `app/api/team/[id]/reactivate/route.ts`

`POST` — admin only. Sets `status = 'active'`. Logs to audit_log. Returns 200.

### 9. Own profile page — `app/(dashboard)/profile/page.tsx`

Available to all users. Shows their own identity info (read-only) and two editable fields:
- First Name + Last Name (combined form, calls `PATCH /api/profile`)
- Change Password (separate form: current password + new password + confirm, calls `POST /api/profile/change-password`)

Add "Profile" link to sidebar bottom (near the avatar/sign-out area) for all users.

### 10. Profile APIs

`PATCH /api/profile` — authenticated user updates their own name. Validates, updates, logs to audit_log.

`POST /api/profile/change-password` — requires current password verification. Updates hash. Logs to audit_log.

---

## Done when

- Admin can invite a new employee via email link or temp password
- Team list shows all users with status
- Admin can view an employee's profile with stats and activity feed
- Admin can reset a password and see the temp password in a modal
- Admin can deactivate and reactivate accounts
- Any user can update their name and change their password from their own profile
- All actions are logged to audit_log
