# 12 — Implementation Roadmap

> **Phase status: Phases 0-5 are delivered, along with the trainer management and scheduling
> slice (Phase 5A).** This includes the foundation, authentication, catalogue/member profiles,
> subscriptions, Razorpay test-mode checkout/payment verification, signed webhooks, reconciliation,
> QR attendance and the authenticated `/api/v1/training` module with admin and client training UI.
> Remaining Phase 4 items include refunds, invoices, policy-window enforcement and a scheduled
> expiry/reminder job. Trainer branch-scoped member access, admin `/users` management, seeds and
> public branch/trainer pages also remain pending. Attendance and training UI slices from Phases
> 10-11 are delivered ahead of the remaining public/admin modules. Phase 7 chat and the delivered
> notification workflows are implemented across all three packages; payment/membership automated
> notification triggers and a dedicated socket-client test remain open.

---

## 1. Phase overview

| Phase | Name | Primary target | Depends on |
|:---:|------|----------------|-----------|
| 0 | Repository & tooling foundation | All | — |
| 1 | Server foundation | `server/` | 0 |
| 2 | Authentication & user domain | `server/` | 1 |
| 3 | Gym core domain (branches, plans, trainers, members) | `server/` | 2 |
| 4 | Subscriptions & payments | `server/` | 3 + Razorpay |
| 5 | Attendance & QR | `server/` | 4 |
| 5A | Trainer management & scheduling | `server/`, `client/`, `admin/` | 3, 5 |
| 6 | Content: exercises, workouts, media | `server/` | 3 + Cloudinary |
| 7 | Notifications & realtime chat | `server/` | 2 + 3 |
| 8 | Enquiries & lead pipeline | `server/` | 3 |
| 9 | Analytics, reports, settings | `server/` | 4, 5, 6, 8 |
| 10 | Public website + member dashboard UI | `client/` | 2, 3, 4, 5, 6, 7, 8 |
| 11 | Admin & trainer dashboard UI | `admin/` | 2, 3, 4, 5, 6, 7, 8, 9 |
| 12 | Hardening, E2E, deployment | All | 10, 11 |

Phases 1–9 are **server-first**: each API module is delivered with tests before any UI consumes
it. Phases 10–11 then build the frontends against a stable, tested API.

---

## 2. Detailed phases

### Phase 0 — Repository & tooling foundation

**Status:** COMPLETE.

**Goal:** a minimal three-package repository that CI can validate, with no business features.

**Delivered**
- Git repository with `main` and `dev`; `.gitignore`, `.editorconfig`, Prettier config, root `README.md`.
- Three independent npm packages: `client/`, `admin/`, `server/`, each with `.env.example` and `README.md`.
- TypeScript in all three packages (server: `NodeNext` ESM, `tsc` build to `dist/`, `tsx` dev runner).
- ESLint (flat config) + Prettier configured in all three packages.
- Vitest configured in all three packages; the server uses Supertest against the Express app.
  `mongodb-memory-server` is deferred to Phase 1, when persistence is introduced.
- GitHub Actions CI: lint → type-check → test → build matrix for `server`, `client`, `admin`,
  plus gitleaks secret scanning and a guard against tracked `.env` files.
- npm scripts for `dev`, `lint`, `typecheck`, `test`, `build` in each package plus root convenience scripts.
- Scaffold-only routes/pages to prove the toolchain: `GET /api/v1/health`, a client landing page, an admin landing page.

**Exit criteria**
- `npm ci && npm run lint && npm run test && npm run build` passes in all three packages.
- CI is green on `dev`.
- A secret scan passes on a repo containing a deliberately fake `.env.example`.
- `.gitignore` provably excludes a `.env` file (`git check-ignore -v server/.env`).

> `render.yaml` / `vercel.json` are deferred to Phase 12 when the platforms are actually connected;
> no account is linked during Phase 0.

---

