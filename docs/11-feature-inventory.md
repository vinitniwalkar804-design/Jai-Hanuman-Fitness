# 11 — Feature Inventory

Every feature is listed with a stable ID, its layer, its dependencies, and the phase in which it
is planned. Phase 0-2 delivered the platform shell and email/password authentication stack; the
Phase 3 catalogue slice delivered branch, membership-plan and trainer-profile management plus the
admin member-profile workflow; Phase 4 delivered the subscription lifecycle and Razorpay test-mode
checkout; Phase 5 delivered QR attendance across the server, member client and admin console. The
trainer management and scheduling module is now delivered across all three packages under
`/api/v1/training`. Authenticated chat, persistent notifications and the client/admin notification
centres are delivered; refunds, invoices and workouts remain planned. The **S/C/A columns identify
target layers, not completion**.

Delivered slices:

- Public/client auth: registration, email verification, login, forgot/reset password, protected
  identity account page and sign-out.
- Admin auth: role-gated login, route guards and sign-out.
- Admin catalogue: branch, membership-plan, trainer-profile and member-profile management,
  including search, pagination, status changes, branch assignments, eligibility checks and audit
  events.
- Public pricing: membership page reads active plans, shows INR pricing/duration/features and
  handles loading, empty and unavailable states.
- Member billing: pending subscription creation, expired-subscription renewal, cancellation,
  Razorpay test-mode checkout, signature verification and payment history.
- Admin subscriptions: paginated list/filter, detail, manual activation, pause/resume, cancellation,
  notes and expiring-soon view.
- Attendance: member QR issue/rotate/revoke, self check-in/check-out, current status, visit history
  and stats; staff QR scanner with camera/manual fallback, branch roster, manual check-in,
  correction and filters. Raw QR tokens are never stored; only SHA-256 digests are persisted.
- Payments: server-side order creation with idempotency, signed verification, raw-body webhook
  handling with rate limiting/body-size caps, replay protection, a shared capture state machine
  (`reconciliation_required` for unappliable captures), an admin reconciliation report + idempotent
  safe-repair run, and an admin payment list. Refunds and invoices are not implemented.
- Trainer management and scheduling: authenticated trainer directory, per-trainer availability with
  weekly slots and dated exceptions, bookable slot previews, one active assignment per member,
  member requests and staff bookings, role-restricted status/reschedule workflows, busy-minute
  conflict indexes and audited changes. Admin screens cover availability, assignments and the daily
  schedule; member `/training` and trainer `/trainer` pages are guarded by `RequireAuth` and
  `RequireTrainer`.
- Chat and notifications: assignment-scoped member↔trainer conversations, REST history plus
  Socket.IO message/read/typing/presence events, idempotent sends, archived history after assignment
  end, user-owned persistent notifications, admin notification-only visibility, and existing mail
  adapter delivery that never fails the originating workflow.
- Platform/security: request IDs, reject-based input sanitisation, bounded route-specific auth rate
  limits, and authentication, catalogue/member-profile, subscription/payment, attendance and
  training audit events.
- Domain support: `User`, refresh sessions, OTP/reset records, `AuditLog`, `Branch`,
  `MembershipPlan`, `TrainerProfile`, `Member`, `Subscription`, `Payment`,
  `PaymentWebhookEvent`, `Attendance`, `QrToken`, `TrainerAvailability`, `TrainerAssignment`,
  `TrainingSession`, `Conversation`, `Message` and `Notification`; attendance, training, chat and
  notification workflows are implemented end-to-end, while workout and enquiry workflows are not.

Legend: **S** = server, **C** = client, **A** = admin.

---

## 1. Public website (C)

