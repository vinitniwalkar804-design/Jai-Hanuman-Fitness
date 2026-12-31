# 08 — Deployment Plan

> **Implementation status: nothing has been deployed.** No account has been created, no environment
> variable has been set, and no hosted build has been produced. Local builds and tests pass, and the
> repository contains the Vercel SPA configurations. This is the target-state plan plus local
> readiness runbook; it is not evidence of a live deployment.

---

## 1. Target topology

```
┌────────────────────┐        ┌────────────────────┐
│  Vercel            │        │  Vercel            │
│  client (public    │        │  admin (admin      │
│  + member app)     │        │  + trainer app)    │
│  *.vercel.app      │        │  *.vercel.app      │
└─────────┬──────────┘        └─────────┬──────────┘
          │  HTTPS (REST)                │  HTTPS (REST) + WSS
          └───────────────┬──────────────┘
                          ▼
              ┌───────────────────────────┐
              │  Render Web Service       │
              │  server/ (Express + IO)   │
              │  <api-domain>             │
              └─────────────┬─────────────┘
                            │  Mongoose (TLS, SRV)
                            ▼
              ┌───────────────────────────┐
              │  MongoDB Atlas             │
              │  M0 free → M10 shared     │
              └───────────────────────────┘
```

| Environment | Purpose | Hosting | DB |
|-------------|---------|---------|----|
| **Local** | Development | Node + Vite dev servers on localhost | `mongodb-memory-server` or an Atlas dev cluster |
| **Staging** | Pre-release verification | Vercel preview + Render preview/staging service | Atlas `jai_hanuman_fitness_dev` |
| **Production** | Live | Vercel Production + Render Production | Atlas `jai_hanuman_fitness` |

Each environment has its **own** set of provider credentials (Brevo and Razorpay test keys).
Cloudinary is planned but not implemented in this build, so no Cloudinary credentials are needed.
Never mix test and live credentials.

---

## 2. Vercel — `client/` and `admin/`

### 2.1 Project setup

1. Import the Git repository into Vercel after the intended source is committed and pushed; Vercel
   builds the committed Git state, not an uncommitted working tree.
2. Create **two separate projects** from the same repo:
   - Project A → **Root Directory: `client/`**
   - Project B → **Root Directory: `admin/`**
3. Framework preset: **Vite**. Build command `npm run build`, output directory `dist`.
4. Install command: `npm ci` (each package has a committed lockfile).
5. Add environment variables per project before building (see §5); `VITE_*` values are inlined at
   build time.
6. Set the production branch to `main`; previews deploy from other branches automatically when that
   Git integration is enabled.

### 2.2 SPA routing rewrite

Deep links (e.g. `/membership/plan`, `/admin/members`) must not 404 on refresh. `client/vercel.json`
and `admin/vercel.json` are included with the SPA rewrite and baseline security headers. Verify they
are present in the committed Git state before deploying.

### 2.3 Vercel configuration items

