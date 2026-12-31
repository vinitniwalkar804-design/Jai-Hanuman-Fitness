# 06 — Security Strategy

> **Implementation status: authentication controls, auth/catalogue/member-profile/subscription/
> payment/attendance audit events, request IDs, input sanitisation, route-specific auth and
> attendance rate limiting, Razorpay test-mode payment verification/webhooks (including webhook rate
> limiting, body-size caps and bounded invalid-signature auditing), the payment reconciliation
> workflow, single-use hashed QR attendance, the bearer-authenticated trainer management/
> scheduling module (role-scoped staff routes, ownership checks, slot-conflict indexes and training
> audit events), and authenticated chat/notifications (Socket.IO handshake auth, per-event
> participant checks, bounded chat limits, persistent user-owned notifications and non-fatal mail
> delivery) are implemented and covered by automated tests. Phase 10 additionally hardened signed
> webhook event-id derivation, client/admin session-expiry sync, training session concurrency,
> trainer-booking buffers, member-history privacy, bounded attendance statistics and paginated admin
> finance tables; uploads, refunds and the remaining business-domain audit controls remain design-only.
> Payment order routes are not yet rate-limited.**
> This is the design of record. Each control lists how it will be *verified*, so that "done" is
> never claimed without evidence. Where the implementation intentionally differs, the relevant
> section says so.

---

## 1. Threat model (abridged)

| # | Threat | Primary control |
|---|--------|-----------------|
| T1 | Credential stuffing / brute force | Rate limiting, account lockout, generic error messages |
| T2 | Password database leak | bcrypt hashing (cost 12), `select:false` on `passwordHash` |
| T3 | Broken object-level authorization (IDOR) | Service-layer ownership + branch-scope checks on every resource read/write |
| T4 | Privilege escalation via mass assignment | Explicit allow-lists per role; `role` writable only by admin |
| T5 | NoSQL injection (`$ne`, `$gt` operators in payloads) | Strict Zod schemas + reject-based request sanitizer for `$`, dotted keys and prototype keys |
| T6 | XSS | React escaping by default, no `dangerouslySetInnerHTML`, CSP via Helmet, sanitised markdown for policy text |
| T7 | CSRF on cookie-authenticated refresh | Path-scoped `HttpOnly` cookie, POST-only refresh/logout, configurable `SameSite` (default `Lax`); double-submit CSRF is a future hardening step |
| T8 | JWT theft/forgery | Short TTL, `issuer`/`audience` checks, `passwordChangedAt` invalidation, secret rotation support via key ids |
| T9 | Forged payment success | Server-side HMAC signature verification + signed-body event id + Razorpay API confirmation + amount/currency checks |
| T10 | Duplicate/forged attendance | Short-lived single-use hashed tokens + atomic claim + unique index |
| T11 | Socket.IO impersonation | Handshake JWT verification + server-side room authorization |
| T12 | File upload abuse | MIME + size + extension validation; Cloudinary-side resource-type limits |
| T13 | Secret leakage via repo | `.gitignore` + pre-commit secret scan + CI secret scan + documented `.env.example` |
| T14 | Enumeration via auth endpoints | Uniform responses and timing for unknown vs known accounts |
| T15 | Mass assignment / over-posting on profile update | Zod schemas with `.strict()` and per-role field allow-lists |
| T16 | Open redirect | No redirect parameters accepted from the client; callback URLs are server-configured only |
| T17 | CSV injection in exports | Sanitise cells beginning with `= + - @`, tab or carriage return; quote CSV delimiters/newlines; bound export rows |
| T18 | Denial of service via expensive queries | Query timeouts, pagination caps, rate limits, index coverage |
| T19 | Training privilege/IDOR abuse (reading or editing another trainer's availability/schedule, or another member's sessions) | Bearer auth on every `/training` route; `admin`/`trainer` guards; service-layer ownership and trainer-branch checks |
| T20 | Training slot double-booking | Active statuses reserve `busyMinutes`; unique multikey indexes on `{trainer, dateKey, busyMinutes}` and `{member, dateKey, busyMinutes}` |

---

## 2. Authentication & password security