| ID | Feature | S | C | Depends on | Phase |
|----|---------|:-:|:-:|-----------|:---:|
| PUB-01 | Home page (hero, highlights, CTAs, plan/trainer previews) | — | ✔ | Plans, Trainers, Branches (public reads) | 10 |
| PUB-02 | About page | — | ✔ | Settings (public subset) | 10 |
| PUB-03 | Facilities page | — | ✔ | Branches, Settings | 10 |
| PUB-04 | Branches page (list + detail) | ✔ | ✔ | `Branch` | 10 |
| PUB-05 | Contact page + contact form | ✔ | ✔ | `Enquiry`, Settings | 10 |
| PUB-06 | Membership plans & pricing page | ✔ | ✔ | `MembershipPlan` | 10 |
| PUB-07 | Trainer profiles | ✔ | ✔ | `TrainerProfile` | 10 |
| PUB-08 | Exercise library (search + filters) | ✔ | ✔ | `Exercise` | 10 |
| PUB-09 | BMI calculator | — | ✔ | Member height/weight | 10 |
| PUB-10 | Enquiry form (validated, rate-limited) | ✔ | ✔ | `Enquiry` | 8 |
| PUB-11 | Registration + email verification (does not create `Member` yet) | ✔ | ✔ | `User`, `OtpRecord`, Brevo | 2 |
| PUB-12 | Login | ✔ | ✔ | `User`, JWT | 2 |
| PUB-13 | Password recovery | ✔ | ✔ | `OtpRecord`, Brevo | 2 |
| PUB-14 | Privacy / Terms / Refund policy pages | ✔ | ✔ | `GymSettings.policies` | 10 |
| PUB-15 | Responsive layout, navigation, footer, SEO meta | — | ✔ | — | 10 |
| PUB-16 | Global error boundary, loading skeletons, 404 page | — | ✔ | — | 10 |
| PUB-17 | Accessibility pass (labels, focus, contrast) | — | ✔ | — | 11 |

## 2. Member dashboard (S + C)

| ID | Feature | S | C | Depends on | Phase |
|----|---------|:-:|:-:|-----------|:---:|
| MEM-01 | Profile view/edit (allow-listed fields) | ✔ | ✔ | `User`, `Member` | 2 / 10 |
| MEM-02 | Fitness profile (height, weight, goal, emergency contact) | ✔ | ✔ | `Member` | 3 / 10 |
| MEM-03 | Membership card (plan, status, expiry, days left) | ✔ | ✔ | `Subscription` | 4 / 10 |
| MEM-04 | Membership renewal + payment (Razorpay test) | ✔ | ✔ | `Subscription`, `Payment`, Razorpay | 4 / 10 |
| MEM-05 | Payment history + invoice view | ✔ | ✔ | `Payment` | 4 / 10 |
| MEM-06 | Live QR for attendance | ✔ | ✔ | `QrToken`, `Attendance` | 5 / 10 |
| MEM-07 | Attendance calendar + statistics | ✔ | ✔ | `Attendance` | 5 / 10 |
| MEM-08 | Exercise browsing + assigned workout plan | ✔ | ✔ | `Exercise`, `WorkoutPlan` | 6 / 10 |
| MEM-09 | Workout logging | ✔ | ✔ | `WorkoutLog` | 6 / 10 |
| MEM-10 | Trainer chat | ✔ | ✔ | `Conversation`, `Message`, `TrainerAssignment`, Socket.IO | 7 / 10 |
| MEM-11 | Dashboard statistics + notifications summary | ✔ | ✔ | `Subscription`, `Attendance`, `Notification` | 7 / 10 |
| MEM-12 | Notification centre | ✔ | ✔ | `Notification` | 7 / 10 |
| MEM-13 | Body-progress / BMI tracking over time | ✔ | ✔ | `Member` history | 6 / 10 |
| MEM-14 | Notification preferences | ✔ | ✔ | `User.notificationPreferences` | 7 / 10 |
| MEM-15 | Trainer assignment, slot booking, reschedule/cancel | ✔ | ✔ | `TrainerAvailability`, `TrainerAssignment`, `TrainingSession` | 5 / 10 |

## 3. Admin & trainer dashboard (S + A)

