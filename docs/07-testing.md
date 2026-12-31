# 07 — Testing Strategy

> **Implementation status: Phases 2-5, trainer scheduling, chat/notifications, analytics/reporting
> and Phase 10 final QA are implemented locally.** `server/tests/` covers health, readiness,
> connection failure handling, schema validation, request sanitisation, request IDs, bounded rate
> limiting, audit events, uniqueness constraints, model references, auth utilities, mail adapters,
> the full HTTP auth flow, catalogue/member integration, subscription lifecycle, payment
> order/verification/webhook security, signed-body webhook replay isolation, Razorpay HMAC helpers,
> IST business-day helpers, QR attendance, bounded attendance statistics, the training lifecycle,
> training concurrency/buffers/privacy, chat/notification delivery and analytics/CSV exports. Latest
> full runs: server `22` files / `145` tests, client `11` files / `47` tests, admin `12` files /
> `47` tests. Client/admin tests cover auth, session-expiry sync, billing auth/idempotency headers,
> socket reconnect lifecycle, typed API clients, attendance, training, chat API helpers, admin
> notification filtering and the Reports dashboard. Lint, typecheck, tests and builds pass in all
> three packages; lint reports only existing React fast-refresh warnings in context modules. Admin
> component tests use a `15_000` ms timeout because scanner/shell tests are slow in jsdom. Database
> integration tests run against an isolated `mongodb-memory-server` instance, not Atlas. No
> browser/E2E or hosted smoke test was performed in Phase 10. The rest of this document remains the
> target plan for later phases.

---

## 1. Objectives

1. Every business rule in `server/src/services` has at least one automated test.
2. Every protected API route has an authorization test (role + branch + ownership).
3. The two SPAs have component tests for shared UI and critical flows.
4. CI blocks any merge that fails lint, type-check, tests, or build.
5. A human can reproduce the full check locally with one command.

## 2. Tooling

| Area | Tool | Rationale |
|------|------|-----------|
| Test runner (all 3 apps) | **Vitest** | Native ESM/TS, fast, Vite-aligned with the frontends |
| Server API tests | **Supertest** | Standard HTTP-level testing against the Express app |
| In-memory MongoDB | **mongodb-memory-server** | Real Mongoose behaviour (indexes, transactions) without touching Atlas |
| Frontend component tests | **React Testing Library** + **@testing-library/user-event** | Behaviour-focused, accessible queries |
| DOM environment | **jsdom** (frontend) / `node` (server) | |
| Mocking | **Vitest `vi.mock`** + manual fakes | Provider SDKs are never called over the network |
| E2E | **Playwright** (later phase) | Critical member + admin flows in a real browser |
| Coverage | **@vitest/coverage-v8** | Line/branch/function metrics |
| Linting | **ESLint flat config** + Prettier | |
| Type safety | **TypeScript** (all three packages) | See decision below |
| CI | **GitHub Actions** | Lint → type-check → test → build, matrix over `client`, `admin`, `server` |

### 2.1 TypeScript decision (resolved)

**TypeScript is used in all three packages**, including `server/`. The server compiles with
`tsc` (`module`/`moduleResolution` = `NodeNext`, `strict: true`) and runs the emitted JavaScript
from `dist/` in production; `tsx` provides the dev runner. Tests and configs are type-checked but
not emitted.

This keeps one language and one type-safety story across the repository, lets request/response
contracts be shared as types, and avoids the JSDoc-only drift that becomes costly once the API
grows. The extra build step is accepted; `npm run build` in CI verifies it. See Q-09 in
`13-risks-and-open-questions.md`.

## 3. Test pyramid

```
                 ┌───────────────┐
                 │  E2E (P2+)    │  ~5-8 critical journeys
                 └───────────────┘
             ┌─────────────────────────┐
             │  Integration (server)    │  ~120+ API + service tests
             └─────────────────────────┘
         ┌───────────────────────────────────┐
         │  Unit (services, utils, hooks)    │  ~200+ pure-function tests
         └───────────────────────────────────┘
```

Target coverage (server): **≥ 80% lines, ≥ 70% branches** on `services/`, `utils/`,
`integrations/`, `middleware/`. Controllers are thin and may sit lower.

## 4. Server test layers

### 4.1 Unit tests — `server/tests/unit/`

Pure logic, no DB, no HTTP.

