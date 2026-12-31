# 04 — API Specification Plan

Base URL (prod): `https://<server-domain>/api/v1`
Base URL (local): `http://localhost:5000/api/v1`

## 1. Conventions

### 1.1 Response envelope

```jsonc
// Success (single resource)
{ "success": true, "data": { "id": "...", "...": "..." } }

// Success (collection)
{ "success": true, "data": { "items": [ /* ... */ ], "pagination": { "page": 1, "limit": 20, "total": 137, "totalPages": 7 } } }

// Error
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed", "details": [ { "field": "email", "message": "Invalid email" } ] } }
```

Implemented list endpoints return `data.items` plus `data.pagination`; single-resource endpoints
wrap the resource name (for example `data.branch` or `data.plan`). Training list endpoints follow
the same shape; trainer/history assignments return `{assignments}`, the slot endpoint `{slots}` and
the schedule `{items, total}` (no `pagination`). Single training resources return
`{trainer|availability|assignment|session}`.

### 1.2 Authentication

| Mechanism | Where | Notes |
|-----------|-------|-------|
| `Authorization: Bearer <accessToken>` | Header | Access token, 15 min TTL, JWT HS256 |
| `refreshToken` cookie | `HttpOnly`, configurable `SameSite` (default `Lax`), `Secure` in production, path `/api/v1/auth` | Opaque, rotating, SHA-256 hashed at rest; reuse revokes the family |
| Socket handshake | `handshake.auth.token` or `Authorization: Bearer <accessToken>` | Same in-memory access token as REST; verified against the DB on connect |

Clients store the access token **in memory**, not `localStorage`. The HttpOnly refresh cookie is
never readable by JavaScript and is re-hydrated with one silent refresh on app boot. A protected
call that receives 401 triggers at most one shared refresh, then one retry; the refresh call itself
is never retried. The client and admin API layers enforce this in `src/lib/auth.ts`.

### 1.3 Authorization vocabulary

| Guard | Meaning |
|-------|---------|
| `public` | No authentication |
| `member` | `role = member`, own records only |
| `trainer` | `role = trainer`, **restricted to assigned branches** |
| `admin` | `role = admin`, branch-scoped per assignment or global |
| `owner` | The authenticated user owns the resource (checked in the service layer) |

### 1.4 Common query parameters

`page`, `limit` (max 100), `sort`, `order` (`asc`/`desc`), `search`, `from`, `to`, `branchId`
(admin/trainer only), `status`.

### 1.5 Idempotency

Payment-creating endpoints accept an `Idempotency-Key` header; the value is stored on `Payment.idempotencyKey`
with a unique index. Replaying the same key returns the original order instead of creating a new one. Chat message
creation is idempotent through `clientMessageId`, scoped to the conversation and authenticated
sender.

## 2. Module map

| # | Module | Prefix | Auth (default) |
|---|--------|--------|----------------|
| A | Health | `/health` | public |
| B | Authentication | `/auth` | public + authenticated variants |
| C | Users & Roles | `/users` | admin |
| D | Branches | `/branches` | public read / admin write |
| E | Membership Plans | `/plans` | public read / admin write |
| F | Trainers | `/trainers` | public read / admin write / member read assigned |
| G | Members | `/members` | admin (member-own and trainer-branch access planned) |
| H | Subscriptions | `/subscriptions` | member (own) / admin |
| I | Payments | `/payments` | member (own) / admin |
| J | Attendance & QR | `/attendance` | member / trainer / admin |
| K | Exercises | `/exercises` | public read / admin write |
| L | Workout Plans & Logs | `/workouts` | member / trainer / admin |
| M | Enquiries | `/enquiries` | public create / admin manage |
| N | Notifications | `/notifications` | authenticated |
| O | Chat | `/chat` | authenticated |
| P | Analytics & Reports | `/analytics` | admin only |
| R | Uploads / Media | `/uploads` | authenticated (role-aware) |
| S | Settings | `/settings` | public subset / admin write |
| T | Webhooks | `/webhooks` | provider signature |
| U | Audit | `/audit` | admin |
| V | Trainer Management & Scheduling | `/training` | bearer; authenticated read, admin/trainer write |

---

## 3. Endpoint catalogue

