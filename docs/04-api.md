# 04 — API Specification Plan

Base URL (prod): `https://<server-domain>/api/v1`
Base URL (local): `http://localhost:5000/api/v1`

## 1. Conventions

### 1.1 Response envelope

```jsonc
// Success (single resource)
{ "success": true, "data": { "id": "...", "...": "..." } }

// Success (collection)
{ "success": true, "data": [ /* ... */ ], "meta": { "page": 1, "limit": 20, "total": 137, "totalPages": 7 } }

// Error
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed", "details": [ { "field": "email", "message": "Invalid email" } ] } }
```

### 1.2 Authentication

| Mechanism | Where | Notes |
|-----------|-------|-------|
| `Authorization: Bearer <accessToken>` | Header | Access token, 15 min TTL, JWT HS256 |
| `refreshToken` cookie | `HttpOnly`, `Secure`, `SameSite=Strict`, path `/api/v1/auth` | Rotating, hashed at rest |
| Socket handshake | `handshake.auth.token` | Short-lived chat token from `POST /chat/socket-token` |

Client stores the access token **in memory** (React state), not `localStorage`. It is re-hydrated
after a silent refresh on app boot. This reduces XSS-token-theft exposure relative to
`localStorage`.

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
with a unique index. Replaying the same key returns the original order instead of creating a new one.

## 2. Module map

| # | Module | Prefix | Auth (default) |
|---|--------|--------|----------------|
| A | Health | `/health` | public |
| B | Authentication | `/auth` | public + authenticated variants |
| C | Users & Roles | `/users` | admin |
| D | Branches | `/branches` | public read / admin write |
| E | Membership Plans | `/plans` | public read / admin write |
| F | Trainers | `/trainers` | public read / admin write / member read assigned |
| G | Members | `/members` | member (own) / admin / trainer (branch) |
| H | Subscriptions | `/subscriptions` | member (own) / admin |
| I | Payments | `/payments` | member (own) / admin |
| J | Attendance & QR | `/attendance` | member / trainer / admin |
| K | Exercises | `/exercises` | public read / admin write |
| L | Workout Plans & Logs | `/workouts` | member / trainer / admin |
| M | Enquiries | `/enquiries` | public create / admin manage |
| N | Notifications | `/notifications` | authenticated |
| O | Chat | `/chat` | authenticated |
| P | Analytics | `/analytics` | admin / trainer (scoped) |
| Q | Reports & Exports | `/reports` | admin |
| R | Uploads / Media | `/uploads` | authenticated (role-aware) |
| S | Settings | `/settings` | public subset / admin write |
| T | Webhooks | `/webhooks` | provider signature |
| U | Audit | `/audit` | admin |

---

## 3. Endpoint catalogue

### A. Health

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/health` | public | Liveness: `{ status, uptime, version }` |
| GET | `/health/ready` | public | Readiness: DB ping + migration/sanity check (used by Render) |

### B. Authentication — `/auth`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| POST | `/auth/register` | public (rate-limited) | Create member + send OTP. Body: `fullName, email, phone, password, branchId` |
| POST | `/auth/verify-otp` | public (rate-limited) | Verify code, activate account, return tokens |
| POST | `/auth/resend-otp` | public (rate-limited) | Resend OTP (invalidates previous code) |
| POST | `/auth/login` | public (rate-limited) | Email + password → tokens; supports optional OTP step |
| POST | `/auth/refresh` | refresh cookie | Rotate refresh token, issue new access token |
| POST | `/auth/logout` | authenticated | Revoke the current refresh token |
| POST | `/auth/logout-all` | authenticated | Revoke all refresh tokens for the user |
| POST | `/auth/forgot-password` | public (rate-limited) | Email a reset token (always 202, no user enumeration) |
| POST | `/auth/reset-password` | public (rate-limited) | Consume reset token, set new password |
| POST | `/auth/change-password` | authenticated | Current + new password |
| GET | `/auth/me` | authenticated | Current user profile + role + permissions |
| GET | `/auth/sessions` | authenticated | List active refresh-token sessions (device, IP hash, last used) |
| DELETE | `/auth/sessions/:id` | authenticated | Revoke a specific session |
| POST | `/auth/resend-verification` | authenticated | Resend email/phone verification OTP |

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

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/branches` | public | Active branches (public field subset) |
| GET | `/branches/:slug` | public | Public branch detail |
| GET | `/branches/admin/all` | admin | Full list incl. inactive |
| POST | `/branches` | admin | Create |
| PATCH | `/branches/:id` | admin | Update |
| DELETE | `/branches/:id` | admin | Soft delete (blocked if members attached) |

