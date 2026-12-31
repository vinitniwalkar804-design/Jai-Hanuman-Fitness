# 10 — Environment Variables

> **No real secret is committed.** Each package ships a `.env.example`; local `.env` files are
> git-ignored. Razorpay is optional locally: leave the keys empty and checkout stays disabled (503).
> Real values must never be committed, pasted into documentation, or sent over chat.

---

## 1. Files that will exist

| File | Committed? | Purpose |
|------|-----------|---------|
| `server/.env.example` | ✅ yes | Names + descriptions, empty/fake placeholders |
| `server/.env` | ❌ never | Local server secrets |
| `client/.env.example` | ✅ yes | Public Vite variable names |
| `client/.env` | ❌ never | Local client values |
| `admin/.env.example` | ✅ yes | Public Vite variable names |
| `admin/.env` | ❌ never | Local admin values |

**Every `.env.example` contains empty values or obvious placeholders** such as `JWT_SECRET=` or
localhost URLs.

## 2. `server/` variables

### 2.1 Runtime

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `NODE_ENV` | yes | `development` \| `test` \| `production` |
| `PORT` | yes in prod | Render injects its own `PORT`; local default is `5000` |
| `APP_NAME` | no | `Jai Hanuman Fitness API` |
| `APP_VERSION` | no | Shown by `/api/v1/health` |
| `CORS_ORIGINS` | yes in prod | Exact HTTPS origins, comma-separated; wildcard and localhost are rejected in production |
| `SOCKET_PATH` | no | `/socket.io`; browser clients must use the same `VITE_SOCKET_PATH` |
| `TRUST_PROXY` | yes in prod | `1` on Render so rate limiting and TLS redirect see the real client IP |

### 2.2 Database

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `MONGODB_URI` | yes in prod | `mongodb+srv://<user>:<pass>@<cluster>/<db>?retryWrites=true&w=majority` — **secret** |
| `MONGODB_DB_NAME` | no | Overrides the database name embedded in the URI |
| `MONGODB_SERVER_SELECTION_TIMEOUT_MS` | no | `10000` — fails clearly instead of hanging when MongoDB is unreachable |

Tests use an isolated `mongodb-memory-server` instance and never read `MONGODB_URI`.

### 2.3 Authentication and cookies

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `JWT_SECRET` | yes in prod | Access-token signing secret, ≥ 32 random chars — **secret** |
| `JWT_REFRESH_SECRET` | yes in prod | Distinct random secret, ≥ 32 chars — **secret** |
| `JWT_EXPIRES_IN` | no | `15m` |
| `JWT_REFRESH_EXPIRES_IN` | no | `7d`; refresh tokens are opaque, not JWTs |
| `JWT_ISSUER` | no | `jai-hanuman-fitness` |
| `JWT_AUDIENCE` | no | `jai-hanuman-fitness-app` |
| `BCRYPT_SALT_ROUNDS` | no | `12`; production requires ≥ 10 |
| `MAX_LOGIN_ATTEMPTS` | no | `5` |
| `LOCKOUT_MINUTES` | no | `15` |
| `REFRESH_COOKIE_NAME` | no | `jhf_refresh_token` |
| `REFRESH_COOKIE_PATH` | no | `/api/v1/auth` |
| `COOKIE_SECURE` | yes in prod | Must be `true` in production |
| `COOKIE_SAME_SITE` | no | Use `none` with `COOKIE_SECURE=true` for cross-site Vercel ↔ Render deployments; `lax` is the local default |
| `COOKIE_DOMAIN` | no | Empty by default; set only for a shared parent domain |

In development/test, missing JWT secrets are replaced with random process-local values so the server
starts without a hardcoded fallback. Production refuses to boot without strong, distinct secrets.

