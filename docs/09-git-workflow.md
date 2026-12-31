# 09 — Git Workflow

> **No Git repository has been initialised and no branches have been created.** Per the current
> phase instructions, Git setup is deferred to Phase 0. This document specifies the workflow to
> be followed once it is set up.

---

## 1. Branch model

```
main  ─────●────────────────────────────────────●────────►  (protected, stable releases)
            \                              /
dev   ──●───●───●───●───●───●───●───●───●───●───●──────────►  (protected, integration)
       │                          │
       └── feature/xyz ───────────┘
```

| Branch | Purpose | Deployment | Protection |
|--------|---------|-----------|-----------|
| `main` | Production-ready code | Auto-deploys to production | Required: PR + 1 approval + CI green; no direct pushes |
| `dev` | Integration branch | Auto-deploys to staging | Required: PR + CI green; no direct pushes |
| `feature/<module>-<short-description>` | One feature at a time | Preview only | No protection needed |

### Branch naming

```
feature/auth-otp-verification
feature/membership-plans-crud
feature/payments-razorpay-integration
fix/attendance-duplicate-checkin
chore/ci-workflow-lint
docs/api-reference-update
```

Rules: lowercase, hyphen-separated, `feature/` prefix for new work, `fix/` for bugs,
`chore/` for tooling, `docs/` for documentation. Always branch from the **latest `dev`**:

```bash
git switch dev
git pull --ff-only origin dev
git switch -c feature/<name>
```

## 2. Commit conventions

Follow **Conventional Commits**:

```
<type>(<scope>): <subject>

[optional body]
[optional footer]
```

| Type | Use for |
|------|---------|
| `feat` | New user-visible capability |
| `fix` | Bug fix |
| `docs` | Documentation only |
| `style` | Formatting only (no logic change) |
| `refactor` | Code restructure with no behaviour change |
| `perf` | Performance improvement |
| `test` | Adding or correcting tests |
| `build` | Build system, dependencies, config |
| `ci` | CI pipeline changes |
| `chore` | Maintenance tasks |

Scopes mirror the module names: `auth`, `members`, `plans`, `payments`, `attendance`,
`workouts`, `chat`, `notifications`, `enquiries`, `admin`, `client`, `docs`, `infra`.

Examples:

```
feat(payments): verify razorpay signature before activating subscription
fix(attendance): reject duplicate check-in for the same business day
docs(api): add authorization matrix for member endpoints
```

Keep the subject ≤ 72 characters, imperative mood, no trailing period.

## 3. Pull Request workflow

1. **Push the feature branch:**
   ```bash
   git push -u origin feature/<name>
   ```
2. **Open a PR into `dev`** (never directly into `main`).
3. **PR description template:**
   ```markdown
   ## What
   One-paragraph summary.

   ## Why
   Problem this solves / link to the issue or requirement ID (e.g. ADM-04).

   ## How
   Key implementation notes, data model changes, new env vars.

   ## Testing
   How this was verified (tests added, manual steps run).

   ## Checklist
   - [ ] Lint / type-check / tests / build pass locally
   - [ ] New env vars documented in docs/10-environment.md
   - [ ] API changes reflected in docs/04-api.md
   - [ ] No secrets or .env files committed
   - [ ] Screenshots added for UI changes
   ```
4. **CI must be green** before merge.
5. **At least one reviewer approval** is required for `dev` (self-review is not sufficient for
   anything beyond trivial docs changes).
6. **Merge method:** *Squash merge* into `dev` to keep the history readable:
   ```bash
   # GitHub: "Squash and merge"
   ```
   The squash commit message must follow Conventional Commits.
7. **Delete the feature branch** after merge.
8. **`dev` → `main` PR** is opened when the milestone is complete and staging is verified.

### Branch protection rules to configure on GitHub

| Branch | Rules |
|--------|-------|
| `main` | Require a PR; require 1 approval; require CI checks (lint, type-check, test, build, secret scan); require branches to be up to date; disallow force push; disallow deletion |
| `dev` | Require a PR; require CI checks; disallow force push; disallow deletion |

## 4. Weekly cadence

The team works on a Friday-push / Saturday-review rhythm:

| Day | Activity |
|-----|----------|
| Mon–Thu | Feature work, local commits, PRs opened into `dev` as they become reviewable |
| **Friday (weekly progress push)** | All in-progress branches are pushed; in-progress work is merged into `dev` behind a `WIP`/`draft` label **only** if it builds and its tests pass; a `dev` deploy is triggered; the week's progress is summarised in the PR/issue |
| **Saturday (team review)** | Review the week's merged work, demo completed features, triage the backlog, re-plan the next week, update the roadmap and this documentation set |