| ID | Feature | S | A | Depends on | Phase |
|----|---------|:-:|:-:|-----------|:---:|
| ADM-01 | Role-based login and route guards | ✔ | ✔ | JWT, roles | 2 / 11 |
| ADM-02 | Branch scoping for trainers and admins | ✔ | ✔ | `TrainerProfile.branches` | 2 / 11 |
| ADM-03 | Branch management (CRUD, facilities, images) | ✔ | ✔ | `Branch`, Cloudinary | 3 / 11 |
| ADM-04 | Member management (search, edit, status, assign) | ✔ | ✔ | `Member`, `User` | 3 / 11 |
| ADM-05 | Trainer management (profiles, specialisations, branches) | ✔ | ✔ | `TrainerProfile` | 3 / 11 |
| ADM-06 | Membership plan management | ✔ | ✔ | `MembershipPlan` | 3 / 11 |
| ADM-07 | Subscription management (activate, extend, cancel) | ✔ | ✔ | `Subscription` | 4 / 11 |
| ADM-08 | Exercise management with media | ✔ | ✔ | `Exercise`, Cloudinary | 6 / 11 |
| ADM-09 | Workout plan builder + assignment | ✔ | ✔ | `WorkoutPlan`, `Exercise` | 6 / 11 |
| ADM-10 | Attendance management (roster, manual, QR scan) | ✔ | ✔ | `Attendance`, `QrToken` | 5 / 11 |
| ADM-11 | Payment records + refunds | ✔ | ✔ | `Payment`, Razorpay | 4 / 11 |
| ADM-12 | Enquiry pipeline | ✔ | ✔ | `Enquiry` | 8 / 11 |
| ADM-13 | Analytics dashboard | ✔ | ✔ | `/api/v1/analytics/*` aggregations | 9 / 11 |
| ADM-14 | CSV exports | ✔ | ✔ | In-house serializer + strict analytics filters | 9 / 11 |
| ADM-15 | User & role administration | ✔ | ✔ | `User` | 2 / 11 |
| ADM-16 | Notification centre (read-only history) | ✔ | ✔ | `Notification` | 7 / 11 |
| ADM-17 | Audit log viewer | ✔ | ✔ | `AuditLog` | 9 / 11 |
| ADM-18 | Gym settings (branding, policies, rules) | ✔ | ✔ | `GymSettings` | 9 / 11 |
| ADM-19 | Trainer availability, assignments and schedule | ✔ | ✔ | `TrainerAvailability`, `TrainerAssignment`, `TrainingSession` | 5 / 11 |

## 4. Platform / backend (S)

| ID | Feature | S | Depends on | Phase |
|----|---------|:-:|-----------|:---:|
| PLT-01 | Express app factory, config, structured logging | ✔ | — | 1 |
| PLT-02 | Mongo connection + graceful shutdown | ✔ | `MONGODB_URI` | 1 |
| PLT-03 | Error handling + not-found + request IDs | ✔ | — | 1 |
| PLT-04 | Zod validation middleware | ✔ | — | 1 |
| PLT-05 | Rate limiting middleware | ✔ | — | 1 |
| PLT-06 | Helmet / CORS / security headers | ✔ | — | 1 |
| PLT-07 | Health & readiness endpoints | ✔ | — | 1 |
| PLT-08 | Request logging + secret redaction | ✔ | — | 1 |
| PLT-09 | Audit log service | ✔ | `AuditLog` | 1 / 9 |
| PLT-10 | Pagination + filtering + sorting helpers | ✔ | — | 1 |
| PLT-11 | Scheduled jobs (expiry marking, reminders) | ✔ | `Subscription` | 4 / 7 |
| PLT-12 | CSV export service | ✔ | — | 9 |
| PLT-13 | Socket.IO server, rooms, presence | ✔ | Socket.IO | 7 |
| PLT-14 | Cloudinary upload service | ✔ | Cloudinary | 6 |
| PLT-15 | Brevo mailer service | ✔ | Brevo | 2 |
| PLT-16 | Razorpay order/verify/refund service | ✔ | Razorpay | 4 |
| PLT-17 | QR token service | ✔ | `QrToken` | 5 |
| PLT-18 | Analytics aggregation service | ✔ | Aggregations | 9 |
| PLT-19 | Training eligibility, ownership and slot-conflict services | ✔ | Training models | 5 |