> The client and admin application shells (routing, layout, design system and typed API client)
> were delivered after Phase 0 as pre-work for Phases 10–11. They contain no business features and
> do not change the phase status.

### Phase 1 — Server foundation

**Status:** PARTIAL — the foundation required by auth is delivered; structured logging, branch scope,
global/business limiters and test factories remain.

**Goal:** a running Express service with config, database, middleware, and no features.

**Delivered (database foundation)**
- `src/config/env.ts` — Zod-validated environment with a production `MONGODB_URI` guard.
- `src/config/database.ts` — Mongoose connection lifecycle, sanitized errors and readiness ping.
- `src/app.ts` + `src/index.ts` — liveness/readiness endpoints and graceful shutdown.
- Models: `User`, `Branch`, `TrainerProfile`, `Member`, `GymSettings`.
- `tests/support/mongo.ts` — isolated in-memory Mongo harness plus model and readiness tests.

**Delivered with Phase 2**
- Error envelope/`HttpError` handling, body validation, route-specific auth rate limiting,
  `authenticate` and deny-by-default `authorize` middleware.
- Validated request IDs, reject-based request sanitisation, `AuditLog` model/service and auth audit
  events.
- In-memory Mongo harness and auth/rate-limit/audit/unit tests.

**Remaining work items**
- `src/utils/logger.ts` — pino with secret redaction.
- `branchScope.ts`; global and business-route limiters.
- Privileged-mutation audit events and an audit-log read API.
- Test factories for future service/API suites.

**Exit criteria**
- The server boots with a valid `.env` and refuses to boot without required secrets.
- `/health` and `/health/ready` return 200 with a reachable database.
- An invalid request body returns `VALIDATION_ERROR` with field details.
- A route behind `authenticate` returns 401 without a token and 403 with the wrong role.
- Auth rate limiting returns 429 past the route threshold; global limiting remains pending.
- Unit + integration tests pass; CI green.

---

### Phase 2 — Authentication & user domain

**Status:** DELIVERED (core authentication). `/users` administration remains in Phase 3.

**Goal:** members and staff can register, verify, log in, refresh, and recover.

**Delivered**
- Models: `User` auth state, `OtpRecord`, `RefreshToken`, `PasswordResetToken`.
- Services: `auth.service`, `otp.service`, mail adapters, password/token utilities.
- Integration: Brevo transactional HTTP API plus an in-memory mock; no SMTP dependency.
- Routes: register, verify/resend email, login, refresh, logout, logout-all, forgot/reset
  password, get/update own profile, and an admin-only authorization diagnostic.
- Rate limiting per IP and per hashed identity on auth routes; strict Zod schemas and a
  reject-based sanitizer that block operator/prototype injection, role injection and unknown keys.
- Auth audit events with request-ID correlation and hashed network identifiers.
- Client auth UI: login, register, verify, forgot/reset, protected identity account and sign-out.
- Admin auth UI: role-gated login, guarded routes, session label and sign-out.
- Tests: utility, mail, limiter, sanitizer, audit and full auth HTTP integration suites, plus
  client/admin auth component tests.

**Deferred**
- `POST /auth/change-password`, session listing/revocation, optional login OTP, phone verification.
- Role/permission summary in `/auth/me` (the safe user includes the role; finer permissions are
  not modelled yet).
- `/users` admin CRUD (Phase 3).

**Exit criteria — all met for implemented routes**
- Register → verification email (mock mode in CI) → verify → login → refresh → logout works.
- The account locks after 5 failed logins; errors do not reveal whether the email exists.
- A refresh token cannot be used twice; reuse revokes the whole family.
- `/forgot-password` returns an identical response for existing and non-existing emails.
- An email code works once, expires after 10 minutes, and locks after 5 wrong attempts.
- Role authorization for the implemented protected route is covered by integration tests.

---

### Phase 3 — Gym core domain

**Status: catalogue and admin member-profile slice delivered; member self-service/scope work pending.**

**Goal:** branches, plans, trainers and members are manageable by admins.