### 2.4 OTP, password reset & email (Brevo)

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `MAIL_MODE` | yes in prod | `mock` \| `brevo`; production requires `brevo` |
| `BREVO_API_KEY` | yes in prod | Brevo transactional API key — **secret** |
| `BREVO_API_URL` | yes in prod | HTTPS Brevo endpoint, e.g. `https://api.brevo.com/v3/smtp/email` |
| `MAIL_FROM_NAME` | no | `Jai Hanuman Fitness` |
| `MAIL_FROM_EMAIL` | yes in prod | Verified Brevo sender; `@example.com` is rejected |
| `OTP_LENGTH` | no | `6` (6–8) |
| `OTP_EXPIRY_MINUTES` | no | `10` |
| `OTP_MAX_ATTEMPTS` | no | `5` |
| `OTP_RESEND_COOLDOWN_SECONDS` | no | `60` (minimum 10) |
| `OTP_HASH_SECRET` | yes in prod | Distinct random secret, ≥ 32 chars — **secret** |
| `OTP_DEV_ECHO` | no | `false`; the server refuses to boot with `true` in production |
| `PASSWORD_RESET_TOKEN_TTL_MINUTES` | no | `30` |
| `PASSWORD_RESET_URL_BASE` | yes in prod | HTTPS URL on the real client domain, e.g. `https://<client-domain>/reset-password` |

`mock` keeps messages in an in-memory outbox for tests and local development. `brevo` calls the
transactional email HTTP API; no SMTP credentials or `nodemailer` dependency are used.

### 2.5 Payments (Razorpay — test mode)

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `RAZORPAY_MODE` | yes in prod | Must be `test`; live mode is not authorized in this build |
| `RAZORPAY_KEY_ID` | no | Test key id (`rzp_test_...`); required to enable checkout |
| `RAZORPAY_KEY_SECRET` | no | Test key secret — **secret**; required with the key id |
| `RAZORPAY_WEBHOOK_SECRET` | no | Verifies `x-razorpay-signature` over the raw body — **secret** |
| `WEBHOOK_MAX_BODY_BYTES` | no | `1000000`; raw-body cap for the webhook route |
| `WEBHOOK_INVALID_AUDIT_MAX` | no | `10`; max invalid-signature audit entries per caller per minute |
| `RECONCILIATION_BATCH_LIMIT` | no | `100`; max records processed per reconciliation run |

Leaving the Razorpay keys empty is valid: payment order creation returns `PAYMENT_NOT_CONFIGURED`
(503) and the rest of the app continues to run. The webhook endpoint is
`POST /api/v1/webhooks/razorpay`; configure `payment.captured`, `order.paid`, and `payment.failed`.
Refund events are not processed.

### 2.6 Media (Cloudinary — planned, not implemented)

No upload routes, Cloudinary client, or image/video processing exist in this build. The following
names are reserved for a later phase and are **not read** by the current server:

`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER`,
`CLOUDINARY_MAX_IMAGE_MB`, `CLOUDINARY_MAX_VIDEO_MB`.

Do not configure Cloudinary credentials for this deployment.

### 2.7 QR / attendance

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `QR_TOKEN_TTL_SECONDS` | no | `60` (15–3600); only a SHA-256 digest is stored |
| `ATTENDANCE_GRACE_HOURS` | no | `2` |
| `MAX_CHECKINS_PER_DAY` | no | `1` |
| `ALLOW_SELF_CHECKIN` | no | `true` \| `false` |
| `RATE_LIMIT_QR_MAX` | no | `60` for QR issue/regenerate/revoke |
| `RATE_LIMIT_QR_WINDOW_MINUTES` | no | `1` |
| `RATE_LIMIT_CHECKIN_MAX` | no | `30` for check-in/check-out/scan/manual |
| `RATE_LIMIT_CHECKIN_WINDOW_MINUTES` | no | `1` |

