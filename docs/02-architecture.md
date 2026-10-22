# 02 — System Architecture

## 1. Topology

```
                     ┌──────────────────────────────────────────┐
                     │  Browser                                  │
                     │  ┌────────────┐        ┌───────────────┐  │
                     │  │  client/   │        │    admin/     │  │
                     │  │ public +   │        │  admin +      │  │
                     │  │ member     │        │  trainer      │  │
                     │  └─────┬──────┘        └───────┬───────┘  │
                     └────────┼───────────────────────┼──────────┘
                              │ HTTPS / REST /api/v1  │  WSS /socket.io
                              ▼                       ▼
                     ┌──────────────────────────────────────────┐
                     │  server/  (Node.js + Express)            │
                     │  ┌────────────────────────────────────┐  │
                     │  │ middleware: authn → authz →         │  │
                     │  │   validate → rate-limit → handler   │  │
                     │  ├────────────────────────────────────┤  │
                     │  │ routes → controllers → services →   │  │
                     │  │ models (Mongoose)                   │  │
                     │  ├────────────────────────────────────┤  │
                     │  │ integrations: Brevo, Razorpay,      │  │
                     │  │   Cloudinary, QR, Socket.IO         │  │
                     │  └────────────────────────────────────┘  │
                     └───────────────┬──────────────────────────┘
                                     │ Mongoose (TLS)
                                     ▼
                     ┌──────────────────────────────────────────┐
                     │  MongoDB Atlas  (cluster → db → cols)   │
                     └──────────────────────────────────────────┘

External (server-side only, never called from the browser with secrets):
  Brevo (SMTP/API) · Razorpay (orders + signature verify + webhook) · Cloudinary (uploads)
```

**Key architectural rule:** the two SPAs hold **no secrets and no business logic**. The client
apps never compute prices, membership validity, attendance validity, or payment success. All of
that is decided by the server. Razorpay keys, Cloudinary secrets, Brevo keys, Mongo URI and JWT
secrets live only in the server environment.

## 2. Repository layout (proposed — created in a later phase)

```
Jai-Hanuman-Fitness/
├─ .github/
│  └─ workflows/            # ci.yml (lint/test/build) — created in Phase 0
├─ docs/                    # this documentation set
├─ client/                  # Vite + React (public website + member dashboard)
│  ├─ public/
│  ├─ src/
│  │  ├─ api/               # typed API client + endpoint wrappers
│  │  ├─ assets/
│  │  ├─ components/        # shared UI (ui/, layout/, common/)
│  │  ├─ features/          # vertical feature slices
│  │  │  ├─ auth/
│  │  │  ├─ home/  about/  facilities/  branches/  plans/
│  │  │  ├─ trainers/  exercises/  bmi/  contact/
│  │  │  ├─ member/         # dashboard, membership, payments, attendance, workouts
│  │  │  └─ shared/         # notifications, chat
│  │  ├─ hooks/
│  │  ├─ lib/               # apiClient, queryClient, constants, validators
│  │  ├─ pages/             # route-level components
│  │  ├─ routes/            # router config + guards
│  │  ├─ store/             # auth store (zustand), ui store
│  │  ├─ styles/            # tailwind entry, theme tokens
│  │  └─ utils/
│  ├─ .env.example
│  ├─ eslint.config.js
│  ├─ index.html
│  ├─ package.json
│  ├─ tailwind.config.ts
│  └─ vite.config.ts
├─ admin/                   # Vite + React (admin + trainer back office)
│  ├─ src/
│  │  ├─ api/  components/  features/  hooks/  lib/  pages/
│  │  ├─ routes/  store/  styles/  utils/
│  ├─ .env.example
│  ├─ eslint.config.js
│  ├─ index.html
│  ├─ package.json
│  ├─ tailwind.config.ts
│  └─ vite.config.ts
├─ server/                  # Node.js + Express + Socket.IO
│  ├─ src/
│  │  ├─ config/            # env parsing + validation (zod), constants, db
│  │  ├─ controllers/       # thin HTTP adapters
│  │  ├─ services/          # business logic (unit-testable, no HTTP concerns)
│  │  ├─ repositories/      # data access (Mongoose queries) — optional split
│  │  ├─ models/            # Mongoose schemas
│  │  ├─ routes/            # route definitions + route-level docs
│  │  ├─ middleware/        # authn, authz, validate, rateLimit, upload, error
│  │  ├─ validators/        # zod schemas per module
│  │  ├─ integrations/      # brevo, razorpay, cloudinary, qr, socket (socket.io server)
│  │  ├─ sockets/           # socket handlers, room auth, presence
│  │  ├─ utils/             # jwt, password, tokens, csv, dates, http errors
│  │  ├─ jobs/              # scheduled/background tasks (renewal reminders, expiry)
│  │  ├─ app.ts             # express app factory
│  │  └─ index.ts           # entry: http server + socket.io + graceful shutdown
│  ├─ tests/
│  │  ├─ unit/  integration/  e2e/  fixtures/  setup/
│  ├─ .env.example
│  ├─ eslint.config.js
│  ├─ package.json
│  └─ Dockerfile            # optional for Render
└─ .gitignore
└─ README.md
```