**Delivered**
- Models: `Branch`, `MembershipPlan`, `TrainerProfile`, `Member`.
- Services + routes for branch, plan, trainer and member admin management, plus public
  branch/plan reads.
- Admin branch/plan/trainer/member screens and public plan pricing.
- Member creation attaches an existing eligible verified user; member-code generation, profile
  updates, status changes, search/filter and audit events are covered by integration tests.
- Catalogue validation, pagination/search, slug uniqueness and branch validation.

**Pending**
- Member self-service profile routes and trainer branch-scoped member reads.
- Admin user management (`/users`) - create staff, change role, deactivate.
- Branch-scope derivation for member/trainer data; current routes are admin-only.
- Trainer account provisioning/invitation workflow.
- Seed script with fake data for local development.
- Public branch and trainer profile pages.

**Exit criteria**
- An admin can create a branch, a plan, a trainer and a member via the API. **Delivered for an
  existing eligible member account.**
- A trainer can list members only from their assigned branches (verified by integration test).
- A member can read and update only their own profile; other members' records return 403/404.
- `role` cannot be changed by a member or by a non-admin.
- Deactivation guards work; no catalogue or member delete endpoint exists yet.

---

### Phase 4 — Subscriptions & payments (Razorpay test mode)

**Goal:** a member can pay for a plan and become active; an admin can manage subscriptions.

**Status:** checkout slice delivered (member billing, admin subscription management, idempotent
orders, signature verification and signed webhooks). The capture state machine now flags
captured-but-unapplicable payments as `reconciliation_required` with an admin reconciliation
workflow, and the webhook route is rate-limited, body-size-capped and has bounded invalid-signature
auditing. Refunds, invoices, cancellation/refund policy enforcement and a scheduled expiry/reminder
job remain open.

**Work items**
- Models: `Subscription`, `Payment`.
- Services: `subscription.service`, `payment.service`; Razorpay HTTP helpers in
  `integrations/razorpay`.
- Routes: `/subscriptions`, `/payments`, `/payments/reconciliation[/run]`, `/webhooks/razorpay`.
- `Idempotency-Key` support on order creation.
- Webhook handler using the **raw** body for signature verification.
- Shared capture state machine (verify + webhook) with `reconciliation_required` handling.
- Admin reconciliation report + idempotent safe-repair run (audit-logged).
- Expiry job: mark subscriptions expired, queue renewal reminders.
- Admin manual activation (audit-logged).

**Exit criteria**
- A member creates an order; a mocked capture activates the subscription exactly once.
- A tampered signature leaves the subscription `pending_payment` (integration test).
- The server-side amount check rejects a payment whose amount differs from the plan price.
- Replaying the same `Idempotency-Key` returns the original order, not a new one.
- A duplicate webhook event does not create a second payment.
- A capture that cannot be applied (subscription cancelled mid-checkout) is flagged
  `reconciliation_required` and the reconciliation run resolves it idempotently once the
  subscription is active again.
- The expiry job marks a subscription expired exactly on its end date.

---

### Phase 5 — Attendance & QR

**Status:** DELIVERED and covered by automated tests.

**Goal:** QR check-in works end-to-end and cannot be duplicated or forged.

**Work items**
- Models: `Attendance`, `QrToken`.
- Services: `qr.service`, `attendance.service`.
- Routes: `/attendance` (member, trainer, admin groups).
- Atomic token claim + unique partial index for the check-in insert (no multi-document transaction).
- Business-day computation in IST (`server/src/utils/date.util.ts`).

**Exit criteria**
- Issue a QR → scan → exactly one `Attendance` row is created.
- A second scan of the same token returns `409 DUPLICATE_ATTENDANCE` and creates no row.
- An expired token, a token from another branch, and a token for a member without an active
  subscription are all rejected.
- A member with a suspended account cannot check in.
- A trainer can only scan for their assigned branch.
- Manual check-in writes an `AuditLog` entry.

