# Admin - administrator and trainer console

React 19 + Vite 8 + TypeScript application for the gym administrator and trainer console.

## Status

Application foundation, admin authentication, the branch/plan/trainer/member catalogue UI,
subscription/payment management, attendance operations, trainer management/scheduling and the
notification centre and admin Reports & Analytics. The
console shell, route table, responsive sidebar, design tokens, typed API client, admin auth/session
module, role-gated login, route guards and sign-out are in place. Branch, membership-plan,
trainer-profile, member-profile, subscription, payment, attendance roster/scanner, trainer
availability/assignment/schedule and Reports screens are live; refunds, invoices, exercises,
workouts, enquiries, settings and audit remain planned placeholders.

Routes available today:

- `/login` - admin sign-in (outside the console shell)
- `/` - redirects to `/dashboard`
- `/dashboard` - console overview and build status
- `/branches` - branch catalogue management
- `/plans` - membership-plan management
- `/trainers` - trainer-profile management
- `/members` - member-profile management and status changes
- `/subscriptions` - subscription lifecycle, manual activation, pause/resume and cancellation
- `/attendance` - daily roster, manual check-in, check-out and audited corrections
- `/attendance/scanner` - camera/manual QR scanning and member lookup check-in
- `/training/availability` - weekly slots, dated exceptions and bookable-slot preview
- `/training/assignments` - create/end trainer assignments and view member history
- `/training/schedule` - session booking, status changes, reschedule and daily timetable
- `/notifications` - admin notification centre with unread badge and mark-read actions (no private
  chat access)
- `/reports` - admin-only KPIs, charts, filters, tables and CSV downloads
- other modules in `src/navigation.ts` - shared planned-module placeholder
- any other path - not-found page

> UI access is not security. Module routes now require an authenticated session whose server-issued
> role is `admin`, but server-side authorization remains the boundary for every future API call.

## Commands

```bash
npm install
npm run dev        # Vite dev server
npm run build      # type-check (project references) + production build
npm run preview    # serve the production build locally
npm run lint       # ESLint
npm run typecheck  # tsc -b
npm run test       # Vitest (jsdom)
```

## Environment

Copy `.env.example` to `.env` and adjust local values. All `VITE_*` variables are public and are
inlined into the browser bundle - never store a secret in one. See `docs/10-environment.md`.

## Structure

```text
src/
  components/
    auth/       # form field, protected-route guard
    layout/     # console shell, sidebar, top bar
    ui/         # reusable presentational components
    ErrorBoundary.tsx
   lib/          # env/API client, auth session, catalogue/member/training clients, document title
   pages/        # dashboard, catalogue/member/training management, module placeholder, not-found
  styles/       # design tokens and global styles
  navigation.ts # sidebar groups and module routes
  App.tsx       # route table
```

Adding a navigation item in `src/navigation.ts` automatically registers its route. Module screens
replace the placeholder as each feature lands.

`src/lib/auth.ts` only accepts sessions whose server-issued role is `admin`, also re-checking the
role after a refresh. It keeps the access token in memory, uses the HttpOnly refresh cookie for
session restore, performs at most one shared refresh plus one retry on a 401, and never stores
tokens in localStorage. `src/lib/AdminAuthContext.tsx` exposes the session to the login screen,
route guard and top bar. Protected routes redirect to `/login`; sign-out revokes the current
session and returns to the login screen. The attendance pages use the staff attendance API for the
roster, QR/manual check-in, check-out and corrections; the API enforces admin/trainer roles and
trainer branch scope. The training screens use the `/api/v1/training` client for availability
(weekly/exception editor and slot preview), assignments (create/end/history) and schedules
(booking, status and reschedule); these routes are added to the sidebar through
`src/navigation.ts`.