### 2.1 Password storage

- Algorithm: **bcrypt**, cost factor **12** (configurable via env; 12 is the production default).
- Implementation: `bcryptjs` (pure JavaScript) to avoid native `node-gyp` compilation failures
  on Render/EasyPanel and on Windows dev machines. `bcryptjs` produces and verifies standard
  bcrypt hashes, so the choice is drop-in replaceable with native `bcrypt` later without
  invalidating stored hashes.
- Each password is salted automatically by bcrypt (per-hash random salt, embedded in the hash).
- `passwordHash` is `select: false` at the schema level so it is never returned by default.
- Minimum policy: 8 characters, at least 1 letter and 1 digit, checked on the server
  (client-side hints are advisory only).
- `passwordChangedAt` is stamped on every password change; access tokens issued before that
  timestamp are rejected.

### 2.2 Token strategy

| Token | Lifetime | Storage (client) | Storage (server) | Notes |
|-------|----------|-------------------|------------------|-------|
| Access token | 15 min | React memory only | not stored | HS256 JWT, `sub`, `role`, `type: 'access'`, `iss`, `aud` |
| Refresh token | 7 days (sliding) | `HttpOnly` cookie | `RefreshToken.tokenHash` | Rotating; reuse detection kills the family |
| OTP | 10 min | user-entered | `OtpRecord.codeHash` | 6 digits, HMAC-SHA256, max 5 attempts, resend cooldown |
| Password reset | 30 min | link token | `PasswordResetToken.tokenHash` | Single use, family sessions revoked |
| QR token | 60 sec | rendered as QR | `QrToken.tokenHash` | Single use, invalidated on re-issue |
| Socket handshake | same as access token (15 min) | memory | not stored | `handshake.auth.token` or Bearer header; verified against the DB on connect |

### 2.3 Login abuse controls

- Per-IP rate limit on `/auth/login`: 10 attempts / 15 min; a second bucket limits 5 attempts per
  hashed email identity in the same window.
- Per-account lockout after **5** consecutive failures → locked for 15 minutes
  (`User.failedLoginAttempts`, `User.lockedUntil`).
- All login failures return the identical message: `INVALID_CREDENTIALS`.
- Successful login resets the failure counter and updates `lastLoginAt`.
- Failed logins, account lockouts, refresh failures and refresh-token reuse are written to
  `AuditLog`; lockout clearing is covered implicitly by the successful-login audit event.

### 2.4 Session management

- "Log out all devices" revokes every active refresh token for the user.
- `GET /auth/sessions` / per-session revocation are planned; `logout-all` is implemented and
  revokes every active refresh token for the user.
- Refresh token reuse (a revoked token presented again) revokes the entire `family` and forces
  re-login — classic token-rotation theft detection.

---

## 3. Authorization

### 3.1 Model

Three roles (`admin`, `trainer`, `member`) plus a **scope** concept.

```
Principal = { userId, role, branchIds[], isGlobalAdmin }
```

- `admin` — may be global (all branches) or scoped to a branch list.
- `trainer` — always scoped to `TrainerProfile.branches`.
- `member` — scoped to their own records only.

### 3.2 Enforcement rules

1. **Every** protected route passes through `authenticate` → `authorize(...roles)`.
2. Ownership checks happen in the **service layer**, not only in the controller, so they cannot
   be bypassed by a future route.
3. A client-supplied `branchId` is never trusted. The service derives the allowed branch set
   from the principal and intersects it with any requested filter. If the intersection is empty,
   the query returns an empty result — never another branch's data.
4. `role` is writable only through `PATCH /users/:id` executed by an `admin`, and the server
   refuses to change the role of the **last remaining admin** or to self-escalate.
5. Sensitive member fields (`medicalNotes`, internal `notes`) are projected away for non-admin,
   non-assigned-trainer callers.
6. Admin endpoints that mutate money, status, or permissions write an `AuditLog` entry.
7. Training routes are uniformly behind `authenticate`; the trainer directory is readable by any
   authenticated role, while availability writes and the schedule require `admin`/`trainer`. A
   trainer passing another trainer's id (or a member passing another member's id) is rejected in the
   service layer with `403 FORBIDDEN`, and requests for staff-only mutations with `403`.

