# 10 — Environment Variables

> **No environment file has been created and no value has been set.** This is the reference for
> what will be required. Real values must never be committed, pasted into documentation, or sent
> over chat.

---

## 1. Files that will exist

| File | Committed? | Purpose |
|------|-----------|---------|
| `server/.env.example` | ✅ yes | Names + descriptions, empty/fake placeholders |
| `server/.env` | ❌ never | Local server secrets |
| `server/.env.test` | ❌ never | Test-only values (a fake JWT secret, mock provider modes) |
| `client/.env.example` | ✅ yes | |
| `client/.env` | ❌ never | |
| `admin/.env.example` | ✅ yes | |
| `admin/.env` | ❌ never | |

**Every `.env.example` contains empty values or obvious placeholders** such as
`JWT_SECRET=` / `change-me` / `https://your-app.vercel.app`.

## 2. `server/` variables

### 2.1 Runtime

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `NODE_ENV` | yes | `development` \| `test` \| `production` |
| `PORT` | yes | `5000` (Render injects its own) |
| `APP_NAME` | no | `Jai Hanuman Fitness API` |
| `APP_VERSION` | no | `1.0.0` (shown by `/health`) |
| `API_PREFIX` | no | `/api/v1` |
| `CLIENT_URL` | yes | Comma-separated allowed origins: `https://client.vercel.app,https://admin.vercel.app` |
| `SERVER_URL` | no | Public API base URL, used in emails |
| `TRUST_PROXY` | no | `1` on Render so the real client IP is seen |

### 2.2 Database

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `MONGODB_URI` | yes | `mongodb+srv://<user>:<pass>@<cluster>/<db>?retryWrites=true&w=majority` — **secret** |
| `MONGODB_DB_NAME` | no | `jai_hanuman_fitness` |

### 2.3 Authentication

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `JWT_SECRET` | yes | ≥ 32 random bytes — **secret** |
| `JWT_REFRESH_SECRET` | yes | ≥ 32 random bytes — **secret** (separate from the access secret) |
| `JWT_EXPIRES_IN` | yes | `15m` |
| `JWT_REFRESH_EXPIRES_IN` | yes | `7d` |
| `JWT_ISSUER` | no | `jai-hanuman-fitness` |
| `JWT_AUDIENCE` | no | `jai-hanuman-fitness-app` |
| `BCRYPT_SALT_ROUNDS` | no | `12` |
| `MAX_LOGIN_ATTEMPTS` | no | `5` |
| `LOCKOUT_MINUTES` | no | `15` |

### 2.4 OTP & email (Brevo)

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `MAIL_MODE` | yes | `smtp` \| `api` \| `mock` (`mock` only in test) |
| `BREVO_SMTP_HOST` | yes | `smtp-relay.brevo.com` |
| `BREVO_SMTP_PORT` | yes | `587` |
| `BREVO_SMTP_USER` | yes | The SMTP login (usually the Brevo account email) |
| `BREVO_SMTP_PASS` | yes | The SMTP key — **secret** |
| `BREVO_API_KEY` | no | Required when `MAIL_MODE=api` — **secret** |
| `MAIL_FROM_NAME` | yes | `Jai Hanuman Fitness` |
| `MAIL_FROM_EMAIL` | yes | `noreply@<gym-domain>` (must be verified in Brevo) |
| `MAIL_REPLY_TO` | no | |
| `OTP_LENGTH` | no | `6` |
| `OTP_EXPIRY_MINUTES` | no | `10` |
| `OTP_MAX_ATTEMPTS` | no | `5` |
| `OTP_RESEND_COOLDOWN_MINUTES` | no | `2` |
| `OTP_DEV_ECHO` | yes | `false` everywhere except local/test. **The server refuses to boot with `OTP_DEV_ECHO=true` when `NODE_ENV=production`.** |

### 2.5 Payments (Razorpay — test mode)

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `RAZORPAY_KEY_ID` | yes | Test key id (`rzp_test_...`) — not secret, but kept server-side |
| `RAZORPAY_KEY_SECRET` | yes | Test key secret — **secret** |
| `RAZORPAY_WEBHOOK_SECRET` | yes | Used to verify `x-razorpay-signature` — **secret** |
| `RAZORPAY_MODE` | no | `test` (only `test` is supported in v1) |

### 2.6 Media (Cloudinary)

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `CLOUDINARY_CLOUD_NAME` | yes | |
| `CLOUDINARY_API_KEY` | yes | |
| `CLOUDINARY_API_SECRET` | yes | **secret** |
| `CLOUDINARY_FOLDER` | no | `jai-hanuman-fitness` |
| `CLOUDINARY_MAX_IMAGE_MB` | no | `5` |
| `CLOUDINARY_MAX_VIDEO_MB` | no | `30` |

