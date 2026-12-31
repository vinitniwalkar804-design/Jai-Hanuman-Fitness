# Server - REST API and realtime

Node.js + Express + TypeScript API for the Jai Hanuman Fitness platform.

## Status

Phase 2 authentication and the Phase 3 catalogue/member-profile, Phase 4 subscription/payment and
Phase 5 attendance/QR slices are implemented, along with trainer management/scheduling and
authenticated chat/notifications. The server has environment validation, a MongoDB/Mongoose
lifecycle, liveness/readiness endpoints, email/password authentication with verification and reset,
refresh-token sessions, role-based authorization, rate limiting, branch/plan/trainer/member admin
APIs with public active branch/plan reads, member subscription purchase/renewal/cancellation,
Razorpay test-mode order creation and verification, signed webhooks (rate-limited and body-capped),
a shared capture state machine with `reconciliation_required` handling, an admin reconciliation
workflow, admin subscription/payment reads, and single-use QR attendance with member self-service
history, trainer/admin scanning, manual marking, check-out and audited corrections. The
`/api/v1/training` module adds authenticated trainer directory reads, trainer availability and
bookable slots, member-to-trainer assignments and training sessions with status/reschedule
workflows. `/api/v1/chat` and `/api/v1/notifications` add assignment-scoped text messaging,
persistent user-owned notifications and Socket.IO delivery. The admin-only `/api/v1/analytics`
module adds KPI, member, subscription, revenue, attendance, trainer and branch reports plus bounded,
injection-safe CSV downloads. Refunds and invoices are not implemented yet.

## Commands

```bash
npm install
npm run dev        # tsx watch
npm run build      # compile to dist/
npm start          # run the compiled server
npm run lint       # ESLint
npm run typecheck  # tsc --noEmit
npm run test       # Vitest + Supertest (in-memory MongoDB)
```

The server listens on `PORT` (default `5000`).

## Endpoints in this phase

