# 06 — Security Strategy

> **Implementation status: no control described here has been implemented or tested yet.**
> This is the design of record. Each control lists how it will be *verified*, so that "done"
> is never claimed without evidence.

---

## 1. Threat model (abridged)

| # | Threat | Primary control |
|---|--------|-----------------|
| T1 | Credential stuffing / brute force | Rate limiting, account lockout, generic error messages |
| T2 | Password database leak | bcrypt hashing (cost 12), `select:false` on `passwordHash` |
| T3 | Broken object-level authorization (IDOR) | Service-layer ownership + branch-scope checks on every resource read/write |
| T4 | Privilege escalation via mass assignment | Explicit allow-lists per role; `role` writable only by admin |
| T5 | NoSQL injection (`$ne`, `$gt` operators in payloads) | Schema validation (Zod, strict) + `express-mongo-sanitize` + Mongoose `sanitizeFilter` |
| T6 | XSS | React escaping by default, no `dangerouslySetInnerHTML`, CSP via Helmet, sanitised markdown for policy text |
| T7 | CSRF on cookie-authenticated refresh | `SameSite=Strict` + path-scoped cookie + double-submit CSRF token on state-changing refresh/logout calls |
| T8 | JWT theft/forgery | Short TTL, `issuer`/`audience` checks, `passwordChangedAt` invalidation, secret rotation support via key ids |
| T9 | Forged payment success | Server-side HMAC signature verification + Razorpay API confirmation + amount/currency checks |
| T10 | Duplicate/forged attendance | Short-lived single-use hashed tokens + unique index + transaction |
| T11 | Socket.IO impersonation | Handshake JWT verification + server-side room authorization |
| T12 | File upload abuse | MIME + size + extension validation; Cloudinary-side resource-type limits |
| T13 | Secret leakage via repo | `.gitignore` + pre-commit secret scan + CI secret scan + documented `.env.example` |
| T14 | Enumeration via auth endpoints | Uniform responses and timing for unknown vs known accounts |
| T15 | Mass assignment / over-posting on profile update | Zod schemas with `.strict()` and per-role field allow-lists |
| T16 | Open redirect | No redirect parameters accepted from the client; callback URLs are server-configured only |
| T17 | CSV injection in exports | Sanitise cells beginning with `= + - @` |
| T18 | Denial of service via expensive queries | Query timeouts, pagination caps, rate limits, index coverage |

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
| OTP | 10 min | user-entered | `OtpRecord.codeHash` | 6 digits, hashed, max 5 attempts |
| Password reset | 30 min | link token | `OtpRecord` (`purpose=reset_password`) or a dedicated record | Single use |
| QR token | 60 sec | rendered as QR | `QrToken.tokenHash` | Single use, invalidated on re-issue |
| Chat socket token | 5 min | memory | not stored | Narrow audience: chat only |

### 2.3 Login abuse controls

- Per-IP rate limit on `/auth/login`: 10 attempts / 15 min.
- Per-account lockout after **5** consecutive failures → locked for 15 minutes
  (`User.failedLoginAttempts`, `User.lockedUntil`).
- All login failures return the identical message: `INVALID_CREDENTIALS`.
- Successful login resets the failure counter and updates `lastLoginAt`.
- An audit entry is written for lockouts.

### 2.4 Session management

- "Log out all devices" revokes every active refresh token for the user.
- `GET /auth/sessions` lists active sessions (device UA, IP hash, created, last used) so a user
  can revoke an unfamiliar device.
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

### 3.3 Anti-IDOR checklist applied to every list/detail endpoint

- Detail endpoints load the resource **with a scope predicate in the query**, e.g.
  `Member.findOne({ _id: id, branch: { $in: principal.branchIds } })` — a post-fetch check is
  avoided because of TOCTOU races, but a post-fetch check is *also* applied as defence in depth.
- List endpoints never accept a raw filter object from the client; only whitelisted filter keys
  are accepted, and each is validated by Zod.

---

## 4. Input validation & output safety