### A. Health

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/health` | public | Liveness: `{ status, uptime, version }` |
| GET | `/health/ready` | public | Readiness: DB ping + migration/sanity check (used by Render) |

### B. Authentication — `/auth`

**Status: implemented.**

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| POST | `/auth/register` | public (rate-limited) | Create an unverified member and send a verification code. Body: `fullName, email, password, phone?`; unknown keys (including `role`) are rejected |
| POST | `/auth/verify-email` | public (rate-limited) | Consume a single-use email code. Body: `email, code` |
| POST | `/auth/resend-verification` | public (rate-limited) | Resend a code after the cooldown; generic 202 response |
| POST | `/auth/login` | public (rate-limited) | Email + password → access token + refresh cookie; requires verified, active account |
| POST | `/auth/refresh` | refresh cookie | Rotate the refresh token, issue a new access token, return the safe user |
| POST | `/auth/logout` | refresh cookie | Revoke the current refresh token and clear the cookie |
| POST | `/auth/logout-all` | bearer | Revoke every refresh token for the user and clear the cookie |
| POST | `/auth/forgot-password` | public (rate-limited) | Email a reset link (always 202; no user enumeration) |
| POST | `/auth/reset-password` | public (rate-limited) | Consume a single-use reset token and set a new password. Body: `token, password` |
| GET | `/auth/me` | bearer | Current safe user profile |
| PATCH | `/auth/me` | bearer | Update own `fullName`/`phone`; role changes are rejected with 400 |
| GET | `/auth/admin/status` | bearer + admin | Minimal admin-only diagnostic used to verify server-side role enforcement |

Still planned for this module: `POST /auth/change-password`, session listing/revocation, optional
login OTP and phone verification. Email and password reset are implemented; phone verification is
not.

### C. Users & Roles — `/users` (admin)

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/users` | admin | Paginated list; filters `role, isActive, branchId, search` |
| GET | `/users/:id` | admin | Detail |
| POST | `/users` | admin | Create staff (admin/trainer) account — sends invite OTP |
| PATCH | `/users/:id` | admin | Update profile/role/status |
| POST | `/users/:id/deactivate` | admin | Soft-deactivate |
| POST | `/users/:id/activate` | admin | Reactivate |
| POST | `/users/:id/reset-password` | admin | Admin-forced reset (admin issues a one-time reset link) |

> Self-service role escalation is impossible: `role` is writable **only** by `admin` and only
> when the target's role is `member`. Admins cannot demote the last remaining admin.

### D. Branches — `/branches`

**Status: implemented catalogue slice.**

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/branches` | public | Active branches; `page`, `limit`, `search`; returns `{ items, pagination }` |
| GET | `/branches/:slug` | public | Active branch detail by slug |
| GET | `/branches/admin/all` | admin | Full list incl. inactive; adds `isActive` filter |
| GET | `/branches/admin/:id` | admin | Branch detail by id |
| POST | `/branches` | admin | Create; optional `slug`, otherwise derived from `name` |
| PATCH | `/branches/:id` | admin | Update catalogue fields; empty body rejected |
| PATCH | `/branches/:id/status` | admin | Set `{ isActive: boolean }` |

There is no delete endpoint. Duplicate slugs return `409 SLUG_IN_USE`; an underivable name without
an explicit slug returns `400 SLUG_REQUIRED`. Unknown ids/slugs return `404 BRANCH_NOT_FOUND`.

### E. Membership Plans — `/plans`

**Status: implemented catalogue slice.**

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/plans` | public | Active plans; `page`, `limit`, `search`, optional `branchId` |
| GET | `/plans/:slug` | public | Active plan detail by slug |
| GET | `/plans/admin/all` | admin | Full list incl. inactive; adds `isActive` filter |
| GET | `/plans/admin/:id` | admin | Plan detail by id |
| POST | `/plans` | admin | Create with `pricePaise` and optional `branchIds` |
| PATCH | `/plans/:id` | admin | Update catalogue fields; empty body rejected |
| PATCH | `/plans/:id/status` | admin | Set `{ isActive: boolean }` |

Plans are global. An empty/omitted `branchIds` means available at every branch; a `branchId` list
query returns global plans plus plans assigned to that branch. Assigned branches must exist and be
active (`BRANCH_NOT_FOUND` / `BRANCH_INACTIVE`). Prices are integer paise and `INR` is fixed by the
server. There is no delete endpoint; deactivate with the status route.

### F. Trainers — `/trainers`

**Status: implemented admin catalogue slice.** Public trainer profiles and trainer self-service are
still planned.

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/trainers/admin/all` | admin | Full list; `search`, `isActive`, `branchId` |
| GET | `/trainers/admin/:id` | admin | Trainer profile detail |
| POST | `/trainers` | admin | Create a profile for an existing `userId` |
| PATCH | `/trainers/:id` | admin | Update profile/branch assignments; empty body rejected |
| PATCH | `/trainers/:id/status` | admin | Set `{ isActive: boolean }` |

Creating a trainer links an existing active, email-verified, non-admin user and promotes a member
account to `trainer`. It does not create an account, invite the trainer or change passwords. Duplicate
profiles return `409 TRAINER_EXISTS`; an existing member profile returns
`409 TRAINER_MEMBER_PROFILE_EXISTS`; ineligible users return `USER_NOT_FOUND`,
`TRAINER_USER_INACTIVE`, `TRAINER_USER_UNVERIFIED` or `TRAINER_USER_INELIGIBLE`. Reactivating a
trainer re-checks the linked user. There is no delete endpoint.

### G. Members — `/members`

**Status: implemented admin member-profile slice.** Member self-service and trainer branch-scoped
reads remain planned.

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/members` | admin | Paginated list; filters `search`, `status`, `branchId` |
| GET | `/members/:id` | admin | Member profile with linked user and branch summaries |
| POST | `/members` | admin | Attach a member profile to an existing eligible `userId` |
| PATCH | `/members/:id` | admin | Update profile fields; empty body rejected |
| PATCH | `/members/:id/status` | admin | Set `{ status }` to `pending_verification`, `active`, `inactive`, `suspended` or `cancelled` |

