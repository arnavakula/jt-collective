# Prompt 03 — Dashboard Shell & Navigation

## Context

Auth is working. Now build the dashboard layout shell — the persistent sidebar, top header, and the admin overview dashboard page. All authenticated pages live inside `app/(dashboard)/`.

---

## What to build

### 1. Dashboard layout — `app/(dashboard)/layout.tsx`

Server component that wraps all dashboard pages. Renders:
- `<Sidebar />` on the left (fixed, full height)
- `<Header />` on the top
- `{children}` in the main content area

The layout should check for a valid session server-side (using `getSession()` from `lib/auth.ts` reading the cookie from the incoming request headers). If no session, redirect to `/login`.

Pass the session user down via a layout-level context or as a prop to child server components.

### 2. Sidebar — `components/layout/Sidebar.tsx`

Client component. Fixed left sidebar, ~240px wide.

**Top section:**
- JT Collective wordmark + "CRM" badge
- Small nav links with icons (use lucide-react for all icons):

| Label | Icon | Route | Role restriction |
|---|---|---|---|
| Dashboard | `LayoutDashboard` | `/dashboard` | Admin only |
| Leads | `Users` | `/dashboard/leads` | All |
| Enrichment | `Search` | `/dashboard/enrichment` | All |
| Letters | `Mail` | `/dashboard/letters` | All |
| Calls | `Phone` | `/dashboard/calls` | All |
| Team | `UserCog` | `/dashboard/team` | Admin only |
| Audit Log | `ClipboardList` | `/dashboard/audit` | Admin only |

Show admin-only items only when the session user's role is `admin`. Use `useSession()` to get the current user.

Highlight the active route using Next.js `usePathname()`.

**Bottom section:**
- Avatar (initials-only, colored background — derive color from name hash)
- User's full name
- Role badge (`Admin` or `Employee` — subtle pill)
- Sign out button

### 3. Header — `components/layout/Header.tsx`

Slim top bar (~56px). Shows:
- Page title (passed as prop or derived from route)
- Right side: current date, notification bell (non-functional placeholder in v1)

### 4. Shared UI components

Build these reusable components in `components/ui/`:

**`Badge.tsx`** — colored pill for status labels. Props: `status` (maps to color) and `label`. Status color map:
- `scraped` → gray
- `enriching` → blue
- `ready` → indigo
- `mailed_1st` / `mailed_2nd` / `mailed_final` → yellow
- `responded` → orange
- `signed` → purple
- `claim_filed` → teal
- `paid` → green
- `closed` / `archived` / `no_response` → gray
- `deceased` → red

**`Avatar.tsx`** — initials avatar. Props: `firstName`, `lastName`, `size` (sm/md/lg). Derives a consistent background color from the name using a simple hash → one of 8 predefined Tailwind colors.

**`Card.tsx`** — simple white card with shadow and rounded corners. Props: `children`, optional `className`.

**`Button.tsx`** — button with variants: `primary` (indigo), `secondary` (gray outline), `danger` (red), `ghost`. Props: `variant`, `size` (sm/md/lg), `loading` (shows spinner), `disabled`, `onClick`, `type`, `children`.

**`Input.tsx`** — styled text input. Props: `label`, `error`, `hint`, and all standard input props. Shows red border + error text when `error` is set.

**`Select.tsx`** — styled select dropdown. Same props pattern as Input.

**`Modal.tsx`** — accessible modal dialog. Props: `open`, `onClose`, `title`, `children`. Closes on backdrop click and Escape key. Uses a portal.

**`Table.tsx`** — a simple table wrapper that applies consistent Tailwind styles to `thead`, `tbody`, `tr`, `th`, `td`.

**`EmptyState.tsx`** — empty state illustration (icon + heading + subtext). Props: `icon`, `heading`, `subtext`, optional `action` button.

**`Spinner.tsx`** — loading spinner SVG.

**`Toast.tsx` / `useToast.ts`** — simple toast notification system. Support `success`, `error`, `info` variants. Toasts appear bottom-right, auto-dismiss after 4 seconds.

### 5. Admin dashboard page — `app/(dashboard)/dashboard/page.tsx`

Server component. Admins only — redirect employees to `/dashboard/leads` if their role is `employee`.

Fetch all dashboard stats server-side in parallel using `Promise.all`:

**Stats queries:**
```sql
-- Pipeline value (sum of active lead values)
SELECT COALESCE(SUM(value), 0) as pipeline_value
FROM leads WHERE status NOT IN ('closed', 'archived', 'no_response', 'deceased');

-- Active lead count
SELECT COUNT(*) as active_leads
FROM leads WHERE status NOT IN ('closed', 'archived', 'no_response', 'deceased');

-- Letters due today
SELECT COUNT(*) as letters_due
FROM letter_sends WHERE status = 'queued' AND DATE(queued_at) = CURRENT_DATE;

-- Pending callbacks (overdue + today)
SELECT
  COUNT(*) FILTER (WHERE callback_due_at < NOW()) as overdue,
  COUNT(*) FILTER (WHERE DATE(callback_due_at) = CURRENT_DATE) as due_today
FROM calls
WHERE callback_required = TRUE AND callback_completed = FALSE;

-- Conversion funnel (last 30 days)
SELECT status, COUNT(*) FROM leads
WHERE created_at >= NOW() - INTERVAL '30 days'
GROUP BY status;
```

**Dashboard layout:**

Row 1 — four stat cards:
- Pipeline Value (formatted as currency e.g. `$1,240,500`)
- Active Leads (count)
- Letters Due Today (count, link to `/dashboard/letters`)
- Pending Callbacks (count, with overdue in red if > 0)

Row 2 — Conversion Funnel:
- A horizontal bar / step funnel showing: Scraped → Enriched → Mailed → Responded → Signed → Recovered
- Show counts at each stage for the last 30 days
- Render as a simple HTML/CSS visual — no chart library needed, just styled divs with flex

Row 3 — two columns:
- Left: Recent Activity feed (last 20 audit log entries, formatted as "User did X to Lead Y — 2 hours ago")
- Right: Today's Worklist — quick-links to: Enrichment queue count, Print queue count, Overdue callbacks count

### 6. Employee default page

`app/(dashboard)/page.tsx` — a simple redirect:
- Admins → `/dashboard/dashboard`
- Employees → `/dashboard/leads`

---

## Done when

- Logging in as an admin shows the dashboard with live stats from the database
- Sidebar navigation works and highlights the active route
- Admin-only nav items are hidden for employee users
- The shared UI components (Button, Input, Modal, Badge, Toast) are usable and consistent
- The page is responsive down to 1024px wide (sidebar collapses is not required in v1, just ensure nothing breaks)
