# 08 — Deployment Plan

> **Implementation status: nothing has been deployed.** No account has been created, no environment
> variable has been set, and no build has been produced. This is the target-state plan.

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

Each environment has its **own** set of provider credentials (Brevo, Razorpay test keys,
Cloudinary sub-accounts). Never mix test and live credentials.

---

## 2. Vercel — `client/` and `admin/`

### 2.1 Project setup

1. Import the Git repository into Vercel.
2. Create **two separate projects** from the same repo:
   - Project A → **Root Directory: `client/`**
   - Project B → **Root Directory: `admin/`**
3. Framework preset: **Vite**. Build command `npm run build`, output directory `dist`.
4. Install command: `npm install` (Vercel detects the root-directory package.json).
5. Add environment variables per project (see §5).
6. Set the production branch to `main`; previews deploy from other branches automatically.

### 2.2 SPA routing rewrite

Deep links (e.g. `/membership/plan`, `/admin/members`) must not 404 on refresh. Add
`vercel.json` in each app root:

```json
{
  "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]
}
```

### 2.3 Vercel configuration items

| Setting | Value |
|---------|-------|
| Node version | 20.x (via `engines` in `package.json`) |
| Build command | `npm run build` |
| Output directory | `dist` |
| Install command | `npm ci` (needs a lockfile committed) |
| Environment variables | `VITE_API_BASE_URL`, `VITE_APP_NAME`, `VITE_SOCKET_URL`, `VITE_ENABLE_MOCKS` (false in prod) |
| Headers | Add security headers in `vercel.json` (HSTS, `X-Frame-Options`, `Referrer-Policy`) |
| Regions | Closest to the gym (`ap-south-1` / Mumbai if available) — optional for Vercel static |

### 2.4 Environment variable exposure warning

Vite inlines `VITE_*` variables **into the JavaScript bundle** at build time. Therefore:

- Only `VITE_API_BASE_URL`, `VITE_SOCKET_URL`, `VITE_APP_NAME`, `VITE_ENABLE_MOCKS` may use the
  `VITE_` prefix.
- **Never** name a secret `VITE_*`. Any secret accidentally prefixed with `VITE_` becomes
  publicly visible in the deployed bundle. This is enforced by a CI check that scans the built
  `dist/` for known secret patterns.

---

## 3. Render — `server/`

### 3.1 Service configuration

| Setting | Value |
|---------|-------|
| Service type | Web Service |
| Repo | Same Git repository |
| Root directory | `server` |
| Runtime | Node (20.x) |
| Build command | `npm ci && npm run build` |
| Start command | `npm start` |
| Health check path | `/api/v1/health` |
| Instance type | Starter (512 MB) initially; upgrade when memory pressure is observed |
| Region | Closest to the gym (Singapore / Mumbai) |
| Auto-deploy | Yes on `main` (production); No / manual for `dev` (staging) |

### 3.2 Socket.IO on Render

- Render's default web service has **one** instance → Socket.IO works out of the box.
- The service must **not** sleep or scale to zero instances, otherwise live connections drop.
- Scaling to multiple instances requires a shared adapter (Redis) — documented as a Phase 3 task.
- The `health/ready` endpoint should verify the DB connection so Render restarts the service
  when the DB is unreachable.

### 3.3 Graceful shutdown

`server/src/index.ts` must handle `SIGTERM`/`SIGINT`:

1. Stop accepting new HTTP connections.
2. Disconnect Socket.IO clients with a reason.
3. Close the Mongoose connection.
4. Exit 0 within 10 seconds (Render's kill window).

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

1. Deploy `server/` (backward-compatible API only).
2. Run smoke tests against the production API health + a public endpoint.
3. Deploy `admin/`.
4. Deploy `client/`.
5. Trigger a data migration/sync job if required.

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
| `MONGODB_URI` | ✅ secret | ❌ | ❌ |
| `JWT_SECRET` / `JWT_REFRESH_SECRET` | ✅ secret | ❌ | ❌ |
| `JWT_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | ✅ | ❌ | ❌ |
| `CORS_ORIGINS` | ✅ secret (includes both Vercel domains) | ❌ | ❌ |
| `BREVO_API_KEY` / `BREVO_SMTP_*` | ✅ secret | ❌ | ❌ |
| `MAIL_FROM` | ✅ | ❌ | ❌ |
| `RAZORPAY_KEY_ID` | ✅ | ❌ | ❌ |
| `RAZORPAY_KEY_SECRET` | ✅ secret | ❌ | ❌ |
| `RAZORPAY_WEBHOOK_SECRET` | ✅ secret | ❌ | ❌ |
| `CLOUDINARY_CLOUD_NAME` | ✅ | ❌ | ❌ |
| `CLOUDINARY_API_KEY` | ✅ | ❌ | ❌ |
| `CLOUDINARY_API_SECRET` | ✅ secret | ❌ | ❌ |
| `OTP_DEV_ECHO` | ✅ `false` | ❌ | ❌ |
| `VITE_API_BASE_URL` | ❌ | ✅ | ✅ |
| `VITE_SOCKET_URL` | ❌ | ✅ | ✅ |
| `VITE_APP_NAME` | ❌ | ✅ `Jai Hanuman Fitness` | ✅ `Jai Hanuman Fitness Admin` |
| `VITE_ENABLE_MOCKS` | ❌ | ✅ `false` | ✅ `false` |

Note: `RAZORPAY_KEY_ID` is technically publishable, but it is kept server-side because the server
is the only component that needs it — the client obtains the key id from the order-creation
response. This avoids an extra public configuration surface.

---

## 6. Release process

1. Work on a `feature/*` branch → PR → `dev`.
2. `dev` auto-deploys to **staging** (Vercel preview + Render staging service).
3. Run the manual test checklist (`07-testing.md` §10) against staging.
4. Once verified, open a PR `dev` → `main`.
5. `main` triggers the production deploy (Vercel + Render).
6. Post-deploy smoke test:
   - `GET /api/v1/health` → `200`
   - `GET /api/v1/health/ready` → `200` (DB reachable)
   - `GET /api/v1/plans` → `200` with data
   - Load the public site and the admin site
   - Perform a **Razorpay test-mode** payment end-to-end
7. Tag the release: `git tag -a v1.0.0 -m "..."` and push the tag.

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
| API logs | Render log stream (structured JSON via pino) |
| Frontend errors | Planned: Sentry or a lightweight console-capture hook (evaluate in Phase 2) |
| DB health | Atlas monitoring + the `health/ready` endpoint |
| Uptime | Planned: an external uptime monitor hitting `/api/v1/health` every minute |
| Audit | `AuditLog` collection, viewed in the admin app |

## 9. Pre-launch checklist

- [ ] All environment variables set in every target environment (verify against `10-environment.md`).
- [ ] `JWT_SECRET` differs from every other environment and is ≥ 32 bytes of entropy.
- [ ] `CORS_ORIGINS` contains only the real front-end domains — no wildcard.
- [ ] `OTP_DEV_ECHO=false` in production (asserted at server startup).
- [ ] `NODE_ENV=production` in production.
- [ ] Razorpay is in **test mode** — live keys are not present in any deployed environment.
- [ ] Brevo sender/domain verified.
- [ ] Cloudinary upload preset restricted (signed uploads only, folder quotas set).
- [ ] Atlas IP access list configured; strong DB credentials rotated from any default.
- [ ] Atlas backups enabled (paid tier) and a restore has been tested.
- [ ] `X-Request-Id` propagation works end-to-end.
- [ ] The `dist/` bundle has been scanned for leaked secrets.
- [ ] A test-mode payment completed successfully in production.
- [ ] A QR attendance flow completed successfully in production.
- [ ] A Socket.IO chat message delivered between two accounts.
- [ ] Brevo emails arrive in real inboxes (not spam) — SPF/DKIM/DMARC configured.
- [ ] A rollback of the server has been rehearsed once.