### 3.3 Anti-IDOR checklist applied to every list/detail endpoint

- Detail endpoints load the resource **with a scope predicate in the query**, e.g.
  `Member.findOne({ _id: id, branch: { $in: principal.branchIds } })` — a post-fetch check is
  avoided because of TOCTOU races, but a post-fetch check is *also* applied as defence in depth.
- List endpoints never accept a raw filter object from the client; only whitelisted filter keys
  are accepted, and each is validated by Zod.
- Training reads apply the same rule: `/training/schedule`, `/training/sessions` and assignment
  lists are filtered by the authenticated principal (trainer → own profile, member → own records,
  admin → all), so a caller-supplied trainer/member id cannot widen the result set. Eligibility
  (active member/user, unexpired subscription, member and subscription branch matching the selected
  branch) is re-checked server-side on every booking.
- Training session status changes and reschedules re-read the current document and require the
  expected previous status; stale transitions fail with `409 SESSION_CONFLICT`. Ending an assignment
  cancels its active sessions and releases their trainer/member minutes. Trainer availability
  `bufferMinutes` is enforced when computing bookable and taken minutes, and QR claims are released
  when check-in fails after a successful claim.

---

## 4. Input validation & output safety

- **Zod schemas** per endpoint in `server/src/validators/`. Every schema uses `.strict()` so
  unknown keys are rejected (prevents mass assignment).
- Validation middleware runs **before** the controller; errors are returned as `VALIDATION_ERROR`
  with a field-level detail list.
- A custom reject-based sanitizer runs after JSON parsing and rejects any key containing `$` or
  `.`, plus `__proto__`, `constructor` and `prototype`, in `req.body`, `req.query` and
  `req.params`. Unsafe payloads return `400 INVALID_REQUEST`; the request is never mutated.
- Nesting deeper than 20 levels is rejected by the same sanitizer.
- Strict Zod schemas remain the primary type and allow-list boundary; Mongoose schema typing is
  the second line of defence.
- Body size limited to 1 MB for JSON; uploads handled separately by `multer` with explicit limits.
- Output escaping is React's default; `dangerouslySetInnerHTML` is banned by ESLint
  (`react/no-danger`) so it cannot be introduced casually.
- Markdown rendered from admin-authored policy text is sanitised with a strict allow-list before rendering.

---

## 5. Transport & headers

- **Helmet** applies its default response headers to API responses. The SPA CSP is handled by the
  Vercel configuration in `client/vercel.json` and `admin/vercel.json` (HSTS, `nosniff`,
  `X-Frame-Options`, `Referrer-Policy`); no custom CSP is configured in this build.