> **Current state (Phase 0):** the three package skeletons exist and are verified by CI. The
> feature folders shown above are planned and are created phase by phase; only the app factory,
> health route, config, middleware and tests exist today.

## 3. Layer responsibilities

| Layer | Responsibility | Must NOT do |
|-------|----------------|-------------|
| **Route** | Declare path, method, middleware chain, OpenAPI metadata | Contain logic |
| **Controller** | Parse/validate request (via middleware), call one or more services, shape HTTP response | Contain business rules; touch Mongoose directly |
| **Service** | All business rules; orchestrates models, integrations, transactions | Depend on `req`/`res` |
| **Model** | Mongoose schema, indexes, virtuals, statics; data shape only | Contain cross-cutting business logic |
| **Middleware** | Cross-cutting concerns: authn, authz, validation, rate limit, upload, error translation | Contain domain logic |
| **Integration** | Wrap third-party SDKs; map provider errors to internal errors; be mockable | Leak provider SDK types into services |

Dependency direction is strictly downward: `routes → controllers → services → models/integrations`.

## 4. Technology decisions and rationale

| Concern | Choice | Rationale / Trade-off |
|---------|--------|------------------------|
| Frontend build | Vite 5/6 | Fast dev server, simple static output for Vercel |
| Frontend framework | React 19 + Vite 8 | Ecosystem, team familiarity; current scaffold baseline |
| Language (all packages) | TypeScript 6 (`strict`), ESM | One type-safety story across client, admin and server; see `07-testing.md` §2.1 |
| Routing | React Router 6/7 (data router) | Nested layouts, route loaders/actions, guards |
| Server state | TanStack Query | Caching, retries, invalidation — avoids hand-rolled fetching |
| Client state | Zustand (auth + UI only) | Minimal boilerplate vs Redux |
| Forms | React Hook Form + Zod resolver | Consistent client/server validation rules |
| Styling | Tailwind CSS + small in-house UI primitives | Responsive without bespoke CSS; avoids heavy UI kit lock-in |
| Charts | Recharts | React-native, adequate for admin analytics |
| Icons | lucide-react | Consistent tree-shakeable icons |
| API server | Express 5.x | Best-documented, largest hiring/learning pool; native async error forwarding |
| Validation | Zod (shared schemas where practical) | Single source of truth; good error messages |
| ODM | Mongoose 8 | Requirement; schema validation, indexes, middleware hooks |
| Password hashing | `bcryptjs` (pure JS) | Requirement says bcrypt; `bcryptjs` avoids `node-gyp` native build failures on Render/EasyPanel. See `06-security.md` §2 |
| Auth | `jsonwebtoken` | Access (15 min) + rotating refresh (httpOnly cookie, hashed at rest) |
| Email | Brevo SMTP via `nodemailer` + Brevo REST API for transactional templates | Requirement; SMTP is the lowest-friction integration |
| Payments | Razorpay node SDK, **Test Mode only** | Requirement; test keys + webhook handler + signature verification |
| Media | Cloudinary (`cloudinary` SDK + `multer` memory storage + signed upload params) | Requirement; transformation URLs for responsive images |
| QR | `qrcode` (server render) + `html5-qrcode`/`@zxing/browser` (admin scan) | Requirement; server-side validation is the real control |
| Realtime | Socket.IO 4 | Rooms, built-in reconnection, ack callbacks, handshake auth |
| Logging | `pino` + `pino-http` | Structured JSON logs, low overhead |
| Security middleware | `helmet`, `cors`, `express-rate-limit`, `express-mongo-sanitize`, `hpp` | Standard, well understood |
| CSV export | `json2csv` (streaming) | Server-side, no client dependency |
| Testing | Vitest + Supertest + `mongodb-memory-server` + React Testing Library | Single test runner across all three apps |
| E2E | Playwright (later phase) | Critical member flows |
| Lint/format | ESLint (flat config) + Prettier | Matches ecosystem defaults |

### 3.1 Explicit decision: no shared workspace package

`client/` and `admin/` are deployed as **independent Vercel projects**, and `server/` is an
independent Render service. Introducing a fourth top-level `shared/` package adds build
orchestration (workspace resolution, bundler config, version sync) for a small benefit.

**Mitigation instead:** the small set of truly shared artefacts (enums, validation rules, error
codes, API response helpers) lives in `server/src/constants` as the *canonical* source, and is
mirrored into `client/src/lib/constants.ts` and `admin/src/lib/constants.ts`. A CI check
(later phase) will diff the mirrored files against the server copy to prevent drift.

**Revisit if:** the two SPAs diverge in domain vocabulary, or a third consumer appears.

## 5. Runtime topology & deployment mapping

