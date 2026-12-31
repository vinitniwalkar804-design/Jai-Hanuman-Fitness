# 13 — Risks, Assumptions & Open Questions

> This register is **live**: each item should be reviewed at every Saturday team review and
> closed or re-prioritised. Owners are assigned once the team exists.

---

## 1. Risk register

Severity: **H** = could block the launch or cause data/security loss · **M** = degrades quality or
schedule · **L** = manageable.

| ID | Risk | Sev. | Likelihood | Mitigation | Owner | Status |
|----|------|:---:|:---:|-----------|-------|--------|
| R-01 | **Payment spoofing** — a client fakes a success callback and gains membership access without paying | H | M | Server-side HMAC verification + independent Razorpay API confirmation + amount/currency checks + no client-provided amount + idempotency. Unit + integration tests for tampered signatures | Backend | Mitigated for test-mode checkout; keep under review |
| R-02 | **Broken access control / IDOR** — a member or trainer reads or modifies another user's data | H | M | Service-layer ownership + branch scope on every query; an explicit role × route test matrix; whitelist filters only; audit logging; training assignment history restricted to the member, assigned trainer or admin | Backend | Partially mitigated (auth, admin catalogue/member, attendance self/staff and training history routes); broader member self-service and trainer-scoped routes open |
| R-03 | **Duplicate attendance** — double scanning creates two visits, corrupting stats and billing | M | H | Single-use short-lived hashed tokens + atomic `usedAt` claim + unique partial index; daily-limit failures do not consume the token | Backend | Mitigated — implemented and tested |
| R-04 | **Secret leakage into git** — credentials pushed to a public repository | H | L | `.gitignore` + `.env.example` only + gitleaks in CI and pre-commit + manual PR review + rotation procedure | DevOps | Open |
| R-05 | **OTP abuse / spam** — automated OTP requests burn the mail quota or lock out real users | M | M | Per-email and per-IP rate limits, attempt caps, cooldown, CSPRNG codes, hashed storage, CAPTCHA if abuse appears | Backend | Mitigated for email auth; monitor |
| R-06 | **User enumeration** — auth responses reveal whether an email is registered | M | M | Uniform responses and status codes for unknown vs known accounts on login/reset/OTP endpoints | Backend | Mitigated for auth |
| R-07 | **NoSQL injection** — operator injection via query/body objects | H | M | Zod `.strict()` schemas + reject-based request sanitizer + typed query construction | Backend | Mitigated for implemented routes |
| R-08 | **Render free-tier limits** — the service sleeps, times out, or runs out of memory; a 512 MB instance can be tight with `mongodb-memory-server` (dev only) and large aggregations | M | M | Pay for a Starter instance; keep aggregation queries index-backed; cap page sizes; never run test workloads in production | DevOps | Open |
| R-09 | **Atlas IP allow-list vs Render egress IP** — Render does not offer a static egress IP on all plans, forcing a wide IP allow-list on the database | M | M | Use a paid Render plan with a static outbound IP, or a private service; alternatively accept `0.0.0.0/0` with strong credentials and rate limiting on a free cluster — **documented as a deliberate, time-boxed trade-off** | DevOps | Open |
| R-10 | **Socket.IO does not scale past one instance** — load balancing breaks realtime delivery | M | M | Stay on a single instance in v1; document the Redis adapter migration path; use the HTTP message fallback if needed | Backend | Open — single-instance deployment required; Redis adapter not implemented |
| R-11 | **Scope creep** — the feature list is large for a small team; the schedule slips indefinitely | H | H | Enforce the phase order; treat the phase exit criteria as gates; defer the "deferred features" list in `11-feature-inventory.md` §10; no new scope without removing something | Team | Open |
| R-12 | **Insufficient test coverage for the auth/payment boundary** — the highest-risk code is the least tested | H | M | Mandatory unit + integration tests for auth, OTP, payment verification and attendance before those phases exit | Backend | Mitigated — auth, payment and attendance covered; expand under load/real-provider rehearsal |
| R-13 | **Single-developer bus factor** — knowledge concentrated in one person | M | M | Conventional structure; this documentation set; small PRs; a Saturday demo every week forces shared understanding | Team | Open |
| R-14 | **Free-tier quota exhaustion** — Brevo (300 emails/day), Cloudinary (25 credits/month), MongoDB Atlas M0 (shared), Vercel (100 GB bandwidth) | M | M | Track usage; move to paid tiers before launch limits are hit; add usage alerts in each console | DevOps | Open |
| R-15 | **Front–back contract drift** — the SPAs are built against a moving API | M | M | Freeze the API surface per phase; publish an OpenAPI document in Phase 9; contract tests; the SPAs use a single typed API client layer | Team | Open |
| R-16 | **Third-party sandbox differences** — Razorpay/Brevo test behaviour differs from production | M | M | Test-mode only in v1; keep all provider calls behind narrow interfaces with mocks; rehearse the production runbook before launch | Backend | Open |
| R-17 | **Timezone bugs in attendance** — a check-in near midnight is filed under the wrong business day | M | M | A single `istDateKey()` helper in IST used by every attendance path, with unit tests around midnight and month/year rollover | Backend | Mitigated — implemented and tested |
| R-18 | **Accidental production data in tests or demos** | M | L | Separate databases per environment; test fixtures only; a seeding script that refuses to run against a production URI | DevOps | Open |
| R-19 | **Phone-number formatting/validation mismatch** — members enter `98765 43210` vs `+919876543210`, causing duplicate-key errors | M | M | Normalise to a canonical E.164 form on write with a shared normaliser; validate at the schema layer; a friendly error on conflict | Backend | Open |
| R-20 | **Accessibility regressions in the admin tables** | L | M | Component tests with `axe`; semantic table markup (`scope="col"` on admin data-table headers); a keyboard-navigation pass before launch | Frontend | Partially mitigated; axe/keyboard pass still open |
| R-21 | **Analytics queries become slow as data grows** | M | M | Index-backed aggregations, date-range requirements on all report endpoints, page-size caps, and a monthly review of the slowest queries | Backend | Open |
| R-22 | **Environment drift between local, staging and production** | M | M | One `.env.example` per app; a startup validator; a documented manual promotion checklist; no manual edits without recording them | DevOps | Open |
| R-23 | **Razorpay webhooks unreachable locally** — the local feedback loop for the webhook path is broken | L | M | Use the client-driven `/payments/verify` path locally; provide a signed-payload `curl` runbook; test the webhook handler as a unit with a fixed secret | Backend | Mitigated by signed integration tests; local tunnel still needed for live rehearsal |
| R-24 | **Legal/compliance gaps** — no proper privacy policy, refund terms, or data-processing agreement | M | M | `GymSettings.policies` with editable text reviewed by the owner before launch; consent checkbox at registration; a `docs/` checklist for legal sign-off | Product | Open |
| R-25 | **Payment captured after the member cancels the pending checkout** — money may be captured while the subscription remains `cancelled`, with no automatic refund | M | L | Captured payments that cannot be applied are recorded as `reconciliation_required` (money preserved, no access granted); admins resolve via `GET/POST /payments/reconciliation`; no automatic refund | Backend | Mitigated — state machine + reconciliation workflow implemented and tested; refund execution remains a future manual/Phase-10 step |
| R-26 | **Invalid-webhook audit flooding** — signature failures create audit records without a webhook-specific rate limit or aggregate cap | L | M | Bounded per-IP webhook rate limiter, raw-body size cap (`413`), and a per-caller cap on invalid-signature audit entries per minute; the audit `entityId` bug that silently dropped these records is fixed | Backend | Mitigated — implemented and tested; production alerting on spikes is a follow-up |
| R-27 | **Private chat leakage** — an admin or unrelated member/trainer reads another pair's messages | H | L | Chat routes and socket events require member/trainer role and active-assignment participation on every operation; admin has no chat route or room; archived conversations remain history-only; message bodies render as text; client reconnect refreshes auth without retaining a logged-out socket | Backend | Mitigated — chat integration suite covers admin denial, ownership and archive blocking; client socket lifecycle test delivered, dedicated server socket-client test remains planned |
| R-28 | **Notification email failure blocks business workflows** — provider outage prevents bookings/messages from completing | M | M | `notifyUsers()` persists first, emits realtime notification, catches mail errors without message content and leaves `emailSent=false` for follow-up | Backend | Mitigated — implemented; provider alerting remains open |
| R-29 | **Stale training session transition** — two staff/member actions update the same session from an outdated status and double-book minutes | M | L | Status updates and reschedules re-read the document, require the expected previous status, and return `409 SESSION_CONFLICT`; ending an assignment cancels active sessions and releases minutes | Backend | Mitigated — implemented and covered by training integration tests |
| R-30 | **Stale authenticated UI after token refresh fails** — the SPA keeps showing protected screens after the server rejects the refresh | H | M | Billing/socket clients use bearer auth; both auth APIs notify subscribers when a failed refresh clears session state, and both auth contexts switch to `anonymous` | Frontend | Mitigated — implemented and covered by client/admin auth tests |
| R-31 | **Unsigned webhook header influences replay id** — a forged header could create or suppress replay records | M | L | Razorpay webhook event id is derived from the HMAC-verified raw body (payload event id, payload id, or body hash); unsigned `x-razorpay-event-id` is ignored | Backend | Mitigated — implemented and covered by payment integration tests |