---

### Phase 5A — Trainer management and scheduling

**Status:** DELIVERED across the server, member client and admin console; covered by automated tests.

**Goal:** members can find a trainer, receive an assignment and book/reschedule sessions; staff can
maintain availability, assignments and the daily schedule.

**Delivered**
- Models: `TrainerAvailability`, `TrainerAssignment` and `TrainingSession`, with a unique partial
  index for one active assignment per member and unique multikey busy-minute indexes for slot
  conflicts.
- Routes under `/api/v1/training`: authenticated trainer directory/detail, availability/slots,
  assignments and sessions (status transitions and reschedule). Trainers are limited to their own
  profile/schedule; members may only read their own records.
- Rules: active trainer (active profile/user, verified email, at least one active branch); active
  member/user with an unexpired active subscription at the matching profile/subscription branch;
  one active assignment per member; 60-minute lead time; 60-day horizon; role-restricted status
  transitions; member reschedule resets to `requested`.
- Admin screens at `/training/availability`, `/training/assignments` and `/training/schedule`, with
  sidebar entries: weekly/exception editor and slot preview, assignment create/end/history, session
  booking/status/reschedule and daily schedule.
- Client screens at `/training` (`RequireAuth`) and `/trainer` (`RequireTrainer`), with `SiteHeader`
  links.
- Audit actions: `trainer.availability_updated`, `training.assignment_created`,
  `training.assignment_ended`, `training.session_requested`, `training.session_created`,
  `training.session_confirmed`, `training.session_cancelled`, `training.session_completed`,
  `training.session_missed` and `training.session_rescheduled`.

**Exit criteria**
- `server/tests/integration/training.integration.test.ts`: 4 passing tests covering the booking
  lifecycle, assignment enforcement, member-forbidden availability writes, overlapping-slot
  rejection, cancellation and reschedule history/audit.
- Client and admin typechecks pass.

---

### Phase 6 — Content: exercises, workouts, media

**Goal:** the content library and workout plans exist, with Cloudinary media.

**Work items**
- Models: `Exercise`, `WorkoutPlan`, `WorkoutLog`.
- Cloudinary integration: signed upload params + multipart upload endpoint.
- Routes: `/exercises`, `/workouts`.
- Search and filtering (text index + query params).
- Trainer assigns a plan to a member; the member logs a session.

**Exit criteria**
- An admin uploads an exercise image through the signed flow and it appears in the catalogue.
- A non-image upload is rejected with `UPLOAD_REJECTED`.
- Public exercise search returns correct results for muscle group and difficulty filters.
- A trainer assigns a workout plan; the member can see it and log a session.
- A member cannot read another member's workout log.

---

### Phase 7 — Notifications & realtime chat

**Status:** chat delivery, notification centre and the assignment/session/chat notification triggers
are delivered; automated payment/membership/enquiry/workout triggers and a dedicated socket-client
authorization test remain.

**Goal:** members can talk to their trainer in real time and receive notifications.

**Delivered**
- Models: `Notification`, `Conversation`, `Message`.
- Socket.IO gateway attached to the existing HTTP server: access-token handshake with per-event
  revalidation, `user`/`conversation` rooms, per-event participant checks, archived history access,
  presence, typing, unread-count events and user-scoped notification delivery.
- Routes: `/api/v1/notifications` (list, unread count, mark one/all read) and `/api/v1/chat`
  (conversation create/get/list, message history/send/read).
- Notification triggers: chat message, trainer assignment created/ended, and training session
  requested/confirmed/cancelled/rescheduled; existing mail adapter sends are non-fatal and deduped.
- UI: member/trainer `/messages` and `/notifications`, admin `/notifications` (no admin chat access).

**Remaining work items**
- Scheduled membership expiry/reminder job and payment/enquiry/workout notification triggers.
- Dedicated real socket-client test for handshake rejection and foreign-room access.
- Horizontal scale path (Redis adapter and shared limiter store).

