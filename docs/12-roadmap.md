# 12 — Implementation Roadmap

> **Phase status: Phase 0 (repository & tooling foundation) is complete; Phase 1 is next.**
> No business feature has been started. Exit criteria are written so that completion is objective
> and verifiable.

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

### Phase 1 — Server foundation

**Goal:** a running Express service with config, database, middleware, and no features.

**Work items**
- `src/config/env.ts` — Zod-validated environment with production guard rails.
- `src/config/database.ts` — Mongoose connection with retry/backoff.
- `src/utils/logger.ts` — pino with secret redaction.
- `src/middleware/requestId.ts`, `errorHandler.ts`, `notFound.ts`, `validate.ts`,
  `rateLimit.ts`, `authenticate.ts`, `authorize.ts`, `branchScope.ts`.
- `src/app.ts` + `src/index.ts` with graceful shutdown and `/api/v1/health`, `/health/ready`.
- `src/models/auditlog.model.ts` (first model) + the audit service.
- `tests/setup/` — in-memory Mongo harness, supertest app factory, factory helpers.

**Exit criteria**
- The server boots with a valid `.env` and refuses to boot without required secrets.
- `/health` and `/health/ready` return 200 with a reachable database.
- An invalid request body returns `VALIDATION_ERROR` with field details.
- A route behind `authenticate` returns 401 without a token and 403 with the wrong role.
- Global rate limiting returns 429 past the threshold.
- Unit + integration tests pass; CI green.

---

### Phase 2 — Authentication & user domain

**Goal:** members and staff can register, verify, log in, refresh, and recover.

**Work items**
- Models: `User`, `OtpRecord`, `RefreshToken`.
- Services: `auth.service`, `otp.service`, `token.service`, `password.service`, `email.service`.
- Integration: Brevo mailer (`MAIL_MODE=smtp|api|mock`).
- Routes: the full `/auth` group from `04-api.md` §B.
- Rate limiters: login, OTP, register, forgot/reset password.
- `GET /auth/me` returns role + permission summary.

**Exit criteria**
- Register → OTP email (mock mode in CI) → verify → login → refresh → logout works end-to-end.
- The account locks after 5 failed logins; the error message does not reveal whether the email exists.
- A refresh token cannot be used twice (reuse detection revokes the family).
- `/forgot-password` returns an identical response for existing and non-existing emails.
- An OTP works once, expires after 10 minutes, and is locked after 5 wrong attempts.
- The authorization matrix test passes for the `/auth` and `/users` groups.

---

### Phase 3 — Gym core domain

**Goal:** branches, plans, trainers and members are manageable by admins.

**Work items**
- Models: `Branch`, `MembershipPlan`, `TrainerProfile`, `Member`.
- Services + routes for the branch, plan, trainer and member groups.
- Admin user management (`/users`) — create staff, change role, deactivate.
- Branch-scope derivation: admins may be global or scoped; trainers are always scoped.
- Seed script with fake data for local development.

**Exit criteria**
- An admin can create a branch, a plan, a trainer and a member via the API.
- A trainer can list members only from their assigned branches (verified by integration test).
- A member can read and update only their own profile; other members' records return 403/404.
- `role` cannot be changed by a member or by a non-admin.
- Soft-delete guards work (a plan with active subscriptions cannot be deleted).

---

### Phase 4 — Subscriptions & payments (Razorpay test mode)

**Goal:** a member can pay for a plan and become active; an admin can manage subscriptions.

**Work items**
- Models: `Subscription`, `Payment`.
- Services: `subscription.service`, `payment.service`, `razorpay.service`.
- Routes: `/subscriptions`, `/payments`, `/webhooks/razorpay`.
- `Idempotency-Key` support on order creation.
- Webhook handler using the **raw** body for signature verification.
- Expiry job: mark subscriptions expired, queue renewal reminders.
- Admin manual activation (audit-logged).

**Exit criteria**
- A member creates an order; a mocked capture activates the subscription exactly once.
- A tampered signature leaves the subscription `pending_payment` (integration test).
- The server-side amount check rejects a payment whose amount differs from the plan price.
- Replaying the same `Idempotency-Key` returns the original order, not a new one.
- A duplicate webhook event does not create a second payment.
- The expiry job marks a subscription expired exactly on its end date.

---

### Phase 5 — Attendance & QR

**Goal:** QR check-in works end-to-end and cannot be duplicated or forged.

**Work items**
- Models: `Attendance`, `QrToken`.
- Services: `qr.service`, `attendance.service`.
- Routes: `/attendance` (member, trainer, admin groups).
- Unique partial index + MongoDB transaction for the check-in insert.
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

**Goal:** members can talk to their trainer in real time and receive notifications.

**Work items**
- Models: `Notification`, `ChatRoom`, `ChatMessage`.
- Socket.IO server: handshake auth, room authorization, event catalogue.
- Routes: `/notifications`, `/chat`.
- Notification triggers: payment captured, membership expiring/expired, enquiry received,
  workout assigned.
- Admin broadcast endpoint (targeted by role / branch / member list).

**Exit criteria**
- Two authenticated clients in the same room exchange messages in real time.
- An unauthenticated socket connection is rejected.
- A user cannot join or post into a room they are not a participant of.
- Messages persist and survive a page reload; the HTTP fallback path also works.
- Sending 21 messages in 10 seconds is rate-limited.
- A payment-captured event creates a notification visible to the member.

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
- Analytics aggregation service + `/analytics` routes.
- CSV export service + `/reports/*.csv` routes (streaming, injection-safe).
- Audit log viewer route.
- Settings CRUD with an audit entry on change.

**Exit criteria**
- Each analytics endpoint returns figures that match a seeded fixture exactly.
- Trainer-scoped analytics never include another branch's numbers.
- Each CSV export has the correct headers and row count, and a cell beginning with `=` is
  neutralised.
- An admin settings change writes an `AuditLog` entry.

---

### Phase 10 — Public website & member dashboard UI

**Goal:** the customer-facing experience is complete and responsive.

**Work items**
- Vite + React + Tailwind scaffold, routing, layouts, shared UI primitives.
- Public pages (PUB-01 … PUB-16).
- Auth screens: register, verify OTP, login, forgot/reset password.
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
- Vite + React + Tailwind scaffold, role-aware navigation and route guards.
- Overview dashboard with KPI cards and charts.
- Branches, plans, members, trainers, subscriptions, payments (+ refunds), attendance
  (roster, scan, manual), exercises, workouts, enquiries, notifications, audit, settings.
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
Phase 0 → 1 → 2 → 3 → 4 → 5 → 6/7/8 → 9 → 10 → 11 → 12
```

Phases 6, 7 and 8 can run in parallel after Phase 3 (they only need the User/Branch/Member domain).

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