### 2.8 Rate limiting

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `RATE_LIMIT_AUTH_WINDOW_MINUTES` | no | `15`; window for every auth limiter |
| `RATE_LIMIT_MAX_KEYS` | no | `10000` keys per limiter store |
| `RATE_LIMIT_LOGIN_MAX` | no | `10` per IP |
| `RATE_LIMIT_LOGIN_IDENTITY_MAX` | no | `5` per normalized email |
| `RATE_LIMIT_REGISTER_MAX` | no | `5` per IP |
| `RATE_LIMIT_REGISTER_IDENTITY_MAX` | no | `3` per normalized email |
| `RATE_LIMIT_REFRESH_MAX` | no | `30` per IP for refresh and logout |
| `RATE_LIMIT_EMAIL_MAX` | no | `10` per IP |
| `RATE_LIMIT_EMAIL_IDENTITY_MAX` | no | `5` per normalized email |
| `RATE_LIMIT_PASSWORD_RESET_MAX` | no | `10` per IP |
| `RATE_LIMIT_WEBHOOK_MAX` | no | `120` per IP |
| `RATE_LIMIT_WEBHOOK_WINDOW_MINUTES` | no | `1` |
| `RATE_LIMIT_CHECKIN_MAX` / `RATE_LIMIT_QR_MAX` | no | See §2.7 |
| `RATE_LIMIT_CHAT_MESSAGE_MAX` | no | `30` REST/socket messages per user |
| `RATE_LIMIT_CHAT_TYPING_MAX` | no | `60` socket typing events per user |
| `RATE_LIMIT_CHAT_EVENT_MAX` | no | `120` socket room/read events per user |
| `RATE_LIMIT_CHAT_WINDOW_MINUTES` | no | `1` |

Auth limiter keys are SHA-256 hashes; raw IPs and emails are not retained. The store is bounded and
process-local. Keep one server instance; Redis-backed limiting is required before horizontal
scaling.

### 2.9 Logging & scheduled jobs

The current server uses `console.log`/`console.error` only. `LOG_LEVEL`, `LOG_FORMAT`,
`SENTRY_DSN`, `ENABLE_JOBS`, `EXPIRY_REMINDER_DAYS`, and `CRON_SCHEDULE` are **not read** and must not
be treated as configured controls. Redis is also future-only (`REDIS_URL` is not read).

## 3. `client/` variables (Vite — all public)

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `VITE_API_BASE_URL` | yes | `https://<api-domain>/api/v1` |
| `VITE_SOCKET_URL` | yes | `https://<api-domain>` |
| `VITE_SOCKET_PATH` | no | `/socket.io`; must match the server's `SOCKET_PATH` |
| `VITE_APP_NAME` | yes | `Jai Hanuman Fitness` |
| `VITE_ENABLE_MOCKS` | no | `false` in prod |

## 4. `admin/` variables (Vite — all public)

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `VITE_API_BASE_URL` | yes | Same API base URL |
| `VITE_SOCKET_URL` | yes | Same Socket.IO URL |
| `VITE_SOCKET_PATH` | no | `/socket.io`; must match the server's `SOCKET_PATH` |
| `VITE_APP_NAME` | yes | `Jai Hanuman Fitness Admin` |
| `VITE_ENABLE_MOCKS` | no | `false` in prod |

## 5. Critical rules

1. **Never commit a `.env` file.** `.gitignore` covers `.env` and `.env.*`, with `!.env.example`.
2. **`VITE_` variables are public.** Anything prefixed `VITE_` is inlined into the browser bundle.
   No secret may ever use that prefix.
3. **Rotate, don't reuse.** Each environment (local / staging / production) has its own values.
4. **Never paste secrets into a chat, ticket, screenshot, or doc.** This document lists *names*
   only — values are entered directly into the platform's secret store.
5. **Server startup validates the environment.** `server/src/config/env.ts` uses a Zod schema and
   fails fast with a clear message listing the invalid variable names.
6. **Production guard rails.** The server refuses to start if:
   - `MONGODB_URI` is missing or `TRUST_PROXY` is not at least 1;
   - `CORS_ORIGINS` is empty, wildcarded, localhost, non-HTTPS, or not an exact origin;
   - `JWT_SECRET` / `JWT_REFRESH_SECRET` / `OTP_HASH_SECRET` are short, placeholder-like, or not
     distinct;
   - `BCRYPT_SALT_ROUNDS < 10`, `COOKIE_SECURE=false`, or `OTP_DEV_ECHO=true`;
   - `MAIL_MODE` is not `brevo`, `BREVO_API_KEY` is missing, or the Brevo URL/sender is invalid;
   - `PASSWORD_RESET_URL_BASE` is not HTTPS on a non-local host;
   - `RAZORPAY_MODE` is anything other than `test`.
7. **`.env.example` files must contain no real values.** CI only guards against tracked `.env`
   files; manual review and the built-asset scan are still required.