| Method | Path                                  | Auth            | Purpose                                                           |
| ------ | ------------------------------------- | --------------- | ----------------------------------------------------------------- |
| GET    | `/api/v1/health`                      | public          | Liveness: service name, version, uptime and timestamp             |
| GET    | `/api/v1/health/ready`                | public          | Readiness: 200 only when MongoDB answers a ping; 503 otherwise    |
| POST   | `/api/v1/auth/register`               | public          | Create an unverified member and email a verification code         |
| POST   | `/api/v1/auth/verify-email`           | public          | Consume a single-use email code                                   |
| POST   | `/api/v1/auth/resend-verification`    | public          | Resend a code, subject to cooldown and generic responses          |
| POST   | `/api/v1/auth/login`                  | public          | Email + password; returns an access token and refresh cookie      |
| POST   | `/api/v1/auth/refresh`                | refresh cookie  | Rotate the refresh token and issue a new access token             |
| POST   | `/api/v1/auth/logout`                 | refresh cookie  | Revoke the current refresh token                                  |
| POST   | `/api/v1/auth/logout-all`             | bearer          | Revoke every refresh token for the user                           |
| POST   | `/api/v1/auth/forgot-password`        | public          | Always accepted; emails a reset link when the account exists      |
| POST   | `/api/v1/auth/reset-password`         | public          | Consume a single-use reset token and set a new password           |
| GET    | `/api/v1/auth/me`                     | bearer          | Current safe user profile                                         |
| PATCH  | `/api/v1/auth/me`                     | bearer          | Update own name/phone; role changes are rejected                  |
| GET    | `/api/v1/auth/admin/status`           | bearer + admin  | Minimal admin-only diagnostic used by authorization tests         |
| GET    | `/api/v1/branches`                    | public          | Active branches, paginated/searchable                             |
| GET    | `/api/v1/branches/:slug`              | public          | Active branch detail                                              |
| GET    | `/api/v1/branches/admin/all`          | bearer + admin  | Branch list including inactive records                            |
| POST   | `/api/v1/branches`                    | bearer + admin  | Create a branch                                                   |
| PATCH  | `/api/v1/branches/:id`                | bearer + admin  | Update a branch                                                   |
| PATCH  | `/api/v1/branches/:id/status`         | bearer + admin  | Activate/deactivate a branch                                      |
| GET    | `/api/v1/plans`                       | public          | Active plans, optional branch availability filter                 |
| GET    | `/api/v1/plans/:slug`                 | public          | Active plan detail                                                |
| GET    | `/api/v1/plans/admin/all`             | bearer + admin  | Plan list including inactive records                              |
| POST   | `/api/v1/plans`                       | bearer + admin  | Create a plan (integer paise)                                     |
| PATCH  | `/api/v1/plans/:id`                   | bearer + admin  | Update a plan                                                     |
| PATCH  | `/api/v1/plans/:id/status`            | bearer + admin  | Activate/deactivate a plan                                        |
| GET    | `/api/v1/trainers/admin/all`          | bearer + admin  | Trainer profiles, searchable by branch/status                     |
| POST   | `/api/v1/trainers`                    | bearer + admin  | Attach a trainer profile to an existing eligible user             |
| PATCH  | `/api/v1/trainers/:id`                | bearer + admin  | Update a trainer profile and branch assignments                   |
| PATCH  | `/api/v1/trainers/:id/status`         | bearer + admin  | Activate/deactivate a trainer profile                             |
| GET    | `/api/v1/members`                     | bearer + admin  | Member profiles; search, status and branch filters                |
| GET    | `/api/v1/members/:id`                 | bearer + admin  | Member profile with linked user and branch summaries              |
| POST   | `/api/v1/members`                     | bearer + admin  | Attach a profile to an existing eligible verified user            |
| PATCH  | `/api/v1/members/:id`                 | bearer + admin  | Update member profile fields                                      |
| PATCH  | `/api/v1/members/:id/status`          | bearer + admin  | Change the member-record status                                   |
| GET    | `/api/v1/subscriptions/me`            | bearer          | Own subscription history                                          |
| GET    | `/api/v1/subscriptions/me/current`    | bearer          | Current active subscription or `null`                             |
| POST   | `/api/v1/subscriptions`               | bearer          | Start a pending-payment subscription                              |
| POST   | `/api/v1/subscriptions/:id/renew`     | bearer          | Renew an expired subscription as a new pending record             |
| POST   | `/api/v1/subscriptions/:id/cancel`    | bearer          | Cancel own subscription (admins may cancel any)                   |
| GET    | `/api/v1/subscriptions`               | bearer + admin  | Paginated subscriptions; status/member/branch filters             |
| GET    | `/api/v1/subscriptions/expiring`      | bearer + admin  | Active subscriptions expiring within `days` (default 7)           |
| GET    | `/api/v1/subscriptions/:id`           | bearer + admin  | Subscription detail                                               |
| PATCH  | `/api/v1/subscriptions/:id`           | bearer + admin  | Pause/resume, notes and `autoRenew` only                          |
| POST   | `/api/v1/subscriptions/:id/activate`  | bearer + admin  | Activate a pending subscription (offline/manual payment)          |
| GET    | `/api/v1/payments/config`             | bearer          | Checkout enabled flag and public Razorpay key id                  |
| POST   | `/api/v1/payments/orders`             | bearer          | Create a Razorpay order; requires `Idempotency-Key`               |
| POST   | `/api/v1/payments/verify`             | bearer          | Verify checkout signature and activate the subscription           |
| GET    | `/api/v1/payments/me`                 | bearer          | Own payment history                                               |
| GET    | `/api/v1/payments/reconciliation`     | bearer + admin  | Bounded reconciliation report (flagged/drifted payments)          |
| POST   | `/api/v1/payments/reconciliation/run` | bearer + admin  | Idempotent safe-repair pass; never refunds or captures            |
| GET    | `/api/v1/payments/:id`                | bearer          | Own payment detail                                                |
| GET    | `/api/v1/payments`                    | bearer + admin  | Paginated payments; status/member filters                         |
| GET    | `/api/v1/attendance/qr`               | bearer + member | Issue a single-use attendance QR token                            |
| POST   | `/api/v1/attendance/qr/regenerate`    | bearer + member | Rotate the member's QR token                                      |
| POST   | `/api/v1/attendance/qr/revoke`        | bearer + member | Revoke all unused QR tokens for the member                        |
| GET    | `/api/v1/attendance/me/current`       | bearer + member | Today's current/open attendance                                   |
| GET    | `/api/v1/attendance/me/stats`         | bearer + member | Visit totals, current streak and last visit                       |
| GET    | `/api/v1/attendance/me`               | bearer + member | Own attendance history with date/status filters                   |
| POST   | `/api/v1/attendance/check-in`         | bearer + member | Self check-in with the member's own QR token                      |
| POST   | `/api/v1/attendance/check-out`        | bearer + member | Close the member's open attendance                                |
| POST   | `/api/v1/attendance/scan`             | bearer + staff  | Redeem a scanned QR token                                         |
| POST   | `/api/v1/attendance/manual`           | bearer + staff  | Manual member check-in                                            |
| GET    | `/api/v1/attendance/branch/today`     | bearer + staff  | Today's branch roster and summary                                 |
| GET    | `/api/v1/attendance/stats`            | bearer + staff  | Attendance totals and trends                                      |
| GET    | `/api/v1/attendance`                  | bearer + staff  | Paginated attendance register                                     |
| GET    | `/api/v1/attendance/:id`              | bearer + staff  | Attendance detail                                                 |
| PATCH  | `/api/v1/attendance/:id/checkout`     | bearer + staff  | Set check-out time                                                |
| PATCH  | `/api/v1/attendance/:id`              | bearer + admin  | Audited attendance correction                                     |
| POST   | `/api/v1/webhooks/razorpay`           | signature       | Raw-body HMAC-verified events; per-IP rate limit + body cap       |
| GET    | `/api/v1/analytics/*`                 | bearer + admin  | KPI/member/subscription/revenue/attendance/trainer/branch reports |
| GET    | `/api/v1/analytics/reports/*.csv`     | bearer + admin  | Bounded, audited CSV exports with formula-injection escaping      |