Creating a member does **not** create an account, send an invitation or bypass email verification.
The selected user must already exist with role `member`, be active, have a verified email and have
no existing member or trainer profile. Ineligible users return `USER_NOT_FOUND`,
`MEMBER_USER_INELIGIBLE`, `MEMBER_USER_INACTIVE`, `MEMBER_USER_UNVERIFIED`, `MEMBER_EXISTS` or
`MEMBER_CODE_IN_USE`.

`memberCode` is optional; when omitted the server generates an uppercase `JHF` + 6-digit code and
retries collisions. An explicit duplicate returns `409 MEMBER_CODE_IN_USE`. Admin-created profiles
default to `status: active`. Changing member status affects only the member record; it does not
change `User.isActive`. Activating a member re-checks the linked user's role, active state and email
verification. Branch assignment requires an active branch (`BRANCH_NOT_FOUND` / `BRANCH_INACTIVE`).
All mutations write `member.created`, `member.updated` or `member.status_changed` audit events
without medical-note contents.

Still planned for this module: member-owned profile reads/updates, trainer branch-scoped reads,
trainer assignment/branch-transfer convenience routes, attendance/payment/workout sub-resources
and soft delete.

### H. Subscriptions — `/subscriptions`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/subscriptions/me` | member | Own subscriptions (current + history) |
| GET | `/subscriptions/me/current` | member | Current active subscription + entitlement summary |
| POST | `/subscriptions` | member | Start enrolment → creates a `pending_payment` subscription; the order is created separately |
| POST | `/subscriptions/:id/renew` | member | Renewal of an expired subscription → new pending subscription linked via `renewedFrom` |
| POST | `/subscriptions/:id/cancel` | member / admin | Cancel a pending, active or paused subscription; no policy window is enforced yet |
| GET | `/subscriptions` | admin | All subscriptions; filters `status, memberId, branchId`; paginated |
| GET | `/subscriptions/:id` | admin | Detail |
| PATCH | `/subscriptions/:id` | admin | Pause/resume (`active` ↔ `paused`), notes and `autoRenew`; no date extension yet |
| POST | `/subscriptions/:id/activate` | admin | Manual activation of a pending payment (cash/offline sale — audit-logged) |
| GET | `/subscriptions/expiring` | admin | Active subscriptions expiring in N days (default 7) |

### I. Payments — `/payments`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/payments/config` | member | Checkout enabled flag and public Razorpay key id |
| POST | `/payments/orders` | member | Create Razorpay order for a `pending_payment` subscription. Requires `Idempotency-Key` |
| POST | `/payments/verify` | member | Server-side signature verification + status update (called by the client after checkout) |
| GET | `/payments/me` | member | Own payment history |
| GET | `/payments/reconciliation` | admin | Bounded reconciliation report: flagged payments, drifted captures, active-without-capture. Optional `?limit=` (max 200) |
| POST | `/payments/reconciliation/run` | admin | Idempotent safe-repair pass; never refunds or captures. Returns a scan/repair summary |
| GET | `/payments/:id` | member(owner) | Own payment detail |
| GET | `/payments` | admin | All payments; filters `status, memberId`; paginated |

**Not yet implemented:** invoice endpoints, admin payment detail, refunds, payment summary,
payment CSV export and refund webhooks. `POST /webhooks/razorpay` verifies raw-body signatures and
handles captured/failed payment events; refund events are not processed.

**Reconciliation workflow.** A capture that cannot be safely applied to its subscription (e.g. the
subscription was cancelled mid-checkout) is recorded as `reconciliation_required` rather than lost.
`GET /payments/reconciliation` lists these cases (plus captured payments whose membership is not
active); `POST /payments/reconciliation/run` performs only safe, repeatable repairs (resolve flagged
payments whose subscription is active again, flag drifted captures, apply captures to
`pending_payment` subscriptions) and is safe to run repeatedly. Reconciliation endpoints are
registered before `GET /payments/:id` so they are never shadowed by the id parameter. See
`05-integrations.md §2.4` for the state machine.

