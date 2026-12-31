# Client - public website and member dashboard

React 19 + Vite 8 + TypeScript application for the public gym website and, in later phases, the
member dashboard.

## Status

Application foundation, authentication UI, live public membership pricing, member billing, the
attendance slice, the trainer management UI and realtime chat/notifications. The public route shell,
layout, design tokens, typed API client, browser auth/session module, auth screens, protected
account page, active-plan pricing, Razorpay test-mode checkout, billing history, the single-use
attendance QR/history screen, the member training page, the trainer dashboard and the member/trainer
chat and notification centres are in place. The workout/member dashboard is not implemented yet.

Routes available today:

- `/` - home
- `/about` - gym overview
- `/membership` - active membership plans with INR pricing, duration, features and branch availability
- `/contact` - contact details structure
- `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password` - auth flows
- `/account` - protected identity account page
- `/billing` - protected subscription purchase/renewal, checkout and payment history
- `/attendance` - protected attendance QR, current check-in, check-out, stats and visit history
- `/training` - member training: assigned trainer, slot booking, reschedule and cancellation
  (`RequireAuth`)
- `/trainer` - trainer dashboard: assignments, schedule and session
  confirm/complete/missed/cancel/reschedule (`RequireTrainer`)
- `/messages` - protected member/trainer conversations with live delivery and persisted history
- `/notifications` - protected in-app notification centre with unread badge and mark-read actions
- any other path - not-found page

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
    auth/       # form field, auth shell, protected-route guard
    layout/     # site shell, header, footer
    ui/         # reusable presentational components
    ErrorBoundary.tsx
  lib/          # env access, API client, auth session, document title
  pages/        # route-level components (lazy loaded)
  styles/       # design tokens and global styles
  navigation.ts
  App.tsx       # route table
```

The API client parses the server response envelope, applies a timeout, sends the refresh cookie
with `credentials: include` and converts failures into `ApiError`. `src/lib/auth.ts` implements
registration/login/verification/reset/logout, keeps the access token in memory only, restores the
session through the HttpOnly refresh cookie, and performs at most one shared refresh plus one retry
on a 401. `src/lib/AuthContext.tsx` exposes the session and auth actions to routes; protected
routes redirect to `/login` and return to the requested path after sign-in. The attendance page
renders the member's single-use QR locally, refreshes it before expiry, supports manual
regeneration/revocation and shows today's status, visit stats and paginated history. The training
pages call the authenticated `/api/v1/training` client: members see their assignment, book an
available slot and reschedule/cancel sessions, while trainers see their assigned members and
schedule and can confirm, complete, mark missed, cancel or reschedule sessions. `SiteHeader`
exposes role-aware links to both pages. Never store tokens in localStorage or sessionStorage.