### 2.7 QR / attendance

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `QR_TOKEN_TTL_SECONDS` | no | `60` |
| `QR_REFRESH_INTERVAL_SECONDS` | no | `45` (the client refresh cadence) |
| `ATTENDANCE_GRACE_HOURS` | no | `2` (check-in allowed this long after expiry) |
| `MAX_CHECKINS_PER_DAY` | no | `1` (confirm with the gym owner — Q-05) |
| `ALLOW_SELF_CHECKIN` | no | `true` \| `false` |

### 2.8 Rate limiting & uploads

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `RATE_LIMIT_GLOBAL_MAX` | no | `300` |
| `RATE_LIMIT_WINDOW_MINUTES` | no | `15` |
| `RATE_LIMIT_AUTH_MAX` | no | `10` |
| `UPLOAD_MAX_MB` | no | `5` |
| `JSON_BODY_LIMIT` | no | `1mb` |

### 2.9 Realtime

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `SOCKET_CORS_ORIGINS` | no | Defaults to `CLIENT_URL` |
| `CHAT_TOKEN_TTL_SECONDS` | no | `300` |
| `SOCKET_PING_INTERVAL_MS` | no | `25000` |
| `SOCKET_PING_TIMEOUT_MS` | no | `20000` |
| `REDIS_URL` | no | Only when scaling Socket.IO beyond one instance (Phase 3) |

### 2.10 Logging & observability

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `LOG_LEVEL` | no | `debug` \| `info` \| `warn` \| `error` (prod: `info`) |
| `LOG_FORMAT` | no | `json` (prod) \| `pretty` (dev) |
| `SENTRY_DSN` | no | Optional, later phase |

### 2.11 Cron / jobs

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `ENABLE_JOBS` | no | `true` in prod (renewal reminders, expiry marking) |
| `EXPIRY_REMINDER_DAYS` | no | `7` |
| `CRON_SCHEDULE` | no | `0 6 * * *` (06:00 IST daily) |

## 3. `client/` variables (Vite — all public)

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `VITE_API_BASE_URL` | yes | `https://api.jaihanumanfitness.com/api/v1` |
| `VITE_SOCKET_URL` | yes | `https://api.jaihanumanfitness.com` |
| `VITE_APP_NAME` | yes | `Jai Hanuman Fitness` |
| `VITE_ENABLE_MOCKS` | no | `false` in prod — enables fixture data for UI work |
| `VITE_GA_ID` | no | Optional analytics |
| `VITE_CONTACT_WHATSAPP` | no | Public contact number |
| `VITE_MAP_EMBED_URL` | no | Public map embed |
| `VITE_RAZORPAY_CHECKOUT_STYLE` | no | Optional Razorpay checkout options object |

## 4. `admin/` variables (Vite — all public)

| Variable | Required | Example / Notes |
|----------|:---:|-----------------|
| `VITE_API_BASE_URL` | yes | Same API base URL |
| `VITE_SOCKET_URL` | yes | Same Socket.IO URL |
| `VITE_APP_NAME` | yes | `Jai Hanuman Fitness Admin` |
| `VITE_ENABLE_MOCKS` | no | `false` in prod |
| `VITE_SESSION_TIMEOUT_MINUTES` | no | `30` (idle logout) |

## 5. Critical rules

1. **Never commit a `.env` file.** `.gitignore` covers `.env` and `.env.*`, with `!.env.example`.
2. **`VITE_` variables are public.** Anything prefixed `VITE_` is inlined into the browser bundle.
   No secret may ever use that prefix.
3. **Rotate, don't reuse.** Each environment (local / staging / production) has its own values.
4. **Never paste secrets into a chat, ticket, screenshot, or doc.** This document lists *names*
   only — values are entered directly into the platform's secret store.
5. **Server startup validates the environment.** `server/src/config/env.ts` uses a Zod schema
   to fail fast with a clear message listing the *names* of the missing variables.
6. **Production guard rails.** The server refuses to start if:
   - `NODE_ENV=production` and any secret is missing or equals a known placeholder value;
   - `NODE_ENV=production` and `OTP_DEV_ECHO=true`;
   - `NODE_ENV=production` and `RAZORPAY_KEY_ID` does not start with `rzp_test_` (v1 is test-mode only);
   - `NODE_ENV=production` and `CLIENT_URL` contains `*`.
7. **`.env.example` files must contain no real values.** A CI check compares each `.env.example`
   against the required variable list and fails if a value looks like a real secret.