`staff` means an authenticated `admin` or `trainer`; trainers are limited to their assigned
branches. Attendance QR tokens are short-lived and single-use, only their SHA-256 digest is stored,
and issuing a new token revokes the previous unused one. The attendance list route is registered
before `/:id` so it is not shadowed by the id parameter.

### Trainer management and scheduling (`/api/v1/training`)

Every route below requires a bearer access token. Authenticated roles can read the trainer
directory; availability writes and the schedule are `admin`/`trainer`, with trainers limited to
their own profile. See `docs/04-api.md` §3.V for request/response details.

| Method | Path                                             | Auth             | Purpose                                                |
| ------ | ------------------------------------------------ | ---------------- | ------------------------------------------------------ |
| GET    | `/api/v1/training/trainers`                      | bearer           | Paginated trainer directory for authenticated roles    |
| GET    | `/api/v1/training/trainers/:trainerId`           | bearer           | Trainer detail                                         |
| GET    | `/api/v1/training/availability/:trainerId/slots` | bearer           | Bookable slots for a date/duration                     |
| GET    | `/api/v1/training/availability/:trainerId`       | bearer + staff   | Trainer availability; trainers see only their own      |
| PUT    | `/api/v1/training/availability/:trainerId`       | bearer + staff   | Upsert weekly slots, exceptions, slot/buffer durations |
| GET    | `/api/v1/training/schedule`                      | bearer + staff   | Schedule; trainers see only their own sessions         |
| GET    | `/api/v1/training/assignments/me`                | bearer           | Caller's active assignment                             |
| GET    | `/api/v1/training/assignments/trainer`           | bearer + trainer | Members assigned to the calling trainer                |
| GET    | `/api/v1/training/assignments/history/:memberId` | bearer           | Assignment history for a member                        |
| GET    | `/api/v1/training/assignments`                   | bearer + admin   | Paginated assignments                                  |
| POST   | `/api/v1/training/assignments`                   | bearer + admin   | Create an active assignment                            |
| PATCH  | `/api/v1/training/assignments/:id/end`           | bearer + staff   | End an assignment with a reason                        |
| GET    | `/api/v1/training/sessions`                      | bearer           | Paginated sessions for the caller's scope              |
| POST   | `/api/v1/training/sessions`                      | bearer           | Request (member) or create confirmed (staff) session   |
| GET    | `/api/v1/training/sessions/:id`                  | bearer           | Session detail                                         |
| PATCH  | `/api/v1/training/sessions/:id/status`           | bearer           | Role-restricted status transition                      |
| POST   | `/api/v1/training/sessions/:id/reschedule`       | bearer           | Move a session to a free slot                          |

