# Server - REST API and realtime

Node.js + Express + TypeScript scaffold for the Jai Hanuman Fitness API.

## Status

Repository foundation only. No authentication, database models, payment flows, attendance, chat,
or other business features are implemented in this phase. The only route is a health check.

## Commands

```bash
npm install
npm run dev        # tsx watch
npm run build      # compile to dist/
npm start          # run the compiled server
npm run lint       # ESLint
npm run typecheck  # tsc --noEmit
npm run test       # Vitest + Supertest
```

The server listens on `PORT` (default `5000`).

## Endpoints in this phase

| Method | Path             | Purpose                                                            |
| ------ | ---------------- | ------------------------------------------------------------------ |
| GET    | `/api/v1/health` | Liveness response with service name, version, uptime and timestamp |

## Environment

Copy `.env.example` to `.env` for local development. Provider credentials are not required to run
the scaffold or its tests. Never commit `.env`. See `docs/10-environment.md`.