## 5. Database models

See `03-database.md` for full field-level detail. IDs: `DB-01`…`DB-24`.

| ID | Model | Phase | Notes |
|----|-------|:---:|-------|
| DB-01 | `User` | 1 | Identity, roles, credentials |
| DB-02 | `Member` | 3 | Admin profile workflow implemented; self-service/trainer scope pending |
| DB-03 | `TrainerProfile` | 3 | Catalogue slice implemented |
| DB-04 | `Branch` | 3 | Catalogue slice implemented |
| DB-05 | `MembershipPlan` | 3 | Catalogue slice implemented |
| DB-06 | `Subscription` | 4 | Membership ledger |
| DB-07 | `Payment` | 4 | Money ledger |
| DB-08 | `Attendance` | 5 | Visit ledger |
| DB-09 | `QrToken` | 5 | Short-lived attendance credential |
| DB-10 | `Exercise` | 6 | Exercise catalogue |
| DB-11 | `WorkoutPlan` | 6 | Routine templates + assignments |
| DB-12 | `WorkoutLog` | 6 | Member session logs |
| DB-13 | `Enquiry` | 8 | Leads |
| DB-14 | `OtpRecord` | 2 | OTP lifecycle |
| DB-15 | `Notification` | 7 | In-app notifications |
| DB-16 | `Conversation` | 7 | One active-assignment conversation per member/trainer pair |
| DB-17 | `Message` | 7 | Idempotent, persisted chat messages |
| DB-18 | `RefreshToken` | 2 | Rotating sessions |
| DB-19 | `AuditLog` | 1 | Auth event trail now; privileged mutations later |
| DB-20 | `GymSettings` | 9 | Singleton configuration |
| DB-21 | `PasswordResetToken` | 2 | Single-use reset link |
| DB-22 | `TrainerAvailability` | 5 | Weekly slots + dated exceptions, IST slot minutes |
| DB-23 | `TrainerAssignment` | 5 | One active assignment per member (partial unique index) |
| DB-24 | `TrainingSession` | 5 | Slot booking, status transitions and busy-minute indexes |

## 6. Security features

See `06-security.md`. Implementation phase mapping:

| Control | Phase |
|---------|:---:|
| Password hashing (bcrypt cost 12), policy validation | 2 |
| JWT access/refresh with rotation + reuse detection | 2 |
| Role guards + branch scoping + ownership checks | 2 |
| Zod validation + reject-based request sanitizer | 1 |
| Centralised error handling, no stack leaks | 1 |
| Request IDs (validated input, UUID fallback) | 1 |
| Auth rate limiting (per IP + hashed identity); global/OTP/enquiry/upload limits later | 1 / 2 |
| Helmet, CORS allow-list, HSTS, cookie hardening | 1 |
| OTP expiry/attempts/single-use/no-enumeration | 2 |
| Password reset single-use + expiry | 2 |
| Payment signature verification + server-side confirmation + idempotency | 4 |
| QR token single-use + expiry + atomic claim + dedupe index | 5 |
| Bearer auth on all training routes + staff/trainer ownership + member eligibility checks | 5 |
| Unique busy-minute indexes for trainer/member slot conflict + reschedule audit | 5 |
| Socket.IO handshake auth, per-event participant checks, message/typing limits and user-scoped notification delivery | 7 |
| Upload mime/size validation | 6 |
| Auth, catalogue, member-profile and training audit events delivered; remaining privileged mutations later | 1 / 2, 3, 5, 9 |
| Secret scanning in CI + `.gitignore` | 0 |
| Environment validation with production guard rails | 1 |

## 7. Testing features