- **HSTS** is enabled by Helmet in production (`max-age=31536000; includeSubDomains`) when the
  trusted proxy reports HTTPS.
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`
  are set on Vercel-hosted SPA responses; the API relies on Helmet defaults.
- **CORS**: an explicit allow-list of origins from `CORS_ORIGINS` (comma-separated). Credentials
  enabled (needed for the refresh cookie). Unknown origins are rejected. Production requires exact
  HTTPS origins; wildcard and localhost origins are refused at startup.
- **TLS**: Render/Vercel terminate TLS. The API trusts proxy headers in production
  (`TRUST_PROXY >= 1`) and redirects `X-Forwarded-Proto: http` to HTTPS with `308`.
- **Cookies**: `httpOnly`, `secure` (prod), `sameSite` configurable (`lax|strict|none`, default
  `lax`; `none` requires secure), `path: '/api/v1/auth'`, optional configured domain. Cross-site
  Vercel ↔ Render deployments require `COOKIE_SAME_SITE=none`.

---

## 6. Rate limiting & abuse protection

| Scope | Limit (default / 15 min) | Key |
|-------|--------------------------|-----|
| `/auth/login` IP | 10 | hashed IP |
| `/auth/login` identity | 5 | hashed normalized email |
| `/auth/register` IP | 5 | hashed IP |
| `/auth/register` identity | 3 | hashed normalized email |
| `/auth/refresh` and `/auth/logout` | 30 | hashed IP |
| `/auth/verify-email`, `/auth/resend-verification`, `/auth/forgot-password` IP | 10 | hashed IP |
| Same three email endpoints, identity | 5 | hashed normalized email |
| `/auth/reset-password` | 10 | hashed IP |
| `/enquiries` (public POST) | 3 / hour (planned) | IP; plus honeypot + minimum form dwell time |
| `/attendance/qr` | 60 / 1 min | user |
| `/attendance/check-in`, `/attendance/check-out`, `/attendance/scan` and `/attendance/manual` | 30 / 1 min | user |
| `/uploads/*` | 60 / hour (planned) | user |
| `/payments/orders` | 10 / 10 min (planned) | user |
| Global API | 300 / 15 min (planned) | IP |
| Chat messages (REST + socket) | `RATE_LIMIT_CHAT_MESSAGE_MAX` (default 30) / `RATE_LIMIT_CHAT_WINDOW_MINUTES` (default 1) | user |
| Chat typing events (`typing:start` and `typing:stop`, socket) | `RATE_LIMIT_CHAT_TYPING_MAX` (default 60) / chat window | user |
| Chat room join/leave and read receipts (socket) | `RATE_LIMIT_CHAT_EVENT_MAX` (default 120) / chat window | user |

Implementation: auth routes use a custom bounded in-memory LRU store, one per limiter. Keys are
SHA-256 hashes of the IP or normalized email, so raw identifiers are not retained. When a store
reaches `RATE_LIMIT_MAX_KEYS`, expired entries are purged first and the least-recently-seen key is
evicted, which bounds memory under attacker-controlled identifiers. Responses expose
`RateLimit-*` headers; rejected requests include `Retry-After`. This is a single-instance design;
Redis-backed limiting is required before horizontal scaling. `RATE_LIMIT_AUTH_MAX` remains as the
legacy generic limiter default and is overridden by a high value in unrelated auth tests. OTP-send
cooldowns and attempt caps are additionally enforced by querying `OtpRecord` so a restart does not
reset them.
---

## 7. OTP & password-reset flows

| Control | Implementation |
|---------|----------------|
| Code generation | `crypto.randomInt(100000, 999999)` (CSPRNG) — never `Math.random()` |
| Code storage | HMAC-SHA256 with a server secret in `OtpRecord.codeHash`; the plaintext never persists |
| Expiry | 10 minutes (OTP), configurable reset link (30 minutes by default) |
| Attempts | Max 5; each failure increments `attempts`; on lock the record is invalidated |
| Single use | `consumedAt` set on success; consumed codes cannot be replayed |
| Re-issue | Issuing a new code invalidates any previous unconsumed code for the same identifier+purpose, after a resend cooldown |
| Enumeration | `/forgot-password` and `/resend-verification` return neutral `202` responses regardless of account state |
| User activation | Registration creates an unverified member; verification sets `isEmailVerified` and the user signs in separately |
| Brute-force | Per-IP HTTP limiter plus the stored attempt cap and resend cooldown |

---

## 8. Payment security

- Razorpay **secret key is server-only**; only `key_id` is sent to the browser.
- Signature verification uses `crypto.timingSafeEqual` to avoid timing leaks.
- Amount and currency are confirmed against the **server-side** subscription record — the amount
  in the client callback is never trusted.
- The server independently fetches the payment from Razorpay before granting access.
- Webhook bodies are verified against the **raw** request bytes (`express.raw` on that route
  only) — JSON re-serialisation would break the HMAC.
- `Idempotency-Key` prevents duplicate orders; unique `razorpayOrderId` / `razorpayPaymentId`
  indexes prevent duplicate payment records.
- Payment serializers omit the checkout signature, provider notes and idempotency key.
- Webhook events are stored by an event id derived only from the signed body (payload event id,
  payload id, or body hash), so unsigned headers cannot influence replay protection; invalid
  signatures are rejected before any state change.
- The webhook route is hardened against floods: a per-IP bounded rate limiter, a raw-body size cap
  (oversize → `413 PAYLOAD_TOO_LARGE`), and a bounded cap on how many invalid-signature audit entries
  are written per caller per minute (so attacker-controlled traffic cannot grow storage without
  bound). Invalid-signature audit records are written with the event name in metadata only — never
  as `entityId` (which is an ObjectId).
- Captured-but-unapplicable payments are preserved as `reconciliation_required` and resolved by
  admins through the audited reconciliation workflow; no refund or capture is issued automatically.
- Refunds are **not implemented**; the design remains admin-only, amount-capped and audit-logged.
- The amount is computed on the server from the subscription snapshot; the client never sends an
  amount.

---

## 9. Socket.IO security

- Handshake token is verified before any event is processed; unauthenticated sockets are rejected.
  Verification loads the user, checks `isActive` and rejects tokens issued before
  `passwordChangedAt`.
- `socket.data.auth` contains `{userId, role, issuedAt, expiresAt}` derived from the token lookup;
  sender identity is never taken from event payloads. Sensitive events recheck expiry, active status,
  role and password changes against the database and disconnect stale sessions.
- Only `user:{userId}` and `conversation:{conversationId}` rooms exist. A client-requested
  conversation id is checked against the assignment on every join, leave, send, read and typing
  event. Archived conversations permit history reads but reject all writes; admins are not chat
  participants. `conversation:updated` excludes `unreadCount`, which is emitted only to its owner.
- Messages are persisted through the same service as REST before `message:new` is broadcast.
- Notifications are persisted with a per-user `dedupeKey` and emitted only to the owner's personal
  room; mail delivery failures are logged without message content and never fail the workflow.
- Message bodies are bounded to 2000 characters, rendered as text by the UI and covered by REST and
  socket rate limits. `typing:start` and `typing:stop` are both rate-limited and typing state
  auto-expires after 5 seconds. Client reconnect refreshes authentication without leaking socket
  refcounts, and failed token refresh notifies both SPAs to clear the authenticated UI state.
- Payloads are Zod-validated on the server; acknowledgement errors and `socket:error` expose codes
  and safe messages only.
- `cors` on the Socket.IO server uses the same origin allow-list as Express, and the transport path
  is configurable via `SOCKET_PATH`.

---

## 10. Secrets management

- All secrets live in environment variables, never in source.
- `.gitignore` blocks `.env`, `.env.*` (except `.env.example`), and `*.pem`, `*.key`.
- Each app has a committed `.env.example` listing **variable names and descriptions only**, with
  empty or clearly-fake placeholder values.
- CI runs `gitleaks` on the full repository history and fails on a tracked `.env` file. There is no
  pre-commit hook configured in this repository.
- **Rotation policy:** rotate JWT signing, refresh, OTP hash and Razorpay secrets in the platform
  dashboards. Zero-downtime multi-key JWT rotation is not implemented.
- Access to production secrets is limited to the Render/Vercel/Atlas/Brevo/Razorpay dashboard members.
  Production secrets are not stored in GitHub Actions.
- Server code avoids logging raw secret values; MongoDB connection errors are redacted. There is no
  structured logger with generic key redaction in this build, so do not add secret-bearing console
  logs.
- Development uses separate credentials from production (separate Atlas cluster, separate
  Brevo/Razorpay/Cloudinary accounts or clearly-labelled sub-accounts).

---

## 11. Logging, error handling & audit

- Centralised error handler: known `AppError` types → structured JSON response; unknown errors →
  `500 INTERNAL_ERROR` with a `requestId` and **no stack trace in the response**.
- `SIGTERM`/`SIGINT` trigger graceful shutdown. Process-wide `uncaughtException`/
  `unhandledRejection` handlers are not configured in this build.
- Every request carries a `requestId`. A caller-supplied `X-Request-Id` is accepted only when it
  matches `^[A-Za-z0-9._:-]{8,128}$`; otherwise a UUID is generated. The value is echoed in the
  response header and attached to audit records for correlation.
- `AuditLog` currently records authentication events: registration, successful/failed login,
  account lockout, email verification, verification resend, password-reset request/completion,
  logout, logout-all, refresh failure and refresh-token reuse detection. Catalogue/member,
  subscription/payment, attendance and training mutations also write events. Training actions are
  `trainer.availability_updated`, `training.assignment_created`, `training.assignment_ended`,
  `training.session_requested`, `training.session_created`, `training.session_confirmed`,
  `training.session_cancelled`, `training.session_completed`, `training.session_missed` and
  `training.session_rescheduled`; reschedule records retain previous/new slot metadata without
  secrets. Analytics CSV downloads write `report.exported` with the export kind, resolved range,
  branch and row count in metadata; no `entityId` is used because that field is an ObjectId.
  Remaining business-domain events (refunds, plan price changes, role changes, settings changes,
  bulk operations) remain planned with their modules.
- Audit records store hashed network identifiers, a bounded user agent, the request ID and
  non-secret metadata. Passwords, OTPs, access tokens, refresh tokens and reset tokens are never
  written. Audit-write failures are logged and swallowed so authentication is not made unavailable
  by an audit-store outage.
- Audit records are never exposed to members or trainers.

---

## 12. Dependency & supply-chain hygiene

- Exact versions pinned in `package.json` (no `^` for critical server packages) until the first
  release; range pins afterwards with a weekly `npm audit` check.
- `npm audit --audit-level=high` runs in CI; a high/critical finding blocks the merge.
- `npm ci` (not `npm install`) in CI and on Render for reproducible installs.
- Renovate/Dependabot for automated patch PRs (optional).

---

## 13. Security verification plan

Each control must have evidence before it can be called "done". Required evidence:

| Control | Verification method |
|---------|--------------------|
| bcrypt hashing | Unit test asserting the hash is not the plaintext, matches `/^\$2[aby]\$/`, and verifies correctly |
| Role enforcement | Integration test matrix hitting every protected route with `member` / `trainer` / `admin` / anonymous tokens, asserting `401/403` vs `2xx` |
| Branch scoping | Integration test asserting a trainer cannot read a member from a non-assigned branch |
| Training authorization | `training.integration.test.ts` asserts members are forbidden from availability writes and that trainers are limited to their own profile/schedule |
| Training slot integrity | Integration test rejecting overlapping slots and asserting reschedule history plus `training.session_rescheduled` audit |
| Validation | Integration test posting `{"email": {"$ne": null}}` and extra fields, asserting `400`; middleware tests cover `$`, dotted and prototype keys and depth limits |
| Request IDs | Middleware test accepting a safe caller ID, replacing an unsafe one, and echoing `X-Request-Id` |
| Rate limiting | Middleware tests assert `429`, the error envelope, `Retry-After`, and bounded-store eviction; auth integration tests run with high thresholds |
| Auth audit trail | Integration test asserting success/failure/reuse events, correlation metadata, and absence of secrets |
| OTP single-use | Integration test consuming an OTP twice, asserting the second attempt fails |
| Payment verification | Unit test with known HMAC vectors + a negative test with a tampered signature |
| Analytics authorization | Integration test asserting non-admin tokens receive `403` for every `/api/v1/analytics/*` route |
| CSV injection & exports | Integration test asserting headers, escaped rows, formula-prefix neutralisation, bounded rows and `report.exported` audit metadata |
| Attendance dedupe | Integration tests double-scanning, exhausting the daily limit, rotating/revoking tokens and asserting one row plus `409` responses |
| Socket authorization | Integration test connecting without a token, and attempting to join a foreign room |
| CORS | Integration test asserting a disallowed origin receives no `Access-Control-Allow-Origin` |
| Secret leakage | CI `gitleaks` history scan + tracked-`.env` guard + manual review of `.env.example` and built assets |

---

## 14. Out-of-scope security items (recorded for later)

- MFA/TOTP for admins (nice-to-have after v1).
- IP allow-listing or VPN for the admin app.
- WAF / DDoS protection beyond platform defaults (Cloudflare in front of Vercel/Render).
- Field-level encryption for medical notes (at-rest encryption by Atlas is sufficient for v1).
- SOC2/ISO compliance — out of scope for a single-gym product.