- **Zod schemas** per endpoint in `server/src/validators/`. Every schema uses `.strict()` so
  unknown keys are rejected (prevents mass assignment).
- Validation middleware runs **before** the controller; errors are returned as `VALIDATION_ERROR`
  with a field-level detail list.
- `express-mongo-sanitize` strips `$` and `.` keys from `req.body`, `req.query`, `req.params`.
- Mongoose `sanitizeFilter: true` (or an equivalent global plugin) prevents operator injection
  through query options.
- `hpp` protects against HTTP parameter pollution (duplicate query keys).
- Body size limited to 1 MB for JSON; uploads handled separately by `multer` with explicit limits.
- Output escaping is React's default; `dangerouslySetInnerHTML` is banned by ESLint
  (`react/no-danger`) so it cannot be introduced casually.
- Markdown rendered from admin-authored policy text is sanitised with a strict allow-list before rendering.

---

## 5. Transport & headers

- **Helmet** with a Content-Security-Policy tuned for Vercel-hosted SPAs calling the API:
  - `default-src 'self'`
  - `script-src 'self'` (Vite build output has no inline scripts except the module preload — verify at build time)
  - `style-src 'self' 'unsafe-inline'` (Tailwind injects a stylesheet; inline styles are permitted for dynamic styles)
  - `img-src 'self' data: blob: https://res.cloudinary.com`
  - `connect-src 'self' https://<api-domain> wss://<api-domain>`
  - `frame-src https://checkout.razorpay.com`
  - `frame-ancestors 'none'`