| Setting | Value |
|---------|-------|
| Node version | 20.19+ / 24 (CI uses 24; `engines` requires >= 20.19.0) |
| Build command | `npm run build` |
| Output directory | `dist` |
| Install command | `npm ci` (each package has a committed lockfile) |
| Environment variables | `VITE_API_BASE_URL`, `VITE_APP_NAME`, `VITE_SOCKET_URL`, `VITE_SOCKET_PATH`, `VITE_ENABLE_MOCKS` (false in prod) |
| Headers | Configured in `vercel.json`: HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` |
| Regions | Closest to the gym (`ap-south-1` / Mumbai if available) — optional for Vercel static |

### 2.4 Environment variable exposure warning

Vite inlines `VITE_*` variables **into the JavaScript bundle** at build time. Therefore:

- Only `VITE_API_BASE_URL`, `VITE_SOCKET_URL`, `VITE_SOCKET_PATH`, `VITE_APP_NAME`, and
  `VITE_ENABLE_MOCKS` may use the `VITE_` prefix.
- **Never** name a secret `VITE_*`. Any secret accidentally prefixed with `VITE_` becomes
  publicly visible in the deployed bundle. CI does not currently scan built `dist/` output, so run
  the local built-asset scan in §6 before release and review every `VITE_*` value manually.

---

## 3. Render — `server/`

### 3.1 Service configuration

| Setting | Value |
|---------|-------|
| Service type | Web Service |
| Repo | Same Git repository |
| Root directory | `server` |
| Runtime | Node 20.19+ / 24 (pin the Render Node version; CI uses 24) |
| Build command | `npm ci && npm run build` |
| Start command | `npm start` (`node dist/index.js`) |
| Health check path | `/api/v1/health` (liveness only; do not use `/health/ready` for restarts) |
| Instance type | Starter (512 MB) initially; upgrade when memory pressure is observed |
| Region | Closest to the gym (Singapore / Mumbai) |
| Auto-deploy | Yes on `main` (production); No / manual for `dev` (staging) |

### 3.2 Socket.IO on Render

- Render's default web service has **one** instance → Socket.IO works out of the box.
- The service must **not** sleep or scale to zero instances, otherwise live connections drop.
- Scaling to multiple instances requires a shared adapter (Redis) and a shared rate-limit store;
  neither is implemented, so keep one instance.
- `/api/v1/health` is the Render liveness check. `/api/v1/health/ready` verifies MongoDB and is for
  smoke checks/observability; a transient database outage should not trigger container restarts.

### 3.3 Graceful shutdown

`server/src/index.ts` handles `SIGTERM`/`SIGINT`:

1. Socket.IO `close()` stops the attached HTTP server and disconnects clients.
2. The Mongoose connection is closed.
3. A 10-second force-exit timer guards Render's kill window.

A custom Socket.IO shutdown reason is not implemented in this build.

### 3.4 Atlas connectivity

Render egress IPs are not fixed on all plans. Options:

- **Recommended (free/simple):** allow access from `0.0.0.0/0` **and** enable Atlas "Allow access
  from any IP" only for the free M0 tier, relying on strong credentials + rate limiting.
  ⚠️ This weakens the network boundary.
- **Better:** use a Render **static outbound IP** (available on paid plans) and allow-list it in
  Atlas IP Access List.
- **Best for production:** deploy the API to a private Render Private Service with a static
  egress IP and keep the Atlas IP allow-list restricted to that IP.

This is an explicit risk item — see `13-risks-and-open-questions.md` (R-09).

### 3.5 Deployment order (to avoid a broken client)

1. Confirm the intended source is committed and pushed to the deployment branch.
2. Deploy `server/` (backward-compatible API only).
3. Run smoke tests against the production API health + a public endpoint.
4. Deploy `admin/`.
5. Deploy `client/`.
6. Trigger a data migration/sync job if required.

---

## 4. MongoDB Atlas

| Item | Plan |
|------|------|
| Cluster | Free **M0** for development; **M10 Shared** for production (no downtime, backups, alerting) |
| Region | Same region as the Render service |
| Database access | Username/password in `MONGODB_URI`; stored in Render's secret env |
| Authentication | SCRAM-SHA-256; IP allow-list per §3.4 |
| Backups | M10 continuous backups + point-in-time restore |
| Users | One service user (`jhf_app`) with `readWrite` on the DB; a separate read-only monitoring user |
| Monitoring | Atlas alerts: connection limit, CPU, replication lag, storage |
| Connection string | `mongodb+srv://<user>:<password>@<cluster>/<db>?retryWrites=true&w=majority` — **never committed** |

---

## 5. Environment variable matrix

Full variable reference: `10-environment.md`. Summary of where each is configured:

| Variable | `server/` (Render) | `client/` (Vercel) | `admin/` (Vercel) |
|----------|--------------------|--------------------|--------------------|
| `NODE_ENV` | ✅ `production` | n/a (Vite) | n/a |
| `PORT` | ✅ Render-assigned | ❌ | ❌ |
| `TRUST_PROXY` | ✅ `1` | ❌ | ❌ |
| `MONGODB_URI` | ✅ secret | ❌ | ❌ |
| `JWT_SECRET` / `JWT_REFRESH_SECRET` | ✅ secret | ❌ | ❌ |
| `OTP_HASH_SECRET` | ✅ secret, distinct from JWT secrets | ❌ | ❌ |
| `JWT_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | ✅ | ❌ | ❌ |
| `CORS_ORIGINS` | ✅ exact HTTPS origins (both Vercel domains) | ❌ | ❌ |
| `COOKIE_SECURE` / `COOKIE_SAME_SITE` | ✅ `true` / `none` for cross-site Vercel ↔ Render | ❌ | ❌ |
| `BREVO_API_KEY` | ✅ secret | ❌ | ❌ |
| `BREVO_API_URL` | ✅ HTTPS Brevo endpoint | ❌ | ❌ |
| `MAIL_FROM_EMAIL` / `MAIL_FROM_NAME` | ✅ verified sender | ❌ | ❌ |
| `PASSWORD_RESET_URL_BASE` | ✅ HTTPS client URL | ❌ | ❌ |
| `RAZORPAY_MODE` | ✅ `test` | ❌ | ❌ |
| `RAZORPAY_KEY_ID` | ✅ test key id | ❌ | ❌ |
| `RAZORPAY_KEY_SECRET` | ✅ secret | ❌ | ❌ |
| `RAZORPAY_WEBHOOK_SECRET` | ✅ secret | ❌ | ❌ |
| `CLOUDINARY_*` | ❌ not read by this build | ❌ | ❌ |
| `OTP_DEV_ECHO` | ✅ `false` | ❌ | ❌ |
| `VITE_API_BASE_URL` | ❌ | ✅ | ✅ |
| `VITE_SOCKET_URL` | ❌ | ✅ | ✅ |
| `VITE_SOCKET_PATH` | ❌ | ✅ `/socket.io` | ✅ `/socket.io` |
| `VITE_APP_NAME` | ❌ | ✅ `Jai Hanuman Fitness` | ✅ `Jai Hanuman Fitness Admin` |
| `VITE_ENABLE_MOCKS` | ❌ | ✅ `false` | ✅ `false` |

Note: `RAZORPAY_KEY_ID` is technically publishable, but it is kept server-side because the server
is the only component that needs it — the client obtains the key id from the order-creation
response. This avoids an extra public configuration surface.

---

## 6. Release process

1. Work on a `feature/*` branch → PR → `dev`; CI must pass before merge.
2. If Vercel/Render Git integrations are enabled, `dev` deploys to staging; otherwise deploy staging
   manually from the committed `dev` state.
3. Run the manual test checklist (`07-testing.md` §10) against staging.
4. Once verified, open a PR `dev` → `main` and let CI pass.
5. Deploy the committed `main` state to production (Vercel + Render). CI does not deploy.
6. Before a hosted release, rebuild locally with production-shaped public env values and scan the
   built assets for localhost URLs and secret-like strings.
7. Post-deploy smoke test:
   - `GET /api/v1/health` → `200`
   - `GET /api/v1/health/ready` → `200` (DB reachable)
   - `GET /api/v1/plans` → `200` with data
   - Load the public site and the admin site, including a deep-link refresh
   - Perform a **Razorpay test-mode** payment end-to-end
8. Tag the release: `git tag -a v1.0.0 -m "..."` and push the tag.

## 7. Rollback

| Component | Rollback method |
|-----------|-----------------|
| `client/` / `admin/` | Vercel → Deployments → promote a previous successful deployment (instant) |
| `server/` | Render → Rollback to the previous deploy (instant) |
| Database | Atlas → point-in-time restore (M10) — destructive, so schema changes must be backward compatible and additive |
| Schema changes | Always **additive** in a release (add a field, backfill separately, remove in a later release) so a rollback of the code does not break the data |

## 8. Observability

| Signal | Tool |
|--------|------|
| API logs | Render log stream (console logging; no structured logger is configured in this build) |
| Frontend errors | Planned: Sentry or a lightweight console-capture hook (evaluate in Phase 2) |
| DB health | Atlas monitoring + the `health/ready` endpoint |
| Uptime | Planned: an external uptime monitor hitting `/api/v1/health` every minute |
| Audit | `AuditLog` collection, viewed in the admin app |

## 9. Pre-launch checklist

- [ ] All environment variables set in every target environment (verify against `10-environment.md`).
- [ ] `JWT_SECRET` differs from every other environment and is ≥ 32 bytes of entropy.
- [ ] `CORS_ORIGINS` contains only the real HTTPS front-end origins — no wildcard or localhost.
- [ ] `TRUST_PROXY=1`, `COOKIE_SECURE=true`, and cross-site `COOKIE_SAME_SITE=none` are set.
- [ ] `PASSWORD_RESET_URL_BASE` points to the real HTTPS client domain.
- [ ] `OTP_DEV_ECHO=false` in production (asserted at server startup).
- [ ] `OTP_HASH_SECRET` is distinct from the JWT secrets.
- [ ] `NODE_ENV=production` in production.
- [ ] Razorpay is in **test mode** — live keys are not present in any deployed environment.
- [ ] Razorpay webhook URL is `https://<api-domain>/api/v1/webhooks/razorpay` with events
      `payment.captured`, `order.paid`, and `payment.failed`; refund events are not processed.
- [ ] Brevo sender/domain verified.
- [ ] Atlas IP access list configured; strong DB credentials rotated from any default.
- [ ] Atlas backups enabled (paid tier) and a restore has been tested.
- [ ] `X-Request-Id` propagation works end-to-end.
- [ ] The `dist/` bundle has been scanned for leaked secrets.
- [ ] A test-mode payment completed successfully in production.
- [ ] A QR attendance flow completed successfully in production.
- [ ] A Socket.IO chat message delivered between two accounts.
- [ ] Brevo emails arrive in real inboxes (not spam) — SPF/DKIM/DMARC configured.
- [ ] A rollback of the server has been rehearsed once.