### J. Attendance & QR — `/attendance`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/attendance/qr` | member | Issue a single-use QR token for the member's home branch; revokes previous unused tokens |
| POST | `/attendance/qr/regenerate` | member | Rotate the QR token |
| POST | `/attendance/qr/revoke` | member | Revoke every unused token for the member |
| GET | `/attendance/me/current` | member | Today's `{ dateKey, checkedIn, attendance }` |
| GET | `/attendance/me/stats` | member | Total/month/year visits, current streak, last visit |
| GET | `/attendance/me` | member | Own history; `page`, `limit`, `status`, `date` or `from`/`to` |
| POST | `/attendance/check-in` | member | Self check-in with `{ token }` (feature-flagged; own token only) |
| POST | `/attendance/check-out` | member | Close own open visit; optional `{ attendanceId }` |
| POST | `/attendance/scan` | trainer / admin | Redeem a scanned `{ token }` and create attendance |
| POST | `/attendance/manual` | trainer / admin | Manual check-in with `{ memberId, branchId?, checkInAt?, notes? }` |
| GET | `/attendance/branch/today` | trainer / admin | Today's roster/summary; optional `date`, `branchId` |
| GET | `/attendance/stats` | trainer / admin | Attendance totals/trends; optional `date`, `from`, `to`, `branchId`; `from`/`to` span max 366 days |
| GET | `/attendance` | trainer / admin | Paginated register; `memberId`, `branchId`, `status`, date filters |
| GET | `/attendance/:id` | trainer / admin | Attendance detail |
| PATCH | `/attendance/:id/checkout` | trainer / admin | Set `checkOutAt`; rejects an already-closed visit |
| PATCH | `/attendance/:id` | admin | Audited correction; requires `reason` for time changes |

All attendance responses use the standard envelope and IST business days (`YYYY-MM-DD`). A member
may hold at most one open `present` visit per day, and `MAX_CHECKINS_PER_DAY` caps total visits
per day. QR issue, self check-in, scan and manual marking share the same eligibility rules: active
member profile, enabled account, active subscription (or expired within
`ATTENDANCE_GRACE_HOURS`) and a matching active branch. Trainers can only read/act on their
assigned branches; admins are global. QR issue and member check-in/check-out are rate-limited, and
each attendance mutation writes an `AuditLog` event. A claimed QR token is released if check-in
fails after the claim. Statistics use bounded aggregation summaries and reject ranges longer than
366 days. Correction timestamps are interpreted in IST and labelled as such in the admin UI. The
register route is registered before `/:id` so it is never shadowed by the id parameter.

### K. Exercises — `/exercises`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/exercises` | public | Search + filter (`search, muscle, equipment, difficulty, page, limit`) |
| GET | `/exercises/:slug` | public | Detail |
| GET | `/exercises/admin/all` | admin | Full list incl. inactive |
| POST | `/exercises` | admin | Create (text fields only; Cloudinary media is planned) |
| PATCH | `/exercises/:id` | admin | Update |
| DELETE | `/exercises/:id` | admin | Soft delete |
| GET | `/exercises/meta` | public | Filter option lists (muscle groups, equipment, difficulties) |

### L. Workouts — `/workouts`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/workouts/library` | public | Template workout plans |
| GET | `/workouts/me` | member | Plans assigned to me |
| GET | `/workouts/me/logs` | member | My workout logs |
| POST | `/workouts/logs` | member | Log a completed workout session |
| GET | `/workouts/:id` | member(assigned) / trainer / admin | Plan detail |
| GET | `/workouts/admin/all` | admin / trainer | All plans (trainer: own/branch) |
| POST | `/workouts` | trainer / admin | Create a plan template |
| PATCH | `/workouts/:id` | trainer(owner) / admin | Update |
| POST | `/workouts/:id/assign` | trainer / admin | Assign to member(s) |
| DELETE | `/workouts/:id` | trainer(owner) / admin | Soft delete |
| POST | `/workouts/logs/:id/feedback` | trainer | Add trainer feedback + rating |

### M. Enquiries — `/enquiries`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| POST | `/enquiries` | public (rate-limited + honeypot) | Submit enquiry |
| GET | `/enquiries` | admin | Pipeline list; filters `status, branchId, assignedTo, from, to` |
| GET | `/enquiries/:id` | admin | Detail + notes |
| PATCH | `/enquiries/:id` | admin | Update status / assign |
| POST | `/enquiries/:id/notes` | admin | Append a note |
| POST | `/enquiries/:id/convert` | admin | Convert to member (creates user + member + optional subscription) |
| DELETE | `/enquiries/:id` | admin | Soft delete |

### N. Notifications — `/notifications`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/notifications` | authenticated | Own paginated notifications; `unreadOnly=true` supported |
| GET | `/notifications/unread-count` | authenticated | Own unread badge count as `{ count }` |
| PATCH | `/notifications/:id/read` | owner | Mark one notification read; returns `404 NOTIFICATION_NOT_FOUND` for another user's id |
| PATCH | `/notifications/read-all` | authenticated | Mark all own notifications read; returns `{ modified }` |

Notifications are created server-side by chat, training-assignment and training-session workflows;
there is no client broadcast/delete endpoint. Admin uses the same read-only history endpoints and
filters chat notifications out of its notification centre.

