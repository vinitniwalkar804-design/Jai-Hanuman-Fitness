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

## 2. Repository layout (implemented foundation; feature folders land phase by phase)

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
│  │  ├─ integrations/      # brevo, razorpay, cloudinary, qr
│  │  ├─ realtime/          # Socket.IO gateway, room auth, presence, event bridge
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

> **Current state (after Phase 2, updated for delivered slices):** all three packages exist. The
> server has config/database lifecycle, health routes, domain and auth models, auth
> middleware/services/routes, mail adapters, request security middleware, auth audit events and
> tests. The client/admin shells, typed API clients, auth session modules, auth screens and route
> guards exist. Catalogue, subscription/payment, attendance and trainer scheduling APIs are
> implemented with their consumed UI slices; the remaining business feature folders are created in
> later phases. The trainer scheduling flow is summarised in §6.5. Authenticated member↔trainer
> chat, persistent user notifications, the Socket.IO gateway and the client/admin notification UIs
> are implemented; the trainer scheduling flow archives chat conversations when an assignment ends.
> Admin can view notification history but has no access to private chat messages.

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
| Charts | In-house SVG/CSS primitives | Admin charts use small local components; no new client dependency |
| Icons | lucide-react | Consistent tree-shakeable icons |
| API server | Express 5.x | Best-documented, largest hiring/learning pool; native async error forwarding |
| Validation | Zod (shared schemas where practical) | Single source of truth; good error messages |
| ODM | Mongoose 8 | Requirement; schema validation, indexes, middleware hooks |
| Password hashing | `bcryptjs` (pure JS) | Requirement says bcrypt; `bcryptjs` avoids `node-gyp` native build failures on Render/EasyPanel. See `06-security.md` §2 |
| Auth | `jsonwebtoken` | Access (15 min) + rotating refresh (httpOnly cookie, hashed at rest) |
| Email | Brevo transactional REST API via `fetch`, with in-memory mock for local/tests | No SMTP credentials or `nodemailer` dependency |
| Payments | Razorpay REST API over server-side HTTP, **test mode only** | No SDK dependency; test keys + webhook handler + signature verification |
| Media | Planned: Cloudinary signed upload params | No upload routes or Cloudinary client are implemented in this build |
| QR | `qrcode` (client render) + `@zxing/browser` (admin scan) | Server-side validation is the real control |
| Realtime | Socket.IO 4 | Rooms, built-in reconnection, ack callbacks, handshake auth |
| Logging | `console.log` / `console.error` | No `pino`/`pino-http` or structured log pipeline is configured |
| Security middleware | `helmet`, `cors`, custom bounded route limiters, reject-based request sanitizer | Implemented without extra stores; Redis can replace the limiter store when scaling |
| CSV export | In-house serializer | Server-side bounded rows, escaping and formula-injection neutralisation; no client dependency |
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
  |  POST /auth/register (fullName,email,phone?,pw)
  |------------------->|  hash password (bcrypt)
  |                    |  create User (role=member, isEmailVerified=false)
  |                    |  create OtpRecord (HMAC hash, 10 min TTL)
  |                    |  send verification code ----------------->
  |<-------------------|  201 { user, emailVerificationSent, devCode only outside prod }
  |  POST /auth/verify-email (email, code)
  |------------------->|  verify hash + expiry + attempts, consume code
  |                    |  set isEmailVerified=true
  |<-------------------|  200 { user, message }
  |  POST /auth/login (email, pw)
  |------------------->|  verify password + verified/active state
  |                    |  create access JWT + rotating refresh token
  |<-------------------|  200 { accessToken, expiresIn, user } + HttpOnly refresh cookie
```

### 6.2 Membership purchase (Razorpay test mode)

```
Member app                     Server                    Razorpay            Mongo
  | POST /subscriptions        |                          |                   |
  | (planId, branchId)         | validate plan/branch      |                   |
  |--------------------------->| create Subscription      |                   |
  |                            | (status=pending_payment) |                   |
  |<---------------------------| subscription             |                   |
  | POST /payments/orders      |                          |                   |
  | (subscriptionId + Idempotency-Key)                      |                   |
  |--------------------------->| POST /v1/orders ---------->|                   |
  |<---------------------------| payment {orderId,amount}  |                   |
  | GET /payments/config       |                          |                   |
  |<---------------------------| { keyId, enabled }        |                   |
  | open Razorpay checkout (test key, server amount)       |                   |
  | user pays                  |                          |                   |
  | POST /payments/verify      |                          |                   |
  | (order id, payment id, signature)                       |                   |
  |--------------------------->| HMAC verify               |                   |
  |                            | GET /v1/payments/:id ----->|                   |
  |                            | compare order/amount/status                     |
  |                            | mark Payment=captured, Subscription=active  |
  |<---------------------------| payment                   |                   |
  | GET /payments/me           |                          |                   |
  |<---------------------------| payment history           |                   |