| Suite | Phase |
|-------|:---:|
| Vitest + Supertest + mongodb-memory-server harness | 1 |
| Unit tests for utils and services | 1 onward, continuous |
| Integration tests for every API module | 2 onward, continuous |
| Authorization matrix test | 2 |
| Payment verification unit + integration tests | 4 |
| Attendance duplicate/expiry integration tests | 5 |
| Training lifecycle/assignment/overlap/reschedule integration suite (4 passing tests) | 5 |
| Chat/notification integration suite delivered; dedicated socket-client authorization test remains planned | 7 |
| Auth UI, catalogue and member-profile integration/component tests delivered; remaining business tests | 2, 3, 10, 11 |
| Playwright E2E (5 journeys) | 12 |
| CI pipeline with all merge gates | 0 |
| Coverage reporting and thresholds | 0 |

## 8. Deployment features

| Item | Phase |
|------|:---:|
| Root `.gitignore` + per-workspace `.gitignore` | 0 |
| GitHub Actions CI | 0 |
| `vercel.json` (SPA rewrites + headers) for both SPAs | 10, 11 |
| Render service configuration + health check | 1 |
| Atlas cluster provisioning + access list + backups | 0 |
| Environment setup in Render / Vercel dashboards | 12 |
| Secret scanning (gitleaks) in CI | 0 |
| Release tagging + rollback rehearsal | 12 |

## 9. Cross-feature dependency map

```
                ┌──────────────┐
                │  PLT-01..08  │  Foundation (config, db, middleware, errors)
                └──────┬───────┘
                       │
        ┌──────────────┼──────────────┐
        ▼              ▼              ▼
  ┌───────────┐  ┌──────────┐  ┌────────────┐
  │ DB-01     │  │ DB-04    │  │ DB-05      │
  │ User      │  │ Branch   │  │ Plan       │
  │ DB-14     │  │ DB-03    │  │            │
  │ OTP       │  │ Trainer  │  └─────┬──────┘
  │ DB-18     │  │ DB-02    │        │
  │ Refresh   │  │ Member   │        ▼
  └─────┬─────┘  └────┬─────┘  ┌────────────┐
        │              │        │ DB-06      │
        │              │        │ Subscription│
        │              │        │ DB-07      │
        │              │        │ Payment    │
        │              │        └─────┬──────┘
        │              │              │
        │              ▼              ▼
        │        ┌────────────────────────┐
        │        │ DB-08 Attendance       │◄── DB-09 QrToken
        │        │ DB-12 WorkoutLog       │◄── DB-10 Exercise
        │        │                        │◄── DB-11 WorkoutPlan
        │        └───────────┬────────────┘
        │                    │
        │                    ▼
        │        ┌────────────────────────┐
        │        │ DB-15 Notification      │
        │        │ DB-16 ChatRoom          │◄── DB-17 ChatMessage
        │        └────────────────────────┘
        │
        └──► DB-13 Enquiry ──► (conversion) ──► DB-02 Member
```

**Critical path to a working member purchase:** PLT-01..08 → DB-01/14/18 → DB-04/05 →
DB-02/06/07 (with Razorpay) → DB-08/09 (attendance).

**Critical path to a working trainer workflow:** PLT-01..08 → DB-01/18 → DB-04/03 →
DB-08/09 (QR scan) → DB-22/23/24 (availability, assignments, sessions) → DB-11/10 (workouts) →
DB-16/17 (chat).

## 10. Explicitly deferred features

| Feature | Reason | Revisit |
|---------|--------|---------|
| Live payment mode | Test mode only in v1 per requirement | After business launch |
| Mobile native apps | Responsive web-first | Phase 3+ |
| Trainer payouts / payroll | Outside scope | Phase 3+ |
| Nutrition plan builder | Bundled as a plan feature flag only | Phase 2+ |
| Multi-tenant support | Single organisation | Phase 3+ |
| Redis-backed rate limiting + Socket.IO adapter | Single-instance deployment | When scaled horizontally |
| Sentry error reporting | Optional | Phase 2 |
| Two-factor authentication for admins | Not required in v1 | Phase 2 |
| Attendance via biometric devices | Not required in v1 | Phase 3+ |
| WhatsApp/SMS notifications | Brevo email only in v1 | Phase 2 |