### O. Chat — `/chat`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/chat/conversations` | member / trainer | Own conversations with preview, timestamp and unread count (`page`, `limit`, `status=active\|archived\|all`) |
| POST | `/chat/conversations` | member / trainer | Create-or-retrieve one conversation for the caller's current assignment; body `{trainerId}` for members or `{memberId}` for trainers |
| GET | `/chat/conversations/:id` | participant | Conversation detail |
| GET | `/chat/conversations/:id/messages` | participant | Paginated message history, newest page first (`page`, `limit`) |
| POST | `/chat/conversations/:id/messages` | participant | Rate-limited message send; body `{body, clientMessageId}` and idempotent per sender/conversation |
| POST | `/chat/conversations/:id/read` | participant | Mark conversation read; body `{}` or `{messageId}`; returns `{ readAt, message? }` |

Archived conversations remain readable for audit history but block message sends and read receipts
with `409 CONVERSATION_ARCHIVED`. Admins are denied with `403 FORBIDDEN`; there is no admin
message-history endpoint. Socket events supplement but do not replace these REST routes.

**Socket events**

| Direction | Event | Payload / ack |
|-----------|-------|---------------|
| client → server | `conversation:join` | `{ conversationId }`; participant check, ack `{ok}` |
| client → server | `conversation:leave` | `{ conversationId }`; ack `{ok}` |
| client → server | `message:send` | `{ conversationId, body, clientMessageId }`; ack `{ok}` |
| client → server | `message:read` | `{ conversationId, messageId? }`; ack `{ok}` |
| client → server | `typing:start` / `typing:stop` | `{ conversationId }`; rate-limited, auto-stop after 5 s |
| server → client | `conversation:joined` | `{ conversationId }` |
| server → client | `conversation:updated` | serialized conversation without `unreadCount` |
| server → client | `conversation:unread-count` | `{ conversationId, count }` |
| server → client | `message:new` | serialized message |
| server → client | `message:read` | `{ conversationId, readAt, readerRole, messageId? }` |
| server → client | `notification:new` | serialized notification |
| server → client | `notification:unread-count` | `{ count }` |
| server → client | `presence:update` | `{ conversationId, userId, isOnline }` |
| server → client | `typing:update` | `{ conversationId, userId, isTyping }` |
| server → client | `socket:error` | `{ code, message }` |

