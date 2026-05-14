# Prompt 02 — Authentication & Login

## Context

The JT Collective CRM uses custom JWT-based authentication stored in an `httpOnly` cookie. Prompt 01 created the database schema, auth helpers (`lib/auth.ts`), and middleware. This prompt builds the login UI and all auth API routes.

There are two user roles: `admin` and `employee`. Both log in the same way. Role-based UI differences are handled in later prompts.

---

## What to build

### 1. Login page — `app/(auth)/login/page.tsx`

A clean, professional login screen. Not a generic template — style it for a real internal business tool.

Layout:
- Centered card on a dark gray background (`#0f172a` or similar)
- JT Collective logo/wordmark at the top (text-based, styled with Tailwind — no image needed)
- Subtitle: "Internal Operations Platform"
- Form fields: Email, Password
- "Sign in" submit button (full width, dark)
- No "forgot password" link in v1 — admins reset passwords manually
- Show/hide password toggle on the password field
- Display error message inline below the form (e.g., "Invalid email or password") — never indicate which field was wrong
- Loading state on the submit button while the request is in flight

This is a Client Component (`"use client"`). Use `fetch` to call `/api/auth/login`.

On success (200), the API sets the session cookie. Redirect to `/dashboard`.

### 2. Login API route — `app/api/auth/login/route.ts`

`POST /api/auth/login`

Request body: `{ email: string; password: string }`

Logic:
1. Validate that both fields are present. Return `400` if not.
2. Look up user by email in the `users` table. Check `status = 'active'`.
3. Verify password with `verifyPassword()` from `lib/auth.ts`.
4. If invalid (user not found, inactive, or wrong password): return `401` with `{ error: 'Invalid email or password' }`. Never distinguish between user-not-found and wrong-password.
5. On success:
   - Update `last_login_at` on the user record.
   - Sign a JWT with `signToken({ id, email, role, name: first_name + ' ' + last_name })`.
   - Set cookie: `jtcrm_session`, `httpOnly: true`, `secure: true` (in production), `sameSite: 'lax'`, `path: '/'`, `maxAge: 1800` (30 minutes).
   - Log the login to `audit_log` (action: `'login'`, entityType: `'users'`, entityId: user.id).
   - Return `200` with `{ role }`.

### 3. Logout API route — `app/api/auth/logout/route.ts`

`POST /api/auth/logout`

Clears the `jtcrm_session` cookie (set it with `maxAge: 0`). Log action: `'logout'`. Return `200`.

### 4. Session API route — `app/api/auth/session/route.ts`

`GET /api/auth/session`

Returns the current session user (`{ id, email, role, name }`) or `401` if no valid session. Used by client components to get the current user without re-hitting the DB.

### 5. Auth context — `lib/session-context.tsx`

A React context provider (`SessionProvider`) that:
- Fetches `/api/auth/session` on mount
- Exposes `{ user, loading, logout }` via `useSession()` hook
- `logout()` calls `POST /api/auth/logout` then redirects to `/login`

Wrap the dashboard layout with `SessionProvider`.

### 6. Force password change flow

If a user's `password_hash` is null (invited via email link, hasn't set password yet) OR the account was just created with a temp password and `must_change_password` flag is set — redirect them to `/set-password` on login.

Create a simple `app/(auth)/set-password/page.tsx`:
- Two fields: New Password, Confirm Password
- Minimum 12 characters enforced client-side
- Calls `POST /api/auth/set-password`

Create `app/api/auth/set-password/route.ts`:
- Requires valid session cookie (user must be logged in with temp credentials)
- Validates password length ≥ 12 chars
- Hashes and updates `password_hash` in users table
- Clears `must_change_password` flag (add this boolean column to users table if not already present)
- Logs to audit_log
- Returns 200

Add `must_change_password BOOLEAN NOT NULL DEFAULT FALSE` to the users table migration if not already there.

### 7. Accept invite flow

Create `app/(auth)/accept-invite/page.tsx`:
- Reads `?token=` from the URL query string
- Calls `GET /api/auth/accept-invite?token=...` to validate the token
- If valid: shows a "Set your password" form (same as above)
- If expired or invalid: shows an error message

Create `app/api/auth/accept-invite/route.ts`:
- `GET`: validates the token against `user_invites` table (not expired, not already accepted). Returns 200 with `{ email }` or 400/404.
- `POST`: body `{ token, password }`. Sets the user's `password_hash`, marks `user_invites.accepted_at`, sets `must_change_password = false`. Logs to audit_log. Returns 200.

---

## Styling notes

- Use Tailwind exclusively — no CSS modules or styled-components
- The login page should feel polished: subtle shadow on the card, smooth focus rings on inputs
- Error states: red border on inputs, red text for error message
- Loading: spinner icon or "Signing in..." text on the button
- The overall color palette for the app is: dark navy sidebar, white content area, indigo/blue accent color for primary actions

---

## Done when

- Navigating to `/login` shows the login form
- Logging in with `jt@jtcollective.com` / `ChangeMe123!` (seeded in Prompt 01) sets the cookie and redirects to `/dashboard`
- Wrong credentials return an error message on the form
- Visiting `/dashboard` without a cookie redirects to `/login`
- `POST /api/auth/logout` clears the cookie and redirects to `/login`
- The set-password flow works for temp-password users