---

## 2. Assumptions

| ID | Assumption | If false |
|----|------------|----------|
| A-01 | A single gym organisation operates 1–5 branches; no multi-tenancy is needed | Re-architect the data model to add a `Gym`/tenant key (significant) |
| A-02 | Trainers are employees managed by admins; trainers do not self-register | Add a trainer onboarding flow and an approval state |
| A-03 | MongoDB Atlas is available and the team can create a cluster and users | Blocked for everything — the highest-priority external dependency |
| A-04 | Brevo, Razorpay test mode and Cloudinary accounts can be created by the team | Fall back to local alternatives (SMTP relay, a mock gateway, local disk storage) — reduces realism |
| A-05 | Razorpay **test mode** is acceptable for demos and internal acceptance | Live mode requires business readiness, KYC, and a policy decision |
| A-06 | Members are comfortable with a QR code displayed on a phone at the gate | Manual check-in fallback is implemented for staff |
| A-07 | One membership per member at a time | Allow multiple concurrent subscriptions (schema and entitlement logic change) |
| A-08 | Prices are set by the admin in whole rupees | Keep prices as integers in paise (already designed) |
| A-09 | Attendance counts presence only; no capacity or session-booking logic | Add session slots and capacity limits |
| A-10 | The audience is primarily English with Indian formatting (INR, IST) | Localise currency/date formats; the UI already uses formatters |
| A-11 | A single developer (or a very small team) works part-time on this | Re-estimate the schedule; consider dropping Phase 9 analytics and Phase 12 E2E |
| A-12 | Node 20+ and npm are available locally and on Render | Adjust the runtime matrix |
| A-13 | The gym owner will supply real branding assets, plans, and pricing | The site ships with placeholders |
| A-14 | Coaches are willing to use a responsive web admin on a phone for QR scanning | Consider a small PWA wrapper for the trainer view |

