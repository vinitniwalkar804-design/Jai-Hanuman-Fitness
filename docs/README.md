# Jai Hanuman Fitness — Documentation Index

Status: **Phase 0 complete — repository and tooling foundation. No business features are implemented.**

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
  automated test that passes in CI. At present only the scaffold health route and landing pages
  are verified.
- **Environment variables** are referenced by `UPPER_SNAKE_CASE` name only. Real values live in
  untracked `.env` files (local) and platform secret stores (hosted). See `10-environment.md`.
- **Module IDs** (`PUB-*`, `MEM-*`, `ADM-*`, `API-*`, `DB-*`) are stable references used across
  the inventory, roadmap, and API docs.

## Current repository state (as of Phase 0 completion)

- Working directory: `V:\Jai-Hanuman-Fitness` (root of the project).
- Three independent packages: `client/`, `admin/`, `server/`, each verified by lint, type-check,
  test and build.
- TypeScript is used in all three packages (Q-09 resolved).
- Only scaffold features exist: `GET /api/v1/health` and a landing page per SPA. No authentication,
  database models, payments, attendance or chat.
- Git repository initialized with `main` and `dev` branches.