### P. Analytics & Reports — `/analytics` (admin only)

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/analytics/overview` | KPI cards for members, subscriptions, revenue, visits and training |
| GET | `/analytics/members` | Member totals, status/branch breakdown and daily/weekly/monthly series |
| GET | `/analytics/subscriptions` | Paid/pending/expired/cancelled subscriptions, plan popularity and branch totals |
| GET | `/analytics/revenue` | Captured/net revenue, payment status, reconciliation flag, branch revenue and series |
| GET | `/analytics/attendance` | Visits, unique members, check-ins now, peak hour, branch distribution and series |
| GET | `/analytics/trainers` | Active trainers, assignments/sessions, booked minutes and utilization |
| GET | `/analytics/branches` | Side-by-side branch totals for members, subscriptions, revenue, visits and sessions |
| GET | `/analytics/reports/members.csv` | Members CSV |
| GET | `/analytics/reports/subscriptions.csv` | Subscriptions CSV |
| GET | `/analytics/reports/payments.csv` | Payments CSV |
| GET | `/analytics/reports/attendance.csv` | Attendance CSV |
| GET | `/analytics/reports/trainers.csv` | Trainers CSV |
| GET | `/analytics/reports/branches.csv` | Branches CSV |

All analytics and export routes require `authenticate` plus `authorize('admin')`. Common query
parameters are `preset` (`today`, `7d`, `30d` default, `this_month`, `last_month`, `custom`),
`from`/`to` (required only for `custom`, `YYYY-MM-DD`, max 366 days), `branchId` (ObjectId),
`page` (1–100, default 1) and `limit` (1–1000, default 50, used to bound row-level exports).
Unknown query keys are rejected. Dates are resolved in IST and financial figures are integer paise.

CSV responses use `text/csv; charset=utf-8`, `Content-Disposition: attachment`,
`X-Content-Type-Options: nosniff`, escaped cells and formula-prefix neutralisation. Every export
writes a `report.exported` audit event with `metadata.kind`, resolved range, branch and row count;
the audit record uses metadata rather than `entityId` because `AuditLog.entityId` is an ObjectId.
Exports intentionally exclude member contact details/PII.

### R. Uploads — `/uploads` (planned, not implemented)

No `/uploads/*` routes are mounted in this build. Cloudinary is design-only; do not configure
Cloudinary credentials for deployment.

### S. Settings — `/settings`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/settings/public` | public | Gym name, logo, contact, hours, public policies |
| GET | `/settings` | admin | Full settings |
| PATCH | `/settings` | admin | Update (audit-logged) |
| POST | `/settings/logo` | admin | Upload logo |

### T. Webhooks — `/webhooks`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| POST | `/webhooks/razorpay` | Razorpay HMAC signature header | Payment captured/failed/refunded events → update `Payment` + `Subscription`; replay id uses the signed payload only |
| POST | `/webhooks/brevo` | Brevo signature | Deliverability/unsubscribe events (optional) |

### U. Audit — `/audit` (admin)

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/audit` | admin | Filter by actor, action, entity, date range |

### V. Trainer Management & Scheduling — `/training`

**Status: implemented.** Mounted at `/api/v1/training`. **Every route requires
`Authorization: Bearer <accessToken>`.** The trainer directory is readable by every authenticated
role; staff routes are `admin`/`trainer` and trainers are constrained to their own profile and
schedule. See `03-database.md` DB-22…DB-24 for the backing models.

#### V.1 Trainer directory and availability

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/training/trainers` | bearer | Paginated trainer directory; `search`, `branchId`, `isActive`, `page`, `limit` |
| GET | `/training/trainers/:trainerId` | bearer | Trainer detail |
| GET | `/training/availability/:trainerId/slots` | bearer | Available slots; `dateKey`, `durationMinutes` → `{ slots }` |
| GET | `/training/availability/:trainerId` | admin / trainer | Trainer availability → `{ availability }`; trainers only their own |
| PUT | `/training/availability/:trainerId` | admin / trainer | Upsert `timezone`, `slotMinutes`, `bufferMinutes`, `weeklySlots`, `exceptions` |

A trainer may not read or write another trainer's availability. Slots are generated from weekly
windows and dated exceptions in `Asia/Kolkata`, with booked `busyMinutes` and each trainer's
configured `bufferMinutes` removed. Bookings must be at least **60 minutes** away and no more than
**60 days** ahead.

#### V.2 Trainer assignments

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/training/assignments/me` | bearer | Caller's active assignment → `{ assignment }` |
| GET | `/training/assignments/trainer` | trainer | Members assigned to the caller → `{ assignments }` |
| GET | `/training/assignments/history/:memberId` | bearer | Member's assignment history → `{ assignments }` |
| GET | `/training/assignments` | admin | Paginated assignments; member/trainer/status/branch filters |
| POST | `/training/assignments` | admin | Create an active assignment → `{ assignment }` |
| PATCH | `/training/assignments/:id/end` | admin / trainer | End an assignment with an optional `reason` → `{ assignment }` |

At most one `active` assignment may exist per member (unique partial index plus a service check);
ending an assignment releases the member for reassignment and cancels any `requested`/`confirmed`
sessions for that member/trainer pair, freeing their reserved minutes. Assignment history is visible
only to the member, their assigned trainer, or an admin.

#### V.3 Training sessions

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/training/sessions` | bearer | Paginated sessions in the caller's scope; status/date/trainer/member filters |
| POST | `/training/sessions` | bearer | Member request (`requested`) or staff booking (`confirmed`) → `{ session }` |
| GET | `/training/sessions/:id` | bearer | Session detail → `{ session }` |
| PATCH | `/training/sessions/:id/status` | bearer | Role-restricted status transition → `{ session }` |
| POST | `/training/sessions/:id/reschedule` | bearer | Move to a free slot, append history → `{ session }` |

**Eligibility and slot rules.** An active trainer needs an active profile/user with a verified email
and at least one active branch. A member booking needs an active member profile, an active user and
an active subscription whose `endDate` is not past; both the member profile branch and the
subscription branch must match the selected branch. The member must have an active trainer
assignment. Staff-created sessions are `confirmed`; member-created sessions are `requested`. Active
statuses (`requested`, `confirmed`) reserve `busyMinutes`; closed statuses (`completed`,
`cancelled`, `missed`) release them. A conflicting slot returns `409 SESSION_CONFLICT`.

**Status transitions.** Status updates and reschedules re-read the current document and require the
expected previous status; a stale update returns `409 SESSION_CONFLICT`. `requested → confirmed`
(admin/trainer) or `cancelled` (admin/trainer/member);
`confirmed → completed` (admin/trainer), `missed` (admin/trainer) or `cancelled`
(admin/trainer/member). Closed statuses are terminal. A member reschedule moves the session and
resets its status to `requested`; a staff reschedule preserves an active status and every reschedule
appends to `rescheduleHistory`. Ownership and branch scope are enforced in the service layer, not by
request parameters.

**Audit actions:** `trainer.availability_updated`, `training.assignment_created`,
`training.assignment_ended`, `training.session_requested`, `training.session_created`,
`training.session_confirmed`, `training.session_cancelled`, `training.session_completed`,
`training.session_missed` and `training.session_rescheduled`.

---

## 4. Authorization matrix (summary)

The current slice implements public branch/plan reads, admin branch/plan/trainer/member-profile
routes and the authenticated training module. There are no trainer-facing or member self-service
**catalogue** routes yet. The rest of this matrix is the target.

| Module | public | member | trainer | admin |
|--------|:---:|:---:|:---:|:---:|
| Health | ✅ | ✅ | ✅ | ✅ |
| Auth (write) | ✅ | ✅ own | ✅ own | ✅ own |
| Users | ❌ | ❌ | ❌ | ✅ |
| Branches | ✅ read | ✅ read | ✅ read (own) | ✅ CRUD |
| Plans | ✅ read | ✅ read | ✅ read | ✅ CRUD |
| Trainers | ✅ read | ✅ read assigned | ✅ own CRUD | ✅ CRUD |
| Training | ❌ (bearer required) | ✅ own assignment/sessions | ✅ own availability/schedule | ✅ all |
| Members | ❌ | ✅ own only | ✅ own branch only | ✅ CRUD |
| Subscriptions | ❌ | ✅ own | read (branch) | ✅ CRUD |
| Payments | ❌ | ✅ own | ❌ | ✅ all + reconciliation (refund planned) |
| Attendance | ❌ | ✅ own + scan own | ✅ branch scan/manual | ✅ all |
| Exercises | ✅ read | ✅ read | ✅ read | ✅ CRUD |
| Workouts | ✅ read library | ✅ own | ✅ own/branch | ✅ all |
| Enquiries | ✅ create | ❌ | read (branch) | ✅ full |
| Notifications | ❌ | ✅ own | ✅ own | ✅ own + broadcast |
| Chat | ❌ | ✅ own rooms | ✅ own rooms | ✅ own rooms |
| Analytics & Reports | ❌ | ❌ | ❌ | ✅ global |
| Uploads | ❌ | ✅ avatar | ✅ media | ✅ all |
| Settings | ✅ public subset | ✅ public | ✅ public | ✅ CRUD |
| Audit | ❌ | ❌ | ❌ | ✅ read |

## 5. Middleware chain (order is fixed)

```
requestId → helmet → cors → bodyParser(limit 1mb) → sanitizeRequest → cookieParser
  → [route-specific] rateLimit → authenticate → authorize(roles) → branchScope
  → validate(zodSchema) → upload(multer, if needed) → controller
  → (error) → notFoundHandler → errorHandler
```

`sanitizeRequest` rejects `$`/dotted keys and prototype-pollution keys in body, query and params,
returning `400 INVALID_REQUEST`. `requestId` accepts a caller-supplied `X-Request-Id` only when it
matches the bounded safe-character pattern; otherwise it generates a UUID.

Branch scoping is enforced in the **service** layer via a `scope` object derived from the
authenticated principal, not by trusting a `branchId` query parameter.

## 6. Idempotency & concurrency

| Concern | Mechanism |
|---------|-----------|
| Duplicate payment order | `Idempotency-Key` header → unique `Payment.idempotencyKey` |
| Webhook replay | Razorpay event id recorded on `Payment`; duplicate events ignored |
| Double attendance check-in | Atomic single-use token claim + unique partial index on open `{member, date}` visits (no multi-document transaction required) |
| Concurrent subscription activation | Single-document conditional update (`pending_payment` → `active`) plus a unique partial index; no multi-document transaction required |
| Capture with an ineligible subscription | Payment moves to `reconciliation_required` (money preserved); admin resolves via the reconciliation workflow |
| Concurrent admin edits | Optimistic concurrency via `updatedAt` comparison in `PATCH` handlers |
| Chat echo | `clientMessageId` unique per room |
| Duplicate active trainer assignment | Service pre-check + unique partial index on `{member, status:'active'}` |
| Overlapping training slot | Unique multikey indexes on `{trainer, dateKey, busyMinutes}` and `{member, dateKey, busyMinutes}`; active sessions hold minutes, closed sessions release them |

## 7. Error codes

| Code | HTTP | Meaning |
|------|------|---------|
| `VALIDATION_ERROR` | 400 | Schema validation failed |
| `INVALID_JSON` | 400 | Request body is not valid JSON |
| `INVALID_REQUEST` | 400 | Body/query/params contain `$`/dotted/prototype keys or exceed the nesting limit |
| `AUTH_REQUIRED` | 401 | Missing bearer token |
| `TOKEN_INVALID` / `TOKEN_EXPIRED` | 401 | Malformed, wrong-issuer, wrong-secret or expired access token |
| `REFRESH_TOKEN_MISSING` / `INVALID_REFRESH_TOKEN` | 401 | Missing, unknown, revoked or expired refresh cookie |
| `REFRESH_TOKEN_EXPIRED` | 401 | The stored refresh session passed its expiry |
| `REFRESH_TOKEN_REUSED` | 401 | A rotated refresh token was presented again; the family is revoked |
| `WEAK_PASSWORD` | 400 | Password fails the server-side policy |
| `INVALID_CREDENTIALS` | 401 | Wrong email/password (same response for unknown accounts) |
| `ACCOUNT_LOCKED` | 429 | Too many failed login attempts; retry after `lockedUntil` |
| `ACCOUNT_DISABLED` | 403 | Deactivated account |
| `EMAIL_NOT_VERIFIED` | 403 | Verification required |
| `FORBIDDEN` | 403 | Role/ownership check failed |
| `OUT_OF_BRANCH_SCOPE` | 403 | Resource outside the principal's branch scope |
| `NOT_FOUND` | 404 | Resource missing |
| `EMAIL_IN_USE` / `PHONE_IN_USE` | 409 | Registration/profile identity already exists |
| `CONFLICT` | 409 | Duplicate member code or idempotency key |
| `SUBSCRIPTION_INACTIVE` | 409 | No active subscription for the operation |
| `PAYMENT_VERIFICATION_FAILED` | 400 | Signature mismatch |
| `DUPLICATE_ATTENDANCE` | 409 | Daily check-in limit reached or an open visit already exists |
| `QR_INVALID` | 400 | Unknown QR token |
| `QR_EXPIRED` / `QR_REVOKED` | 410 | QR token expired or was revoked |
| `QR_ALREADY_USED` | 409 | QR token already redeemed (including concurrent scans) |
| `QR_NOT_OWNED` | 403 | Member presented another member's QR token |
| `SELF_CHECKIN_DISABLED` | 403 | Self check-in is disabled by configuration |
| `MEMBER_NOT_ACTIVE` / `MEMBER_ACCOUNT_DISABLED` | 403 | Member profile or sign-in account is inactive |
| `SUBSCRIPTION_REQUIRED` | 403 | No active subscription or within the expiry grace window |
| `BRANCH_FORBIDDEN` / `BRANCH_NOT_ELIGIBLE` / `BRANCH_UNAVAILABLE` | 403 | Trainer branch scope, plan branch mismatch or inactive branch |
| `MEMBER_PROFILE_NOT_FOUND` / `MEMBER_NOT_FOUND` | 404 | Member profile or member record missing |
| `ATTENDANCE_NOT_FOUND` | 404 | Attendance record missing |
| `NO_OPEN_ATTENDANCE` | 404 | No open visit to check out |
| `ALREADY_CHECKED_OUT` | 409 | Visit is already closed |
| `INVALID_TIME_RANGE` / `INVALID_CHECKIN_TIME` | 400 | Future/backwards times or check-out before check-in |
| `INVALID_DATE_KEY` / `DATE_IN_PAST` / `DATE_TOO_FAR` / `TIME_IN_PAST` | 400 | Invalid or out-of-window training booking date/time (minimum 60 min lead, maximum 60 days) |
| `SESSION_CONFLICT` | 409 | Trainer or member already holds an overlapping training slot |
| `SESSION_NOT_FOUND` / `SESSION_NOT_ACTIVE` | 404 / 409 | Session missing, or status transition/reschedule attempted on a closed session |
| `ASSIGNMENT_NOT_FOUND` / `ASSIGNMENT_NOT_ACTIVE` / `ASSIGNMENT_ALREADY_ACTIVE` | 404 / 409 / 409 | Assignment missing, already ended, or member already has an active one |
| `TRAINER_PROFILE_REQUIRED` / `TRAINER_NOT_FOUND` / `TRAINER_INACTIVE` / `TRAINER_NO_ACTIVE_BRANCH` | 403 / 404 / 409 / 409 | Trainer actor/profile missing, inactive or not assigned to an active branch |
| `CORRECTION_REASON_REQUIRED` | 400 | A reason is required for an attendance time correction |
| `OTP_INVALID` / `OTP_EXPIRED` | 400 | Wrong, consumed or expired email code |
| `OTP_MAX_ATTEMPTS_EXCEEDED` | 400 | Too many wrong code attempts |
| `OTP_RESEND_TOO_SOON` | 429 | Resend cooldown has not elapsed |
| `INVALID_RESET_TOKEN` | 400 | Unknown, used or expired password-reset token |
| `RATE_LIMITED` | 429 | Too many requests |
| `UPLOAD_REJECTED` | 400 | Invalid mime/size |
| `INTERNAL_ERROR` | 500 | Unexpected — request id returned, details logged only |

## 8. Versioning & deprecation

- URL prefix `/api/v1` for the lifetime of the 1.x contract.
- Additive changes (new optional fields, new endpoints) do **not** bump the version.
- Breaking changes require `/api/v2`, announced in the release notes, with the old version
  supported for ≥ 30 days.
- The API response envelope and error codes are contractual — the frontends depend on them.

## 9. Planned OpenAPI deliverable

In a later phase, `docs/openapi.yaml` will describe every endpoint above with request schemas,
response schemas, and the required role. A CI job will diff the OpenAPI file against the
registered Express routes so they cannot drift.