**Exit criteria**
- Only a current assignment can create a conversation; ending it archives history and blocks further
  REST/socket chat writes while preserving audit history.
- A message is persisted before `message:new`; replays of the same `clientMessageId` do not duplicate it.
- Unauthenticated sockets are rejected and every socket event revalidates the authenticated
  participant; admins cannot use chat endpoints.
- Notifications are user-owned, deduplicated, visible in the SPA and delivered only to the owner's
  room.
- Chat REST/socket sends, typing, room membership and read-receipt events are rate-limited by configuration.

---

### Phase 8 — Enquiries & lead pipeline

**Goal:** public enquiries are captured, tracked, and convertible into members.

**Work items**
- Model: `Enquiry`.
- Public `POST /enquiries` with honeypot, minimum dwell-time check and rate limiting.
- Admin pipeline endpoints: list, assign, status transitions, notes, convert.
- Conversion creates a `User` + `Member` (and optionally a subscription) in a transaction.

**Exit criteria**
- A public enquiry is stored and appears in the admin pipeline.
- The honeypot field causes a silent drop (no record created).
- Rate limiting returns 429 after the threshold.
- Conversion creates exactly one member and links back to the enquiry.
- Only admins can see the full pipeline; trainers see only their branch's enquiries.

---

### Phase 9 — Analytics, reports, settings

**Goal:** the business can be analysed and exported.

**Work items**
- Model: `GymSettings`.
- Analytics aggregation service + admin-only `/api/v1/analytics/*` routes.
- Bounded, injection-safe CSV exports at `/api/v1/analytics/reports/*.csv`.
- Admin Reports & Analytics page with KPIs, charts, filters and downloads.
- Audit log viewer route.
- Settings CRUD with an audit entry on change.

**Exit criteria**
- Each analytics endpoint returns figures that match a seeded fixture exactly and rejects non-admin
  callers.
- Each CSV export has the correct headers and row count; cells beginning with formula prefixes,
  tab or carriage return are neutralised.
- Every CSV download writes a `report.exported` audit event without PII or invalid `entityId` data.
- An admin settings change writes an `AuditLog` entry.

---

### Phase 10 — Public website & member dashboard UI

**Goal:** the customer-facing experience is complete and responsive.

**Work items**
- Vite + React + Tailwind scaffold, routing, layouts, shared UI primitives.
- Public pages (PUB-01 … PUB-16).
- Auth screens: register, verify OTP, login, forgot/reset password. **Delivered ahead in Phase 2.**
- Member dashboard: membership card, renewal + checkout, payment history + invoice, QR screen
  (auto-refresh), attendance calendar + stats, workout plan viewer + logger, notifications,
  chat panel, BMI calculator, profile.
- Loading / empty / error states for every screen.
- Accessibility and responsive passes.

**Exit criteria**
- The public site renders and works at 360 px, 768 px, and 1440 px widths.
- A member can register, verify, log in, view their membership, and pay (Razorpay test).
- The QR screen refreshes automatically and shows the countdown.
- Component tests cover the forms, guards, and the membership card.
- `npm run build` succeeds and the output has no leaked secrets.

---

### Phase 11 — Admin & trainer dashboard UI

**Goal:** the operational back office is complete.

**Work items**
- Vite + React + Tailwind scaffold, role-aware navigation and route guards. **Auth scaffold,
  login, guards and sign-out delivered ahead in Phase 2.**
- Overview dashboard with KPI cards and charts.
- Branches, plans, members, trainers, subscriptions, payments (+ refunds), attendance
  (roster, scan, manual), exercises, workouts, enquiries, notifications, audit, settings.
- Trainer availability, assignment and schedule screens are already delivered in Phase 5A.
- CSV download buttons wired to the report endpoints.
- Trainer branch scoping reflected in the UI (options filtered, not just hidden).

**Exit criteria**
- An admin can complete the full lifecycle: create a branch → create a plan → create a member →
  activate a subscription → mark attendance → export a CSV.
