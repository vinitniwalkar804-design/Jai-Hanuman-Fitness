# Client - public website and member dashboard

React + Vite + TypeScript scaffold for the public gym website and member dashboard.

## Status

Repository foundation only. No business features, API calls, authentication, or database access
are implemented in this phase.

## Commands

```bash
npm install
npm run dev        # Vite dev server
npm run build      # type-check (project references) + production build
npm run preview    # serve the production build locally
npm run lint       # ESLint
npm run typecheck  # tsc -b
npm run test       # Vitest (jsdom)
```

## Environment

Copy `.env.example` to `.env` and adjust local values. All `VITE_*` variables are public and are
inlined into the browser bundle - never store a secret in one. See `docs/10-environment.md`.