| Tier | Platform | Build | Start | Health check |
|------|----------|-------|-------|--------------|
| `client/` | Vercel (static) | `vite build` → `dist/` | n/a | n/a |
| `admin/` | Vercel (static) | `vite build` → `dist/` | n/a | n/a |
| `server/` | Render (Web Service) | `npm ci && npm run build` | `node dist/index.js` | `/api/v1/health` |
| DB | MongoDB Atlas | managed | managed | Atlas dashboard |

`server/` must run on a **single** Render instance while Socket.IO is in use (Phase 1). The
Socket.IO adapter (Redis or Mongo) is a documented scaling step for Phase 3+.

## 6. Key flows

### 6.1 Authentication (register → verify → dashboard)

```
Browser            Server                Mongo         Brevo
  |  POST /auth/register (name,email,phone,pw,branch)
  |------------------->|  hash password (bcrypt)
  |                    |  create User + Member (status=pending_verification)
  |                    |  create OtpRecord (hashed, 10 min TTL)
  |                    |  send OTP mail -------------------------->
  |<-------------------|  201 { message, email, devOtp only if OTP_DEV_ECHO=true }
  |  POST /auth/verify-otp (email, code)
  |------------------->|  verify hash + expiry + attempts
  |                    |  mark email verified, issue access + refresh
  |<-------------------|  200 { accessToken, user }
```

### 6.2 Membership purchase (Razorpay test mode)

```
Member app                    Server                    Razorpay            Mongo
  | POST /payments/orders      |                          |                   |
  | (planId, branchId)         |                          |                   |
  |-------------------------->| validate plan/branch      |                   |
  |                            | create Subscription      |                   |
  |                            | (status=pending_payment) |                   |
  |                            | POST /v1/orders ---------->|                   |
  |<---------------------------| { orderId, amount, keyId }|                   |
  | open Razorpay checkout (client-side widget, test key)  |                   |
  | user pays --> Razorpay calls server /webhooks/razorpay |                   |
  |                            | verify hmac signature    |                   |
  |                            | GET /v1/payments/:id (server-side confirm)      |
  |                            | mark Payment=captured, Subscription=active  |
  |                            | send receipt email -------------------------> |
  | GET /payments/history (poll or socket event)          |                   |
  |<---------------------------| receipt + active membership                 |
```

**Invariant:** `Subscription.status = active` is set **only** after server-side verification.
The client cannot set it.

### 6.3 QR attendance

```
Member app                 Server                Admin app (trainer)         Mongo
  | GET /attendance/qr      |                     |                          |
  |------------------------>| issue QrToken       |                          |
  |                         | (hashed, TTL 60s)   |                          |
  |<------------------------| { token, expiresAt } |                          |
  | render QR (client)      |                     |                          |
  |                         |  <--- scanner captures token                    |
  |                         |                     | POST /attendance/scan    |
  |                         |                     | { token }                |
  |                         | validate: hash match, not expired,               |
  |                         |   not used, member active, branch allowed      |
  |                         | create Attendance (unique idx guard)  --------> |
  |                         | mark token used                               |
  |                         | emit 'attendance:checkin' to branch room <---- |
  | receives socket event   |                     |                           |
```

### 6.4 Realtime chat

```
User app                     Server (Socket.IO)              Mongo
  | POST /chat/rooms/:id/token |                               |
  |---------------------------->| issue short-lived chat token  |
  |<----------------------------|                               |
  | connect socket with auth:{ token }                          |
  |---------------------------->| verify JWT, load user,         |
  |                             | authorize room membership ---->|
  |                             | join rooms: user:{id},         |
  |                             |   chat:room:{roomId},          |
  |                             |   branch:{id} (role-scoped)    |
  | emit 'chat:send' { roomId, body }                          |
  |---------------------------->| persist --------------------->|
  |                             | broadcast to chat:room:{roomId}|
  |<----------------------------| 'chat:message'                 |
```

## 7. Cross-cutting conventions

- **API version:** all routes under `/api/v1`. Breaking changes ⇒ `/api/v2`.
- **Response envelope:**
  - Success: `{ "success": true, "data": ... , "meta": { "page", "limit", "total" } }`
  - Error: `{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [...] } }`
- **Error codes:** stable machine-readable strings (see `04-api.md` §7).
- **IDs:** MongoDB `ObjectId` externally, exposed as `string`.
- **Dates:** ISO-8601 UTC everywhere; display in IST (Asia/Kolkata) in UI.
- **Money:** stored as integer **paise** in Mongo to avoid float drift; formatted in UI.
- **Pagination:** `?page=&limit=` (default 20, max 100) + `?sort=&order=`.
- **Search:** `?search=` server-side with indexed regex on key fields.
- **Naming:** camelCase in JSON/TypeScript; PascalCase for React components; snake_case only in DB field names.
- **Async:** all I/O awaited; no floating promises; Express async errors forwarded via `next`.