| Target | Example assertions |
|--------|--------------------|
| `utils/password.util` | Hash is not plaintext; bcrypt format; verify true/false; policy validator rejects weak passwords |
| `utils/jwt.util` | Sign/verify round-trip; expired token rejected; wrong issuer/audience rejected; wrong secret rejected |
| `utils/tokens.util` | CSPRNG token length and uniqueness |
| `utils/csv.util` (delivered) | CSV injection neutralisation, quoting, CRLF rows and header mapping |
| `utils/date.util` (delivered) | IST business-day computation around midnight, day boundaries, invalid keys and month/year rollover |
| `unit/razorpay.test.ts` (delivered) | Payment and webhook HMAC generation; known vector; tampered signature fails; hex/buffer edge cases |
| `services/otp.service` | Code generation format; attempt counting; expiry maths |
| `services/attendance.service` | Pure business-day/eligibility rules (extracted from I/O) |
| `services/subscription.service` | End-date computation from plan duration; pending/active/expired transitions via integration tests; cancellation-window calculation still planned |
| `services/authorization.service` | Scope derivation and `canAccess` matrix |
| `validators/*` | Valid/invalid fixtures per schema; `.strict()` rejects unknown keys |
| `integrations/brevo` | Template rendering and variable substitution |

### 4.2 Integration tests — `server/tests/integration/`

Real Express app + real Mongoose models on `mongodb-memory-server`.

| Suite | Coverage |
|-------|----------|
| `auth.integration.test.ts` | Register → verify code → login → refresh → logout; duplicate/weak/injected input; unverified/disabled accounts; lockout; refresh rotation and reuse; OTP expiry/attempts/single-use; forgot/reset expiry/reuse; role matrix; sensitive-field exclusion |
| `audit-log.integration.test.ts` | Registration, verification, login success/failure, refresh-token reuse; correlation metadata; no OTP/token/password values persisted |
| `authorization.test.ts` (planned) | Dedicated role matrix for every protected route × {anonymous, member, trainer-other-branch, trainer-own-branch, admin}. Current suites cover roles within each module. |
| `catalog.integration.test.ts` | Branch/plan/trainer admin catalogue, public active reads, status changes, slug conflicts, branch validation and audit events |
| `member.integration.test.ts` (delivered) | Admin create/list/search/filter, member-code generation and conflicts, profile update allow-list, status changes, linked-user eligibility, branch validation and audit entries. Member-owned/trainer-scoped routes remain planned. |
| `payment.integration.test.ts` (delivered) | Enrol → pending → active after verified payment; renewal of expired subscriptions; member/admin cancellation; idempotent order creation and ownership-scoped replay; tampered/mismatched verification; captured replay; failed→captured retry; provider/amount/currency/order association checks; webhook signature, replay and payload validation; unsigned event-id headers cannot influence replay; payment serialization redaction |
| `payment-reconciliation.integration.test.ts` (delivered) | Capture arriving after cancellation → `reconciliation_required` (money preserved, no access); resolving a flagged payment when the subscription is active again; idempotent reconciliation run; legitimately applied-then-cancelled memberships are not flagged; drifting orphan captures are flagged; admin-only report/run; invalid-signature audit records persist with a valid entity; oversized webhook body → 413; `statusHistory` recorded and secrets never exposed |
| `attendance.integration.test.ts` (delivered) | QR issue/rotate/revoke without raw-token persistence; scan → attendance created; duplicate/daily-limit rejection with unconsumed token; expired/foreign/ineligible token rejection; pagination/filters/stats/duration; stats reject ranges over 366 days and use bounded aggregation summaries; audited correction with date recomputation |
| `training.integration.test.ts` (delivered) | 7 tests: availability upsert → slot preview → assignment → session lifecycle; one-active-assignment enforcement and member-forbidden availability writes; overlapping-slot rejection; cancellation and reschedule history with audit events; ending an assignment cancels active sessions and releases trainer minutes; `bufferMinutes` is enforced; assignment history is restricted to member/assigned trainer/admin |
| `exercises-workouts.test.ts` | Public search/filter; plan CRUD; assign to member; workout logging |
| `enquiries.test.ts` | Public create + rate limit + honeypot; admin pipeline transitions; convert to member |
| `chat.integration.test.ts` (delivered) | One conversation per assignment; member/trainer create-or-retrieve; admin denial; message idempotency; recipient chat notification; unread count; read receipts; notification ownership/mark-read; dedupe; archived conversations keep history with `status` filtering while blocking sends and read receipts after assignment end |
| `notifications.test.ts` / `socket.test.ts` | Dedicated socket-client connection/room-authorization coverage remains planned; notification ownership and dedupe are covered by `chat.integration.test.ts` |
| `analytics.integration.test.ts` (delivered) | 6 tests: admin-only access, preset/custom-range validation, overview/member/revenue aggregations, CSV headers/rows, formula-injection escaping and `report.exported` audit metadata |
| `validation.test.ts` | Operator-injection payloads rejected; oversized payload rejected; unknown fields rejected |
| `rate-limit.test.ts` | Thresholds produce 429; limiters reset between tests |

Security middleware suites run the real app without a database:

| Suite | Coverage |
|-------|----------|
| `tests/middleware/sanitize.test.ts` | `$`/dotted/prototype keys rejected in body and query; legitimate values pass; safe request IDs accepted and unsafe IDs replaced |
| `tests/middleware/rate-limit.test.ts` | `429` envelope, `Retry-After`, bounded-store eviction, and per-user chat join/read event throttling; limiters have no cross-test shared state |

### 4.3 E2E (Phase 2) — `server/tests/e2e/` or a root `e2e/`

Playwright journeys against a running server + client dev build:

1. Public: browse plans → submit enquiry → receive a mock "email sent" log entry.
2. Member: register → verify OTP (test inbox) → log in → view membership → view QR → (mock scan) → see attendance.
3. Payment: enrol on a plan → Razorpay test checkout → membership becomes active → receipt appears.
4. Trainer: log in → view today's roster → scan a member's QR → member appears as checked in.
5. Admin: log in → create a member → assign a plan → export the members CSV.

E2E runs against a **stubbed payment provider** in CI (never a live Razorpay order).

## 5. Frontend test layers

### 5.1 Component & unit tests — `client/tests/`, `admin/tests/`

| Target | Example |
|--------|---------|
| Shared UI primitives | Button/Input/Modal render, disabled and loading states, keyboard interaction |
| Auth forms (implemented) | Client-side validation, password confirmation, API error banners, dev-code display, reset-completion redirect |
| Route guards (implemented) | Client unauthenticated → login with return path; admin unauthenticated/non-admin → admin login; restoring state shows a neutral check |
| Auth store (implemented) | Login/logout, in-memory access token, single-flight refresh on concurrent 401s, no refresh loops, session restore on boot, admin-role rejection, failed-refresh session-end notification |
| API client (implemented) | Adds the bearer token, retries once after a 401+refresh, sends cookies with `credentials: include`, surfaces the error envelope; billing APIs send bearer auth and `Idempotency-Key` |
| Attendance client (implemented) | Member QR API sends bearer auth; QR rotate/revoke, self check-in/check-out and history/stats requests are covered |
| Attendance pages (implemented) | Member QR countdown, check-in/check-out, error/empty states; staff camera/manual scanner, permission-denied fallback and duplicate-frame guard |
| Training clients/pages (typechecked) | Member `/training` and trainer `/trainer` pages plus admin availability/assignment/schedule screens call the `/api/v1/training` client; component tests remain planned |
| Chat client (implemented) | `client/src/lib/chat.test.ts` covers conversation create/get, message history/send/read and notification API requests with bearer auth and error envelopes; `client/src/lib/socket.test.ts` covers reconnect refreshing auth without leaking socket refcounts |
| Notifications (implemented) | `admin/src/lib/notifications.test.ts` covers unread count, list, mark-read and filtering out chat notifications from the admin centre; `admin/src/lib/auth.test.ts` covers failed-refresh session-end notification |
| Reports (implemented) | `admin/src/pages/reports.test.tsx` covers KPI/chart/table rendering, branch filters, retryable errors and CSV download with active filters |
| Admin attendance correction (implemented) | `admin/src/pages/attendance.test.tsx` uses the IST-labelled check-in field and verifies correction payload conversion |
| Business forms/guards | Admin branch/plan/trainer/member, attendance, training, payments/subscriptions pagination and reports screens delivered; remaining business modules still planned |
| Hooks | `useAttendanceStats` mapping, `usePagination` edge cases |
| Format utils | Currency paise→₹, dates in IST, relative time |
| Charts | Renders with empty data without crashing |

### 5.2 Accessibility assertions

`jest-axe`/`vitest-axe` spot checks on key pages (login, checkout, admin tables) to catch
obvious WCAG regressions.

## 6. Test data & fixtures

- `server/tests/fixtures/` contains factories: `makeUser`, `makeMember`, `makeBranch`,
  `makePlan`, `makeSubscription`, `makePayment`, `makeAttendance`, `makeExercise`.
- Factories produce **unique** values (random suffix) so tests can run in parallel without
  unique-index collisions.
- A `seed` utility creates a deterministic dataset for local development and for the E2E suite
  (`npm run seed:dev`) — admin login, trainers, branches, plans, one fully paid member.
- No production data is ever used in tests.

## 7. Test environment