### E. Membership Plans — `/plans`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/plans` | public | Active plans (supports `branchId` filter) |
| GET | `/plans/:slug` | public | Plan detail |
| GET | `/plans/admin/all` | admin | Full list incl. inactive |
| POST | `/plans` | admin | Create |
| PATCH | `/plans/:id` | admin | Update |
| PATCH | `/plans/:id/status` | admin | Toggle active |
| DELETE | `/plans/:id` | admin | Soft delete (blocked if active subscriptions exist) |

### F. Trainers — `/trainers`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/trainers` | public | Public profiles (active, in a branch) |
| GET | `/trainers/:id` | public | Public profile detail |
| GET | `/trainers/me` | trainer | Own full profile |
| PATCH | `/trainers/me` | trainer | Update own bio/availability/photo |
| GET | `/trainers/admin/all` | admin | Full list |
| POST | `/trainers` | admin | Create trainer profile (linked to a user) |
| PATCH | `/trainers/:id` | admin | Update + branch assignment |
| DELETE | `/trainers/:id` | admin | Soft delete |
| GET | `/trainers/admin/schedule` | admin | Availability board across trainers |

### G. Members — `/members`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/members/me` | member | Own full profile + membership summary |
| PATCH | `/members/me` | member | Update own profile (restricted fields) |
| PATCH | `/members/me/fitness` | member | Height/weight/goal update |
| GET | `/members` | admin / trainer | Paginated; trainer limited to assigned branches |
| GET | `/members/:id` | admin / trainer | Detail (trainer only if member's branch ∈ trainer branches) |
| POST | `/members` | admin | Create member (invite OTP) |
| PATCH | `/members/:id` | admin | Update |
| POST | `/members/:id/assign-trainer` | admin / trainer | Assign/reassign coach |
| POST | `/members/:id/assign-branch` | admin | Transfer branch |
| POST | `/members/:id/status` | admin | Activate / suspend / cancel |
| GET | `/members/:id/attendance` | member(own) / admin / trainer | Attendance history |
| GET | `/members/:id/payments` | member(own) / admin | Payment history |
| GET | `/members/:id/workouts` | member(own) / admin / trainer | Workout plans and logs |
| DELETE | `/members/:id` | admin | Soft delete + anonymise |

### H. Subscriptions — `/subscriptions`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/subscriptions/me` | member | Own subscriptions (current + history) |
| GET | `/subscriptions/me/current` | member | Current active subscription + entitlement summary |
| POST | `/subscriptions` | member | Start enrolment → creates `pending_payment` subscription + Razorpay order |
| POST | `/subscriptions/:id/renew` | member | Renewal → new pending subscription linked via `renewedFrom` |
| POST | `/subscriptions/:id/cancel` | member / admin | Cancel (respects cancellation policy window) |
| GET | `/subscriptions` | admin | All subscriptions; filters `status, branchId, planId, memberId, expiryBefore` |
| GET | `/subscriptions/:id` | admin / member(owner) | Detail |
| PATCH | `/subscriptions/:id` | admin | Extend end date / adjust (audit-logged) |
| POST | `/subscriptions/:id/activate` | admin | Manual activation (cash/offline sale — audit-logged) |
| GET | `/subscriptions/expiring` | admin | Expiring in N days (drives renewal reminders) |

### I. Payments — `/payments`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| POST | `/payments/orders` | member | Create Razorpay order for a `pending_payment` subscription. Requires `Idempotency-Key` |
| POST | `/payments/verify` | member | Server-side signature verification + status update (called by the client after checkout) |
| GET | `/payments/me` | member | Own payment history |
| GET | `/payments/:id` | member(owner) / admin | Detail |
| GET | `/payments/:id/invoice` | member(owner) / admin | Invoice JSON (printable HTML variant optional) |
| GET | `/payments` | admin | All payments; filters `status, branchId, from, to, method` |
| POST | `/payments/:id/refund` | admin | Full/partial refund via Razorpay API + status update + audit |
| GET | `/payments/summary` | admin | Totals: gross, refunds, net, by method |

### J. Attendance & QR — `/attendance`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/attendance/qr` | member | Issue a short-lived QR token (rate-limited, invalidated on issue of a new one) |
| GET | `/attendance/qr/refresh` | member | Rotate the QR token |
| POST | `/attendance/check-in` | member | Self check-in with the member's own current token (subject to branch + active plan) |
| POST | `/attendance/scan` | trainer / admin | Redeem a scanned QR token → creates attendance |
| GET | `/attendance/me` | member | Own attendance history (paginated, `from`/`to`) |
| GET | `/attendance/me/calendar` | member | Month calendar view `{ date, present }` |
| GET | `/attendance/me/stats` | member | This month / this year counts, streak, attendance % |
| GET | `/attendance/branch/today` | trainer / admin | Today's roster for the trainer's branches |
| GET | `/attendance/branch` | trainer / admin | Register for a date range |
| POST | `/attendance/manual` | trainer / admin | Manual check-in for a member (audit-logged) |
| PATCH | `/attendance/:id/checkout` | trainer / admin | Set `checkOutAt` |
| GET | `/attendance/stats` | admin | Branch-level attendance statistics |

### K. Exercises — `/exercises`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/exercises` | public | Search + filter (`search, muscle, equipment, difficulty, page, limit`) |
| GET | `/exercises/:slug` | public | Detail |
| GET | `/exercises/admin/all` | admin | Full list incl. inactive |
| POST | `/exercises` | admin | Create (media via Cloudinary) |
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
| GET | `/notifications` | authenticated | Own notifications (`unreadOnly`) |
| GET | `/notifications/unread-count` | authenticated | Badge count |
| POST | `/notifications/:id/read` | authenticated | Mark one read |
| POST | `/notifications/read-all` | authenticated | Mark all read |
| POST | `/notifications` | admin | Broadcast (targets: `role`, `branchId`, `memberIds`, template) |
| DELETE | `/notifications/:id` | authenticated | Delete own |

### O. Chat — `/chat`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/chat/rooms` | authenticated | My rooms (latest message, unread count) |
| POST | `/chat/rooms` | member / trainer | Open a room (server validates the pair is permitted) |
| GET | `/chat/rooms/:id/messages` | participant | Message history (`before` cursor pagination) |
| POST | `/chat/rooms/:id/messages` | participant | Send a message over HTTP fallback (socket is primary) |
| POST | `/chat/rooms/:id/read` | participant | Mark read |
| POST | `/chat/socket-token` | authenticated | Issue a short-lived token for the Socket.IO handshake |
| POST | `/chat/upload` | participant | Image attachment via Cloudinary (signed) |

### P. Analytics — `/analytics` (admin; trainer sees branch-scoped variants)

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/analytics/overview` | admin / trainer | KPI cards: revenue, active members, today check-ins, open enquiries |
| GET | `/analytics/revenue` | admin | Revenue by month/day/plan/branch |
| GET | `/analytics/members` | admin | New vs churned, growth, active by branch/plan |
| GET | `/analytics/attendance` | admin / trainer | Attendance trends, peak hours, no-shows |
| GET | `/analytics/trainers` | admin | Trainer load, assigned members, workout compliance |
| GET | `/analytics/enquiries` | admin | Funnel + source + conversion rate |
| GET | `/analytics/payments` | admin | Payment method mix, refunds, failures |

### Q. Reports & Exports — `/reports` (admin)

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/reports/members.csv` | admin | Members CSV |
| GET | `/reports/attendance.csv` | admin | Attendance CSV (date range + branch) |
| GET | `/reports/payments.csv` | admin | Payments CSV |
| GET | `/reports/subscriptions.csv` | admin | Subscriptions CSV |
| GET | `/reports/enquiries.csv` | admin | Enquiries CSV |
| GET | `/reports/trainers.csv` | admin | Trainers CSV |

All CSVs stream with `Content-Type: text/csv` and `Content-Disposition: attachment`.

### R. Uploads — `/uploads`

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| POST | `/uploads/signature` | admin / trainer | Cloudinary signed upload params (folder + max size) |
| POST | `/uploads/image` | authenticated | Direct multipart upload (member avatar, chat image) — mime/size validated |
| DELETE | `/uploads/:publicId` | admin | Destroy Cloudinary asset (admin-owned resources only) |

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
| POST | `/webhooks/razorpay` | Razorpay HMAC signature header | Payment captured/failed/refunded events → update `Payment` + `Subscription` |
| POST | `/webhooks/brevo` | Brevo signature | Deliverability/unsubscribe events (optional) |

### U. Audit — `/audit` (admin)

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/audit` | admin | Filter by actor, action, entity, date range |

---

## 4. Authorization matrix (summary)

| Module | public | member | trainer | admin |
|--------|:---:|:---:|:---:|:---:|
| Health | ✅ | ✅ | ✅ | ✅ |
| Auth (write) | ✅ | ✅ own | ✅ own | ✅ own |
| Users | ❌ | ❌ | ❌ | ✅ |
| Branches | ✅ read | ✅ read | ✅ read (own) | ✅ CRUD |
| Plans | ✅ read | ✅ read | ✅ read | ✅ CRUD |
| Trainers | ✅ read | ✅ read assigned | ✅ own CRUD | ✅ CRUD |
| Members | ❌ | ✅ own only | ✅ own branch only | ✅ CRUD |
| Subscriptions | ❌ | ✅ own | read (branch) | ✅ CRUD |
| Payments | ❌ | ✅ own | ❌ | ✅ all + refund |
| Attendance | ❌ | ✅ own + scan own | ✅ branch scan/manual | ✅ all |
| Exercises | ✅ read | ✅ read | ✅ read | ✅ CRUD |
| Workouts | ✅ read library | ✅ own | ✅ own/branch | ✅ all |
| Enquiries | ✅ create | ❌ | read (branch) | ✅ full |
| Notifications | ❌ | ✅ own | ✅ own | ✅ own + broadcast |
| Chat | ❌ | ✅ own rooms | ✅ own rooms | ✅ own rooms |
| Analytics | ❌ | ❌ | ✅ branch-scoped | ✅ global |
| Reports | ❌ | ❌ | ❌ | ✅ |
| Uploads | ❌ | ✅ avatar | ✅ media | ✅ all |
| Settings | ✅ public subset | ✅ public | ✅ public | ✅ CRUD |
| Audit | ❌ | ❌ | ❌ | ✅ read |

## 5. Middleware chain (order is fixed)

```
requestId → morgan/pino logger → helmet → cors → bodyParser(limit 1mb)
  → mongoSanitize → hpp → cookieParser
  → [route-specific] rateLimit → authenticate → authorize(roles) → branchScope
  → validate(zodSchema) → upload(multer, if needed) → controller
  → (error) → notFoundHandler → errorHandler
```

Branch scoping is enforced in the **service** layer via a `scope` object derived from the
authenticated principal, not by trusting a `branchId` query parameter.

## 6. Idempotency & concurrency

| Concern | Mechanism |
|---------|-----------|
| Duplicate payment order | `Idempotency-Key` header → unique `Payment.idempotencyKey` |
| Webhook replay | Razorpay event id recorded on `Payment`; duplicate events ignored |
| Double attendance check-in | Unique partial index on `{member, date, source}` + transaction |
| Concurrent subscription activation | MongoDB transaction on `Subscription` + `Payment` update |
| Concurrent admin edits | Optimistic concurrency via `updatedAt` comparison in `PATCH` handlers |
| Chat echo | `clientMessageId` unique per room |

## 7. Error codes

| Code | HTTP | Meaning |
|------|------|---------|
| `VALIDATION_ERROR` | 400 | Schema validation failed |
| `UNAUTHENTICATED` | 401 | Missing/invalid/expired token |
| `INVALID_CREDENTIALS` | 401 | Wrong email/password |
| `ACCOUNT_LOCKED` | 423 | Too many failed attempts |
| `ACCOUNT_INACTIVE` | 403 | Deactivated account |
| `EMAIL_NOT_VERIFIED` | 403 | Verification required |
| `FORBIDDEN` | 403 | Role/ownership check failed |
| `OUT_OF_BRANCH_SCOPE` | 403 | Resource outside the principal's branch scope |
| `NOT_FOUND` | 404 | Resource missing |
| `CONFLICT` | 409 | Duplicate (email, member code, idempotency key) |
| `SUBSCRIPTION_INACTIVE` | 409 | No active subscription for the operation |
| `PAYMENT_VERIFICATION_FAILED` | 400 | Signature mismatch |
| `DUPLICATE_ATTENDANCE` | 409 | Already checked in today |
| `OTP_INVALID` | 400 | Wrong/expired OTP |
| `OTP_LOCKED` | 429 | Too many OTP attempts |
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
