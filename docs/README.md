# Jai Hanuman Fitness — Documentation Index

Status: **Phases 0-9 delivered locally; Phase 10 final QA completed locally; nothing deployed.** The platform includes the repository/tooling foundation, database/auth stack, catalogue/member profiles, subscription lifecycle with Razorpay test-mode checkout/reconciliation, QR attendance, trainer scheduling and chat/notifications, plus admin Reports & Analytics with CSV exports. Phase 10 hardened billing auth, socket/session expiry sync, signed webhook idempotency, training session concurrency, trainer-booking buffers, attendance statistics bounds, IST correction times and admin pagination. Refunds, invoices, Cloudinary uploads, `/users` management and broader trainer branch-scoped console access are not implemented. Deployment configs are prepared in `client/vercel.json`, `admin/vercel.json`, and `docs/08-deployment.md`, but no hosted build or smoke test has been performed.

This directory holds all planning, requirements, architecture, data-model, API, security,
testing, and deployment documentation for the Jai Hanuman Fitness platform.

| # | Document | Purpose |
|---|----------|---------|
| 01 | [Requirements & Scope](./01-requirements.md) | Business context, personas, functional/non-functional requirements, out-of-scope |
| 02 | [System Architecture](./02-architecture.md) | Target structure, stack decisions, runtime topology, request/chat flows |
| 03 | [Database Design](./03-database.md) | Mongoose model catalogue, fields, relationships, indexes |
| 04 | [API Specification Plan](./04-api.md) | REST module groups, endpoints, authorization matrix, error format |
| 05 | [Third-Party Integrations](./05-integrations.md) | Brevo, Razorpay, Cloudinary, QR attendance, Socket.IO |
| 06 | [Security Strategy](./06-security.md) | Threat model, controls, middleware chain, secrets policy |
| 07 | [Testing Strategy](./07-testing.md) | Test pyramid, tooling, coverage targets, CI gates |
| 08 | [Deployment Plan](./08-deployment.md) | Vercel / Render / Atlas topology, release steps, rollback |
| 09 | [Git Workflow](./09-git-workflow.md) | Branching model, PR conventions, cadence, .gitignore policy |
| 10 | [Environment Variables](./10-environment.md) | Complete env var reference (names + purpose only, no values) |
| 11 | [Feature Inventory](./11-feature-inventory.md) | Full feature catalogue with module IDs and phase mapping |
| 12 | [Implementation Roadmap](./12-roadmap.md) | Phases, dependencies, critical path, milestone exit criteria |
| 13 | [Risks, Assumptions, Open Questions](./13-risks-and-open-questions.md) | Tracked risks with mitigations, assumptions to validate |

## Reading order for new contributors

1. `01-requirements.md` — understand *what* the product does.
2. `02-architecture.md` — understand *how* it is built.
3. `03-database.md` — understand *where* the data lives.
4. `04-api.md` — understand *how* clients talk to the server.
5. `12-roadmap.md` — understand *what to build next*.

## Conventions used in this repo

- **Status labels:** `PLANNED` → `IN PROGRESS` → `IMPLEMENTED` → `VERIFIED`.
  A feature may only be marked `VERIFIED` when it has been implemented **and** exercised by an
  automated test that passes in CI. At present health/readiness, the database foundation, the
  initial models, the core `/auth` flows, role enforcement, request IDs, request sanitisation,
  bounded route-specific auth and attendance rate limits, auth/catalogue/member/subscription/payment/
  attendance audit events, the client/admin auth session modules, the auth screens/guards, admin
  catalogue/member pages, public plan pricing, subscription lifecycle, Razorpay test-mode payment
  verification/webhooks and the member QR/check-in and staff scanner/roster flows are covered by
  automated tests.
- **Environment variables** are referenced by `UPPER_SNAKE_CASE` name only. Real values live in
  untracked `.env` files (local) and platform secret stores (hosted). See `10-environment.md`.
- **Module IDs** (`PUB-*`, `MEM-*`, `ADM-*`, `API-*`, `DB-*`) are stable references used across
  the inventory, roadmap, and API docs.

## Current repository state (after Phase 10 final QA)

- Working directory: `V:\Jai-Hanuman-Fitness` (root of the project).
- Three independent packages: `client/`, `admin/`, `server/`.
- TypeScript is used in all three packages (Q-09 resolved).
- Foundation, database and authentication are implemented: health/readiness routes, the MongoDB
  connection lifecycle, `User` + auth security models and the initial domain models, email
  verification, login/lockout, refresh rotation/reuse detection, password reset, role
  authorization, request IDs, request sanitisation, bounded route-specific auth rate limiting and
  auth audit events.
- Admin branch, membership-plan, trainer-profile, member-profile, subscription and payment
  reconciliation management are implemented with audit events and tests. The client includes auth
  screens, a protected account page, live plan pricing, checkout and billing history; the admin
  console includes a subscription lifecycle page and a payments/reconciliation page. A capture that
  cannot be safely applied is recorded as `reconciliation_required` rather than lost, and resolved
  through an idempotent admin workflow. The client has an attendance QR/history page with self
  check-in/check-out; the admin console has attendance roster, manual check-in, scanner, correction
  and filter flows. Trainer scheduling, text chat, notifications and admin Reports & Analytics are
  implemented. Phase 10 also added admin payments/subscriptions pagination, scoped table headers,
  IST attendance correction fields, reschedule input validation and regression coverage for billing
  auth, socket/session expiry and signed webhook replay. Refunds, invoices, Cloudinary uploads,
  `/users` management and broader trainer branch scoping are not implemented.

- Git repository initialized with `main` and `dev` branches.