| Variable | Purpose in tests |
|----------|------------------|
| `NODE_ENV=test` | Set by Vitest; enables ephemeral JWT secrets, mock mail and test-only behaviour |
| `JWT_SECRET` / `JWT_REFRESH_SECRET` | Random ephemeral values in tests; production requires explicit strong secrets |
| `MONGODB_URI` | Overridden by `mongodb-memory-server` at runtime |
| `MAIL_MODE=mock` | In-memory outbox; no network. Tests read the code/link from `getMockOutbox()` |
| `BCRYPT_SALT_ROUNDS=4` | Keeps password hashing fast in tests; production requires ≥ 10 |
| `COOKIE_SECURE=false` | Allows Supertest to exercise cookies over HTTP |
| `RATE_LIMIT_AUTH_MAX=10000` | Prevents the limiter from interfering with unrelated auth tests; a dedicated test sets its own low limit |
| `OTP_RESEND_COOLDOWN_SECONDS=10` | Minimum allowed value, fast enough for tests |
| `OTP_DEV_ECHO=false` | Codes are never returned in API responses, even in tests |
| Razorpay mocks | `vi.mock` replaces order creation and payment fetch; no network or real credentials |
| Cloudinary mocks | Planned with its phase |

## 8. CI pipeline (implemented)

`.github/workflows/ci.yml` runs on pushes and pull requests to `main`/`dev`:

- **Verify matrix** for `server`, `client` and `admin`: `npm ci` → lint → type check → test → build.
- **Format check** at the repo root: `npm ci` → `npm run format:check`.
- **Secret scan**: gitleaks.
- **Environment file guard**: fails if a tracked `.env` file is not `.env.example`.

**Merge gates (all must pass):**
1. ESLint — zero errors (warnings tolerated but capped).
2. Type check — zero errors.
3. Unit + integration tests — all pass.
4. Production build — succeeds for all three apps.
5. Prettier check — clean.
6. Secret scan — clean.

`npm audit` is currently a manual/local check, not a CI gate. Coverage thresholds are not yet
enforced.

## 9. Local commands

| Workspace | Install | Dev | Lint | Test | Build |
|-----------|---------|-----|------|------|-------|
| `server/` | `npm install` | `npm run dev` | `npm run lint` | `npm run test` | `npm run build` (`tsc` → `dist/`) |
| `client/` | `npm install` | `npm run dev` | `npm run lint` | `npm run test` | `npm run build` |
| `admin/` | `npm install` | `npm run dev` | `npm run lint` | `npm run test` | `npm run build` |

Each package also exposes `typecheck`, `lint:fix`, `test:watch`, `format` and `format:check`.
These are independent npm projects (no workspace), so install once per package.

Root-level convenience scripts: `npm run install:all`, `npm run dev:server`, `npm run dev:client`,
`npm run dev:admin`, `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`,
`npm run format`, `npm run format:check`.

## 10. Manual test checklist (per release)

Automated tests cover auth, catalogue/member, subscription/payment, QR attendance and admin/client
screens. This list still requires a real configured mail provider, a Razorpay test account and a
browser/device pass before release.

- [ ] Register → email arrives → OTP works → wrong OTP rejected → expired OTP rejected.
- [ ] Login with a wrong password shows a generic error; the account locks after 5 attempts.
- [ ] Refresh token rotation works; reusing an old token logs the session out.
- [ ] Client login, registration, verification, forgot/reset and account screens work on mobile width.
- [ ] Admin login rejects non-admin roles; sign-out returns to the login screen.
- [ ] An admin can attach a member profile only to an eligible verified user, edit profile fields,
  filter the member list and change member status without changing the linked user's active state.
- [ ] Razorpay test checkout succeeds → membership activates; failed checkout → stays pending.
- [ ] Tampering with the payment signature in devtools does **not** activate a membership.
- [ ] QR code refreshes automatically; a screenshot of an old QR is rejected.
- [ ] Scanning the same QR twice does not create two attendance rows.
- [ ] A trainer cannot see another branch's roster (checked directly in the API and the UI).
- [ ] A member books a free slot as `requested`; the trainer confirms, completes or marks it missed.
- [ ] Two bookings cannot take the same trainer/member minute; a cancellation frees the slot.
- [ ] A member cannot edit trainer availability or open another member's training records (API/UI).
- [ ] A member cannot access another member's records by changing the URL id.
- [ ] CSV exports open correctly in Excel with no formula injection.
- [ ] Uploading a non-image file is rejected.
- [ ] The app is usable on a 360 px-wide screen and with a keyboard only.
- [ ] Rate limits trigger `429` under a burst.

## 11. Definition of Done (per feature)

A feature is **Done** only when all of the following hold:

1. Implemented on the server with service-layer business rules.
2. Validated with a Zod schema; unauthorized access tested.
3. Covered by unit tests (logic) and integration tests (HTTP path) where applicable.
4. Frontend wired with loading, empty, and error states.
5. Documented in the relevant `docs/` file (env var added if new).
6. Lint, type-check, tests, and build pass in CI.
7. Reviewed and merged into `dev` via PR.

Until then, the status in the docs remains `PLANNED`.