Lists return `{success:true,data:{items,pagination}}`; trainer/history assignments return
`{assignments}`, slots `{slots}` and the schedule `{items,total}`; single resources return
`{trainer|availability|assignment|session}`. `staff` in this table means `admin` or `trainer`.
Booking requires an active member and subscription at the selected branch, an active assignment, a
slot at least 60 minutes away and no more than 60 days ahead; active sessions reserve overlapping
`busyMinutes` and closed ones release them. Every mutation writes a `training.*` or
`trainer.availability_updated` audit event. The integration suite
`tests/integration/training.integration.test.ts` covers the lifecycle, assignment enforcement,
member availability-forbidden check, overlapping-slot rejection, cancellation and reschedule
history/audit.

### Chat and notifications (`/api/v1/chat`, `/api/v1/notifications`)

Chat is text-only and limited to a member/trainer pair with a current `TrainerAssignment`; ending an
assignment archives its conversation and blocks further writes while preserving history. All routes
require a bearer access token. `clientMessageId` makes sends idempotent per sender/conversation.

| Method | Path                                      | Auth             | Purpose                                                       |
| ------ | ----------------------------------------- | ---------------- | ------------------------------------------------------------- |
| GET    | `/api/v1/chat/conversations`              | member / trainer | Own conversations with preview, unread count and pagination   |
| POST   | `/api/v1/chat/conversations`              | member / trainer | Create-or-retrieve one conversation for the active assignment |
| GET    | `/api/v1/chat/conversations/:id`          | participant      | Conversation detail                                           |
| GET    | `/api/v1/chat/conversations/:id/messages` | participant      | Paginated persisted message history                           |
| POST   | `/api/v1/chat/conversations/:id/messages` | participant      | Rate-limited, idempotent message send                         |
| POST   | `/api/v1/chat/conversations/:id/read`     | participant      | Mark conversation or one message read                         |
| GET    | `/api/v1/notifications/unread-count`      | authenticated    | Own unread badge count as `{ count }`                         |
| GET    | `/api/v1/notifications`                   | authenticated    | Own notifications with `unreadOnly` and pagination            |
| PATCH  | `/api/v1/notifications/:id/read`          | owner            | Mark one notification read                                    |
| PATCH  | `/api/v1/notifications/read-all`          | authenticated    | Mark all own notifications read                               |

Socket.IO is mounted on the same HTTP server at `SOCKET_PATH` (default `/socket.io`) and accepts the
same in-memory access token via `handshake.auth.token` or Bearer `authorization`. Clients join
`user:{userId}` and authorized `conversation:{id}` rooms; events are `conversation:join`,
`conversation:leave`, `message:send`, `message:read`, `typing:start`, `typing:stop`,
`conversation:joined`, `conversation:updated`, `message:new`, `message:read`, `notification:new`,
`presence:update`, `typing:update` and `socket:error`. Every chat event rechecks participation;
admins cannot access chat. Notifications are persisted before emit, deduplicated and delivered only
to the owner's room. Mail failures are logged without message content and do not block workflows.
See `docs/04-api.md` §N/§O and `docs/06-security.md` §9.

Catalogue admin reads by id are available at `/branches/admin/:id`, `/plans/admin/:id` and
`/trainers/admin/:id`. Member creation requires an existing active, email-verified user with role
`member`; it does not create an account or bypass verification. `memberCode` is generated when
omitted, and member status changes do not modify the linked user account. There are no delete
endpoints. Auth routes are rate-limited. The access token is a short-lived HS256 JWT; the refresh
token is an opaque, hashed-at-rest value delivered only in an HttpOnly cookie. Reuse of a rotated
token revokes its whole family. Liveness and readiness are separate: a database outage must not
cause the process to be restarted, but it does remove the instance from readiness.

## Database

`MONGODB_URI` is read only by the server. It is required in production and optional in
development/test. When it is set, startup connects before listening and fails clearly if the
connection cannot be established. When it is empty in development, the server still starts and
readiness reports `not_configured`.