---

## 3. Open questions

Each question names who should answer it and what it blocks.

| ID | Question | Owner | Blocks | Needed by |
|----|----------|-------|--------|-----------|
| Q-01 | How many branches at launch, and are their addresses/geocoordinates available? | Gym owner | `Branch` seeding, plan/branch scope | Phase 3 |
| Q-02 | Do plans differ per branch, or are they global with branch availability flags? | Gym owner | `MembershipPlan.branchIds` semantics | Phase 3 |
| Q-03 | Can a member hold active subscriptions at more than one branch? | Gym owner | `Subscription` uniqueness rules | Phase 4 |
| Q-04 | Are personal-training sessions bundled into tiers or sold separately? | Gym owner | `MembershipPlan` fields, pricing | Phase 3 |
| Q-05 | How many check-ins per day are allowed, and what is the grace period after plan expiry? **Current defaults: `MAX_CHECKINS_PER_DAY=1`, `ATTENDANCE_GRACE_HOURS=2`; owner confirmation still needed before launch** | Gym owner | `Attendance` dedupe index + `MAX_CHECKINS_PER_DAY` | Phase 5 |
| Q-06 | What is the cancellation and refund policy (window, percentage, admin override)? | Gym owner | Subscription cancellation + refunds | Phase 4 |
| Q-07 | Is email-only OTP acceptable, or is SMS required for login? | Gym owner | Brevo vs an SMS provider | Phase 2 |
| Q-08 | Should trainers be able to create accounts for other trainers? | Gym owner | `/users` permission matrix | Phase 3 |
| Q-09 | ~~TypeScript for the server, or JavaScript + JSDoc?~~ **Resolved: TypeScript for all three packages** (see `07-testing.md` §2.1) | Tech lead | Phase 0/1 scaffolding | Phase 0 |
| Q-10 | Should the public site be multilingual (Hindi/English)? | Gym owner | Content model, i18n library | Phase 10 |
| Q-11 | Are members allowed to cancel a renewal themselves, or only admins? | Gym owner | `/subscriptions/:id/cancel` authorization | Phase 4 |
| Q-12 | Does the gym need GST/invoice numbering and tax display on receipts? | Gym owner | `Payment.invoiceNo`, `GymSettings.paymentRules` | Phase 4 |
| Q-13 | Should a member's QR be branch-bound or valid at any branch? **Implemented as home-branch-bound via `QrToken.branch`; revisit if cross-branch scanning is required** | Gym owner | `QrToken.branch` validation | Phase 5 |
| Q-14 | Who can refund a payment, and is a second approval needed? | Gym owner | Refund authorization + audit policy | Phase 4 |
| Q-15 | What data must appear on the admin dashboard's home page? | Gym owner | Analytics KPI selection | Phase 9 |
| Q-16 | Is a mobile app ever required, or is responsive web acceptable? | Gym owner | Scope | Phase 10 |
| Q-17 | Which email templates need to be sent in Marathi/Hindi? | Gym owner | Brevo template list | Phase 2 |
| Q-18 | Should trainers have access to member medical notes? | Gym owner (privacy) | Field projection rules | Phase 3 |
| Q-19 | Is the deployment expected to be a single-region setup, and where is the gym located? | Gym owner | Render/Atlas region selection | Phase 12 |
| Q-20 | Who are the initial admin accounts, and how are their passwords bootstrapped? | Tech lead | First-run admin provisioning | Phase 3 |
| Q-21 | How are trainer user accounts created and invited before an admin attaches a trainer profile? | Tech lead | Trainer onboarding; current UI requires an existing active, verified user | Phase 3 |
| Q-22 | What cadence and channels should membership reminders use? `membership.reminder` notifications and the existing mail adapter are supported, but no scheduled expiry/reminder job is mounted | Gym owner | Automated renewal reminders; current phase ships chat and training notifications only | Phase 7 / 4 |

---

## 4. Risk review cadence

| When | Action |
|------|--------|
| Every Saturday review | Re-score open risks; close, mitigate, or accept each one explicitly |
| Before each phase exit | Confirm the phase's specific risks are closed or have an accepted workaround |
| Before production launch | Full re-read of `06-security.md` §13 and `08-deployment.md` §9 |
| After any incident | Add a new risk entry and a regression test for it |

---

## 5. Explicit non-goals for v1

Restating these so they are not silently reintroduced:

- Live payment mode.
- Native mobile apps.
- Multi-tenancy / white-label.
- Payroll, accounting, or tax filing integrations.
- Biometric or hardware turnstile integration.
- Real-time voice/video calling.
- Admin access to private member↔trainer chat.
- Offline-first mobile operation.
- Automated marketing journeys.
- Multi-currency support.
