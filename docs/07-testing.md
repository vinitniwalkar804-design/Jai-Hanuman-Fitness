# 07 — Testing Strategy

> **Implementation status: no test exists yet.** This document defines the plan, tooling, and
> quality gates. No pass/fail claims are made.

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
| `utils/csv.util` | CSV injection neutralisation; header mapping |
| `utils/date.util` | IST business-day computation, month ranges, leap years |
| `services/razorpay.service` | Signature verification against known vectors; tampered signature fails; amount/currency mismatch rejected |
| `services/otp.service` | Code generation format; attempt counting; expiry maths |
| `services/attendance.service` | Pure business-day/eligibility rules (extracted from I/O) |
| `services/subscription.service` | End-date computation from plan duration; cancellation-window calculation |
| `services/authorization.service` | Scope derivation and `canAccess` matrix |
| `validators/*` | Valid/invalid fixtures per schema; `.strict()` rejects unknown keys |
| `integrations/brevo` | Template rendering and variable substitution |

### 4.2 Integration tests — `server/tests/integration/`

Real Express app + real Mongoose models on `mongodb-memory-server`.

| Suite | Coverage |
|-------|----------|
| `auth.test.ts` | Register → verify OTP → login → refresh → logout; lockout after 5 failures; refresh rotation; reuse detection; forgot/reset password |
| `authorization.test.ts` | **Role matrix**: for each protected route × {anonymous, member, trainer-other-branch, trainer-own-branch, admin} assert the expected status |
| `branches-plans.test.ts` | CRUD, public subset exposure, soft-delete guards |
| `members.test.ts` | Profile update allow-list, IDOR attempts, status changes, audit entries |
| `subscriptions.test.ts` | Enrol → pending → active after verified payment; renew chain; cancel policy window |
| `payments.test.ts` | Order creation idempotency; verify success/failure; refund caps; webhook signature verification; replayed webhook ignored |
| `attendance.test.ts` | QR issue → scan → attendance created; double scan → 409; expired token rejected; inactive membership rejected; wrong branch rejected; manual mark audit |
| `exercises-workouts.test.ts` | Public search/filter; plan CRUD; assign to member; workout logging |
| `enquiries.test.ts` | Public create + rate limit + honeypot; admin pipeline transitions; convert to member |
| `notifications.test.ts` | List, unread count, mark read, broadcast targeting |
| `chat-http.test.ts` | Room creation authorisation; message send; history pagination |
| `socket.test.ts` | Connect with a valid token; reject without; reject joining a foreign room; message persisted then broadcast |
| `analytics-reports.test.ts` | Aggregation outputs match seeded fixtures; CSV headers and row counts |
| `validation.test.ts` | Operator-injection payloads rejected; oversized payload rejected; unknown fields rejected |
| `rate-limit.test.ts` | Thresholds produce 429; limiters reset between tests |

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
| Forms | Validation errors surface from Zod; submit disabled while invalid; error banner on API failure |
| Route guards | Unauthenticated → redirect to login; wrong role → 403 page; trainer → admin route blocked |
| Auth store | Login/logout, token refresh on 401, session restore on boot |
| API client | Adds the bearer token, retries once after a 401+refresh, surfaces the error envelope |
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
| `NODE_ENV=test` | Enables test-only behaviour |
| `JWT_SECRET` | A fixed **test-only** value committed in `.env.test` (never the production secret) |
| `MONGODB_URI` | Overridden by `mongodb-memory-server` at runtime |
| `BREVO_TRANSPORT=mock` / `MAIL_MODE=mock` | Mailer returns a fake, no network |
| `RAZORPAY_MODE=mock` | Razorpay SDK replaced by a fake |
| `CLOUDINARY_MODE=mock` | Cloudinary replaced by a fake |
| `OTP_DEV_ECHO=true` | Returns the OTP in the response so automated tests can complete verification |
| `OTP_DEV_ECHO` must be **false in production** — enforced by a startup assertion. |

## 8. CI pipeline (planned)

```yaml
name: CI
on: [push, pull_request]
jobs:
  server:
    steps: checkout → setup-node(20) → npm ci → npm run lint → npm run typecheck
            → npm run test:unit -- --coverage → npm run test:integration → npm run build
  client: checkout → npm ci → lint → typecheck → test → vite build
  admin:  checkout → npm ci → lint → typecheck → test → vite build
  security: checkout → gitleaks detect → npm audit --audit-level=high (each workspace)
```

**Merge gates (all must pass):**
1. ESLint — zero errors (warnings tolerated but capped).
2. Type check — zero errors.
3. Unit + integration tests — 100% pass, coverage thresholds met.
4. Production build — succeeds for all three apps.
5. Secret scan — clean.
6. `npm audit` — no high/critical vulnerabilities.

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

- [ ] Register → email arrives → OTP works → wrong OTP rejected → expired OTP rejected.
- [ ] Login with a wrong password shows a generic error; the account locks after 5 attempts.
- [ ] Refresh token rotation works; reusing an old token logs the session out.
- [ ] Razorpay test checkout succeeds → membership activates; failed checkout → stays pending.
- [ ] Tampering with the payment signature in devtools does **not** activate a membership.
- [ ] QR code refreshes automatically; a screenshot of an old QR is rejected.
- [ ] Scanning the same QR twice does not create two attendance rows.
- [ ] A trainer cannot see another branch's roster (checked directly in the API and the UI).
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