- A trainer sees only their branches' data in the UI and the API.
- Direct navigation to an unauthorised route shows a 403 page, not a blank screen.
- Component tests cover the guards, tables, and forms.
- `npm run build` succeeds.

---

### Phase 12 — Hardening, E2E & deployment

**Goal:** a verified, deployable v1.

**Work items**
- Playwright E2E for the 5 journeys in `07-testing.md` §4.3.
- Full security checklist from `06-security.md` §13 executed with evidence.
- Performance pass: code splitting, image optimisation, query indexes reviewed.
- Accessibility audit (axe) on the key screens.
- Deploy: Atlas cluster → Render → Vercel client → Vercel admin, in that order.
- Staging verification, then production release + tagging.
- Documentation finalisation: README, runbooks, env var reference, release notes.

**Exit criteria**
- The E2E suite passes in CI against a stubbed payment provider.
- The production deployment passes the pre-launch checklist in `08-deployment.md` §9.
- A test-mode payment, a QR check-in, and a chat message all work in production.
- The rollback procedure has been rehearsed once.
- `docs/` matches the shipped behaviour.

---

## 3. Critical path

```
Phase 0 → 1 → 2 → 3 → 4 → 5 (+ 5A) → 6/7/8 → 9 → 10 → 11 → 12
```

Phases 6, 7 and 8 can run in parallel after Phase 3 (they only need the User/Branch/Member domain).
Phase 5A was delivered with its UI slices ahead of the remaining Phase 10/11 screens.

**Minimum viable demo** (a member can join a gym and check in):
`Phase 0 → 1 → 2 → 3 → 4 → 5` → then a thin member UI slice.

## 4. Parallelisable work

| Track | Phases | Notes |
|-------|--------|-------|
| Server API track | 1 → 9 | Sequential |
| Client (public) track | Can start after Phase 3 | Public pages need only branches/plans/trainers/exercises |
| Client (member) track | After Phases 4, 5, 6, 7 | |
| Admin UI track | After Phase 9 | Needs the API surface to be stable |
| Documentation track | Continuous | Updated in the same PR as the code it describes |

## 5. Effort estimate (indicative)

| Phase | Rough size (developer-days) | Confidence |
|-------|:--------------------------:|:----------:|
| 0 | 2–3 | High |
| 1 | 3–4 | High |
| 2 | 5–7 | High |
| 3 | 4–6 | High |
| 4 | 5–8 | Medium (payment edge cases) |
| 5 | 4–6 | Medium |
| 6 | 4–6 | High |
| 7 | 5–7 | Medium (realtime) |
| 8 | 2–3 | High |
| 9 | 4–6 | Medium |
| 10 | 10–14 | Medium |
| 11 | 10–14 | Medium |
| 12 | 5–8 | Medium |

Total ≈ **63–92 developer-days** for a single developer with part-time availability — roughly
**3–4 months** at 20–25 hours per week. Estimates are directional and should be revised after
Phase 1.

## 6. Weekly cadence mapping

| Week (indicative) | Focus | Milestone |
|------|-------|-----------|
| 1 | Phase 0 | Repo + CI green |
| 2 | Phase 1 | Server boots, health OK |
| 3–4 | Phase 2 | Auth works end-to-end |
| 5–6 | Phase 3 | Core domain CRUD |
| 7–9 | Phase 4 | Payments work in test mode |
| 10 | Phase 5 | QR attendance works |
| 11–12 | Phase 6 | Content + workouts |
| 13–14 | Phase 7 | Chat + notifications |
| 15 | Phase 8 | Enquiries |
| 16–17 | Phase 9 | Analytics + reports |
| 18–21 | Phase 10 | Public + member UI |
| 22–25 | Phase 11 | Admin UI |
| 26–27 | Phase 12 | E2E, hardening, launch |

The Friday-push / Saturday-review cadence in `09-git-workflow.md` applies throughout.
