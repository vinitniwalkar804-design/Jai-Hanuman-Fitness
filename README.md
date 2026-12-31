# Jai Hanuman Fitness

A gym management platform with a public website, a member dashboard, and an administrator/trainer
back office, backed by a REST API and a realtime chat server.

> **Current status: Phases 0-5 delivered, plus trainer management, scheduling, chat and
> notifications.** The server has
> the MongoDB lifecycle, liveness/readiness endpoints, email/password authentication, role
> authorization, request hardening, catalogue/member APIs, subscription lifecycle, payment
> verification/webhooks, attendance/QR check-in and the authenticated `/api/v1/training` module
> (trainer directory, availability/slots, assignments and session booking). The client includes
> auth screens, a protected account page, live membership-plan pricing, checkout and billing
> history, the attendance QR/history screen and member/trainer training pages; the admin app
> includes role-gated login plus branch, plan, trainer, member, subscription, attendance
> roster/scanner, trainer availability/assignment/schedule management, a notification centre and an
> admin-only Reports & Analytics dashboard with CSV exports. Member/trainer chat is text-based and
> restricted to current assignments. Refunds, invoices, `/users` management and broader trainer
> branch-scoped console access are not implemented yet.

## Repository layout

```
Jai-Hanuman-Fitness/
├─ client/   React + Vite + TypeScript - public website + member dashboard
├─ admin/    React + Vite + TypeScript - administrator + trainer dashboard
├─ server/   Node.js + Express + TypeScript - REST API + realtime server
├─ docs/     Planning, architecture, database, API, security, testing and deployment docs
└─ .github/  CI workflows
```

Each package is an **independent npm project** with its own `package.json` and lockfile. They are
deployed separately (client and admin to Vercel, server to Render), so there is intentionally no
root npm workspace.

## Prerequisites

- Node.js **>= 20.19** (developed on Node 24)
- npm **11.x**
- Git

## Getting started

```bash
git switch dev

# Install each package
npm run install:all

# Run the API (http://localhost:5000)
npm run dev:server

# In separate terminals
npm run dev:client   # http://localhost:5173
npm run dev:admin    # http://localhost:5174
```

## Root scripts

| Script                                            | Purpose                                                |
| ------------------------------------------------- | ------------------------------------------------------ |
| `npm run install:all`                             | Install dependencies in `server/`, `client/`, `admin/` |
| `npm run dev:server` / `dev:client` / `dev:admin` | Start a package's dev server                           |
| `npm run lint`                                    | ESLint in all packages                                 |
| `npm run typecheck`                               | TypeScript check in all packages                       |
| `npm run test`                                    | Vitest in all packages                                 |
| `npm run build`                                   | Production build of all packages                       |
| `npm run format`                                  | Prettier across the repo                               |
| `npm run format:check`                            | Prettier check (CI-friendly)                           |

## Environment variables

Every package ships a `.env.example`. Copy it to `.env` locally and fill in values:

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
cp admin/.env.example admin/.env
```

- `.env` files are git-ignored and **must never be committed**.
- `VITE_*` variables are **public** - Vite inlines them into the browser bundle. Never put a
  server secret, API key, JWT secret or database URI in a `VITE_*` variable.
- Provider credentials are **not required** to run the scaffold or its tests.

See `docs/10-environment.md` for the full reference.

## Branching

- `main` - stable releases
- `dev` - integration branch (current working branch)
- `feature/<name>` - one change per branch, merged into `dev` via pull request

Weekly progress pushes happen on Friday; reviews happen on Saturday. See `docs/09-git-workflow.md`.

## Documentation

All planning and engineering documents live in `docs/`. Start with:

- `docs/02-architecture.md` - target architecture and stack decisions
- `docs/03-database.md` - MongoDB models, relationships and indexes
- `docs/04-api.md` - API modules, endpoints and authorization
- `docs/12-roadmap.md` - implementation phases and exit criteria