```

The signed webhook (`POST /webhooks/razorpay`) can perform the same capture/activation atomically
if the browser never calls `/payments/verify`. Both paths share one capture state machine
(`settleCapturedPayment`), so a capture that cannot be applied (e.g. the subscription was cancelled
mid-checkout) becomes `reconciliation_required` instead of being silently lost; admins resolve these
via the reconciliation workflow. The webhook route is rate-limited and body-size-capped, and its
replay id is derived from the HMAC-verified raw body rather than an unsigned header. No receipt
email is sent yet.

**Invariant:** `Subscription.status = active` is set **only** after server-side verification (or
an admin manual activation), via a single-document conditional update that activates a subscription
at most once. The client cannot set it.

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

### 6.4 Realtime chat and notifications

```
Member/trainer app           Express + Socket.IO              Mongo
  | POST /api/v1/chat/conversations { trainerId }             |
  |-------------------------------->| validate active assignment|
  |                                 | create/reuse Conversation ->|
  |<--------------------------------| { conversation }            |
  | connect /socket.io with the in-memory access token         |
  |-------------------------------->| verify JWT, load User,      |
  |                                 | check isActive/password age |
  | emit conversation:join           | verify participant -------->|
  |-------------------------------->| join conversation:{id}      |
  | emit message:send { conversationId, body, clientMessageId } |
  |-------------------------------->| persist Message ---------->|
  |                                 | publish notification ------>|
  |                                 | emit message:new to room    |
  |<--------------------------------| message:new / conversation:updated / notification:new
```

Chat is REST-persisted as well as socket-delivered: the HTTP message route is the durable fallback
when the socket is unavailable. Notifications use the same store and are delivered only to the
owner's `user:{userId}` room. The admin app consumes `notification:new` only; it never joins a
conversation room or requests private message history.

### 6.5 Trainer management & scheduling

All `/api/v1/training` calls carry a bearer token; only the trainer directory is readable by every
authenticated role. Availability writes and the schedule are `admin`/`trainer`, and trainers are
restricted to their own profile. Business rules (eligibility, one active assignment, booking window,
trainer `bufferMinutes`, optimistic status transitions) stay in services; the SPAs only render
server decisions. Ending an assignment cancels its active sessions and releases their minutes, and
assignment history is restricted to the member, assigned trainer or admin.

```
Admin / member / trainer app      Server (/api/v1/training)                 Mongo
  | PUT /availability/:trainerId |                                           |
  |----------------------------->| active trainer + staff scope ----------->|
  |                              | upsert TrainerAvailability (unique/trainer)
  |                              | audit trainer.availability_updated       |
  | POST /assignments (admin)    |                                           |
  |----------------------------->| eligible member/trainer/branch, no other |
  |                              | active assignment; create -------------->|
  |                              | audit training.assignment_created        |
  | GET /availability/../slots   |                                           |
  |----------------------------->| expand weekly slots + dated exceptions,  |
  |                              | subtract booked busyMinutes (≥60 m lead, |
  |                              | ≤60 days) ------------------------------>|
  |<-----------------------------| { slots }                                 |
  | POST /sessions               |                                           |
  |----------------------------->| active member + unexpired subscription   |
  |                              | at matching branch + active assignment   |
  |                              | + free slot; member → requested,          |
  |                              | staff → confirmed; create -------------->|
  |                              | audit training.session_requested/created  |
  | PATCH /sessions/:id/status   |                                           |
  |----------------------------->| role + transition check; close/reopen    |
  |                              | busyMinutes; audit training.session_*    |
  | POST /sessions/:id/reschedule|                                           |
  |----------------------------->| validate new slot, append history, move  |
  |                              | busyMinutes, member status → requested   |
  |                              | audit training.session_rescheduled       |
```

Slot conflicts are prevented by unique multikey indexes on
`{trainer, dateKey, busyMinutes}` and `{member, dateKey, busyMinutes}`; `requested` and `confirmed`
sessions hold minutes and `completed`/`cancelled`/`missed` release them. See `04-api.md` §3.V and
`03-database.md` DB-22…DB-24 for details.

## 7. Cross-cutting conventions

- **API version:** all routes under `/api/v1`. Breaking changes ⇒ `/api/v2`.
- **Response envelope:**
  - Success: `{ "success": true, "data": ... }`; lists use `data: { items, pagination }`
  - Error: `{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [...] } }`
- **Error codes:** stable machine-readable strings (see `04-api.md` §7).
- **IDs:** MongoDB `ObjectId` externally, exposed as `string`.
- **Dates:** ISO-8601 UTC everywhere; display in IST (Asia/Kolkata) in UI.
- **Money:** stored as integer **paise** in Mongo to avoid float drift; formatted in UI.
- **Pagination:** `?page=&limit=` (default 20, max 100) + `?sort=&order=`.
- **Search:** `?search=` server-side with indexed regex on key fields.
- **Naming:** camelCase in JSON/TypeScript; PascalCase for React components; snake_case only in DB field names.
- **Async:** all I/O awaited; no floating promises; Express async errors forwarded via `next`.