- **HSTS** enabled in production (`max-age=31536000; includeSubDomains`).
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`.
- **CORS**: an explicit allow-list of origins from `CORS_ORIGINS` (comma-separated). Credentials
  enabled (needed for the refresh cookie). Unknown origins are rejected. The wildcard `*` is
  forbidden when credentials are enabled.
- **TLS**: Render/Vercel terminate TLS; the API redirects `X-Forwarded-Proto: http` to https and
  trusts proxy headers (`app.set('trust proxy', 1)`) so rate limiting sees the real client IP.
- **Cookies**: `httpOnly`, `secure` (prod), `sameSite: 'strict'`, `path: '/api/v1/auth'`.

---

## 6. Rate limiting & abuse protection

| Scope | Limit | Key |
|-------|-------|-----|
| `/auth/login`, `/auth/verify-otp`, `/auth/resend-otp` | 10 / 15 min | IP + email |
| `/auth/forgot-password`, `/auth/reset-password` | 5 / hour | IP + email |
| `/auth/register` | 5 / hour | IP |
| `/enquiries` (public POST) | 3 / hour | IP; plus honeypot + minimum form dwell time |
| `/attendance/qr` | 30 / 10 min | user |
| `/attendance/scan` | 120 / 10 min | user |
| `/uploads/*` | 60 / hour | user |
| `/payments/orders` | 10 / 10 min | user |
| Global API | 300 / 15 min | IP |
| Chat messages (socket) | 20 / 10 s | socket user |

Implementation: `express-rate-limit` with a shared in-memory store for a single instance
(default) and an external store (Redis) only if the service is scaled horizontally.
OTP-send limits are additionally enforced by querying `OtpRecord` so a restart does not reset them.

---

## 7. OTP & password-reset flows

| Control | Implementation |
|---------|----------------|
| Code generation | `crypto.randomInt(100000, 999999)` (CSPRNG) — never `Math.random()` |
| Code storage | Hashed (bcrypt cost 10) in `OtpRecord.codeHash`; the plaintext never persists |
| Expiry | 10 minutes (OTP), 30 minutes (reset link) |
| Attempts | Max 5; each failure increments `attempts`; on lock the record is invalidated |
| Single use | `consumedAt` set on success; consumed codes cannot be replayed |
| Re-issue | Issuing a new code invalidates any previous unconsumed code for the same identifier+purpose |
| Enumeration | `/forgot-password` always returns `202` with a neutral message regardless of whether the account exists |
| User activation | Registration creates the account as `pending_verification`; a verified OTP activates it and issues tokens |
| Brute-force | Per-email and per-IP rate limits plus the attempt cap |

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
- Refunds are admin-only, amount-capped at the captured amount, and audit-logged.
- The amount is computed on the server from the plan price; the client never sends an amount.

---

## 9. Socket.IO security

- Handshake token verified before any event is processed; unauthenticated sockets are disconnected.
- `socket.data.user` is set once at connection and never taken from the client.
- Room joins are performed by the server based on database-derived authorization
  (`ChatRoom.participants`, `TrainerProfile.branches`); a client-requested room id is validated,
  not trusted.
- Messages are persisted before broadcast; the persisted id is what other clients receive.
- Rate limits per socket and per room; oversized payloads are rejected.
- Payloads are schema-validated on the server; the client is never trusted for types.
- `cors` on the Socket.IO server uses the same origin allow-list as Express.

---

## 10. Secrets management

- All secrets live in environment variables, never in source.
- `.gitignore` blocks `.env`, `.env.*` (except `.env.example`), and `*.pem`, `*.key`.
- Each app has a committed `.env.example` listing **variable names and descriptions only**, with
  empty or clearly-fake placeholder values.
- A pre-commit hook (when tooling is added) and a CI step run a secret scan (e.g. `gitleaks`)
  over the repository history and the diff.
- **Rotation policy:** JWT signing secret and Razorpay secret can be rotated; support multiple
  valid JWT keys via a `kid` header + `JWT_KEYS` map to allow zero-downtime rotation.
- Access to production secrets is limited to the Render/Vercel/Atlas dashboard members.
- Secrets are never echoed in logs; the logger redacts keys matching
  `password|token|secret|authorization|apiKey|otp`.
- Development uses separate credentials from production (separate Atlas cluster, separate
  Brevo/Razorpay/Cloudinary accounts or clearly-labelled sub-accounts).

---

## 11. Logging, error handling & audit

- Centralised error handler: known `AppError` types → structured JSON response; unknown errors →
  `500 INTERNAL_ERROR` with a `requestId` and **no stack trace in the response**.
- Unhandled rejections and uncaught exceptions are logged and cause a graceful shutdown.
- Every request carries a `requestId` (header `X-Request-Id`, generated if absent) echoed in
  responses and logs for correlation.
- `AuditLog` records privileged mutations: member status changes, refunds, plan price changes,
  role changes, manual attendance, settings changes, bulk operations.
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

Each control must have evidence before it can be called "done". Planned evidence:

| Control | Verification method |
|---------|--------------------|
| bcrypt hashing | Unit test asserting the hash is not the plaintext, matches `/^\$2[aby]\$/`, and verifies correctly |
| Role enforcement | Integration test matrix hitting every protected route with `member` / `trainer` / `admin` / anonymous tokens, asserting `401/403` vs `2xx` |
| Branch scoping | Integration test asserting a trainer cannot read a member from a non-assigned branch |
| Validation | Integration test posting `{"email": {"$ne": null}}` and extra fields, asserting `400` |
| Rate limiting | Integration test hammering the endpoint and asserting `429` after the threshold |
| OTP single-use | Integration test consuming an OTP twice, asserting the second attempt fails |
| Payment verification | Unit test with known HMAC vectors + a negative test with a tampered signature |
| Attendance dedupe | Integration test double-scanning, asserting one row and a `409` on the second |
| Socket authorization | Integration test connecting without a token, and attempting to join a foreign room |
| CORS | Integration test asserting a disallowed origin receives no `Access-Control-Allow-Origin` |
| Secret leakage | CI secret scan + `git log -p` scan + manual review of `.env.example` |

---

## 14. Out-of-scope security items (recorded for later)

- MFA/TOTP for admins (nice-to-have after v1).
- IP allow-listing or VPN for the admin app.
- WAF / DDoS protection beyond platform defaults (Cloudflare in front of Vercel/Render).
- Field-level encryption for medical notes (at-rest encryption by Atlas is sufficient for v1).
- SOC2/ISO compliance — out of scope for a single-gym product.