Rules for the Friday push:
- Nothing is force-pushed to `dev` or `main`.
- If a feature is incomplete, it stays behind a **draft PR** on `dev` with a clear "not ready for
  release" note, or it is merged into a `feature/` branch and left for the following week.
- A release is cut only from `main`, never from `dev` directly.

## 5. `.gitignore` policy

A root `.gitignore` covers all three workspaces:

```gitignore
# Dependencies
node_modules/
.pnp
.pnp.js

# Build output
dist/
build/
.output/
.vercel/
.next/
*.tsbuildinfo

# Environment / secrets  -- NEVER COMMIT THESE
.env
.env.*
!.env.example
*.pem
*.key
*.p12
*.keystore
service-account*.json

# Logs
logs/
*.log
npm-debug.log*
yarn-debug.log*
yarn-error.log*
pnpm-debug.log*

# Test / coverage artefacts
coverage/
.nyc_output/
playwright-report/
test-results/
blob-report/
.playwright/

# Local databases and uploads
*.db
*.sqlite
data/
uploads/

# Caches
.cache/
.vite/
.eslintcache
.stylelintcache
.temp/
tmp/

# Editor / OS
.vscode/*
!.vscode/extensions.json
.idea/
.DS_Store
Thumbs.db
desktop.ini

# Misc
*.pem
npm-debug.log*
.vscode
```

> **`.env.example` files ARE committed** — they contain variable names and empty placeholders only.

## 6. Required committed files (and files that must never be committed)

| Commit | Never commit |
|--------|--------------|
| `.gitignore`, `.editorconfig` | `.env`, `.env.local`, `.env.production` |
| `.env.example` (all three apps) | `node_modules/` |
| `package.json`, `package-lock.json` | `dist/`, `build/` |
| `README.md`, `docs/**` | `*.log` |
| ESLint / Prettier configs | Atlas connection strings |
| CI workflows | Razorpay / Brevo / Cloudinary keys |
| `vercel.json` | `JWT_SECRET` in any form |
| `render.yaml` (optional) | Screenshots containing real member data |
| Seed scripts that use **fake** data | `mongodb-memory-server` binaries cache |

## 7. Secret scanning

| Tool | Where | When |
|------|-------|------|
| `gitleaks` | GitHub Actions workflow with full history checkout | Every push and PR |
| Manual review of the diff | Reviewer | Every PR |
| Tracked `.env` guard | GitHub Actions workflow | Every push and PR |
| `dist/` secret-pattern scan | Manual local check, both SPAs | Before each release (not automated in CI) |

A leaked secret is treated as a **security incident**: rotate it immediately, then purge the
history (`git filter-repo`) — rotation first, cleanup second.

## 8. CI/CD environment protection

- CI runs without production secrets: lint, type-check, tests, builds, formatting, `gitleaks`, and a
  tracked-`.env` guard.
- Production secrets live only in Render, Vercel, Atlas, Brevo, and Razorpay dashboards. They are
  not stored in GitHub Actions secrets.
- This repository does not deploy from GitHub Actions and has no GitHub Environment approval gate.
  Vercel/Render Git integrations may be configured separately; the committed branch state is what
  they build.

## 9. Release tagging

```bash
git switch main
git pull --ff-only origin main
git tag -a v1.2.0 -m "Membership renewal + trainer chat"
git push origin v1.2.0
```

Semantic versioning:
- **MAJOR** — breaking API or model change.
- **MINOR** — new feature.
- **PATCH** — bug fix / copy change.

Release notes are written in the GitHub release body and mirrored into `docs/` if they change
behaviour.

## 10. Quick reference

```bash
# Start a feature
git switch dev && git pull --ff-only origin dev
git switch -c feature/my-feature

# Commit
git add -A && git commit -m "feat(scope): description"

# Push and open a PR into dev
git push -u origin feature/my-feature

# Update your branch with the latest dev
git switch dev && git pull --ff-only origin dev
git switch feature/my-feature
git rebase dev      # or: git merge dev

# After approval: squash-merge the PR into dev, then delete the branch
git switch dev && git pull --ff-only origin dev
git branch -d feature/my-feature
```

`dev` is the integration branch; `main` is the release branch; every change travels through a
reviewed pull request.