Connection details are never returned by the API. Connection error messages are redacted before
being logged, and graceful shutdown closes the HTTP server and the Mongoose connection.

### Local development

1. Start a local MongoDB instance, or create a development Atlas cluster.
2. Copy `server/.env.example` to `server/.env`.
3. Set a local or development value for `MONGODB_URI`. Never commit `.env`.
4. Optionally set `MONGODB_DB_NAME` if the URI does not include the database name.
5. Run `npm run dev`.

The server never drops databases or collections.

### Test isolation

`npm run test` starts an isolated `mongodb-memory-server` instance for integration tests. Tests
never read `MONGODB_URI` from the environment and never connect to Atlas or a production
database. Unit tests do not require MongoDB binaries; integration tests require the
`mongodb-memory-server` binary to be available (downloaded on first use or restored from cache).

## Initial models

Models live in `src/models/` and are exported from `src/models/index.ts`.

| Model                 | Collection              | Key design points                                                                                       |
| --------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------- |
| `User`                | `users`                 | Normalized unique email, optional unique phone, role, verification/lockout state, hidden password hash  |
| `RefreshToken`        | `refreshtokens`         | SHA-256 hash, rotation family, revocation reason, TTL                                                   |
| `OtpRecord`           | `otprecords`            | HMAC code hash, purpose, attempts, expiry, consumed timestamp, TTL                                      |
| `PasswordResetToken`  | `passwordresettokens`   | SHA-256 hash, single-use, expiry, TTL                                                                   |
| `Branch`              | `branches`              | Unique slug, address/contact, weekly hours, active flag                                                 |
| `MembershipPlan`      | `membershipplans`       | Unique slug, INR price in paise, duration, branch availability, features, active flag                   |
| `TrainerProfile`      | `trainerprofiles`       | One per user, branch assignments, specializations, experience, active flag                              |
| `TrainerAvailability` | `traineravailabilities` | One per trainer, IST timezone, slot/buffer minutes, weekly slots and dated exceptions                   |
| `TrainerAssignment`   | `trainerassignments`    | Member/trainer/branch assignment; partial unique index on one active assignment per member              |
| `TrainingSession`     | `trainingsessions`      | IST slot booking, lifecycle status, source, cancellation/reschedule history and unique busy-minute keys |
| `Conversation`        | `conversations`         | One active conversation per assignment, participant/status indexes and archived history                 |
| `Message`             | `messages`              | Text body, sender, read receipts and per-sender/client idempotency                                      |
| `Notification`        | `notifications`         | User-owned inbox, dedupe key, read timestamp, category/type indexes and email dispatch state            |
| `Member`              | `members`               | One per user, unique member code, home branch, fitness/emergency profile, no payment state              |
| `Subscription`        | `subscriptions`         | Member/plan/branch snapshot, lifecycle status, server-computed amount and dates                         |
| `Payment`             | `payments`              | Unique order/payment ids, idempotency key, amount/currency snapshot, captured/failed status             |
| `PaymentWebhookEvent` | `paymentwebhookevents`  | Unique provider event id for webhook replay protection                                                  |
| `Attendance`          | `attendances`           | IST business-day visit ledger; one open `present` row per member/day via a unique partial index         |
| `QrToken`             | `qrtokens`              | SHA-256-hashed, short-lived single-use attendance credential with TTL, revocation and usage timestamps  |
| `GymSettings`         | `gymsettings`           | Single-organization singleton enforced by a unique immutable `singletonKey`                             |

All models use `timestamps: true`, schema validation and `versionKey: false`. Indexes cover
uniqueness requirements plus the filters used by current endpoints; new query indexes should be
added together with the endpoint that needs them.

## Environment

Copy `.env.example` to `.env` for local development. Unknown or missing JWT secrets are replaced
with ephemeral process-local values in development/test, so no hardcoded fallback ships; production
requires explicit strong secrets. Mail defaults to the in-memory mock in development/test and must
use Brevo in production. Razorpay test keys are optional: when absent, checkout is disabled and
order creation returns 503. Never commit `.env`. See `docs/10-environment.md`.
