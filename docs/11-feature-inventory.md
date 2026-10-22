# 11 — Feature Inventory

Every feature is listed with a stable ID, its layer, its dependencies, and the phase in which it
is planned. **All statuses are `PLANNED`** — nothing has been implemented or verified.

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
| PUB-11 | Registration + OTP verification | ✔ | ✔ | `User`, `Member`, `OtpRecord`, Brevo | 2 |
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
| MEM-10 | Trainer chat | ✔ | ✔ | `ChatRoom`, `ChatMessage`, Socket.IO | 7 / 10 |
| MEM-11 | Dashboard statistics + notifications summary | ✔ | ✔ | `Subscription`, `Attendance`, `Notification` | 7 / 10 |
| MEM-12 | Notification centre | ✔ | ✔ | `Notification` | 7 / 10 |
| MEM-13 | Body-progress / BMI tracking over time | ✔ | ✔ | `Member` history | 6 / 10 |
| MEM-14 | Notification preferences | ✔ | ✔ | `User.notificationPreferences` | 7 / 10 |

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
| ADM-13 | Analytics dashboard | ✔ | ✔ | Aggregations over all collections | 9 / 11 |
| ADM-14 | CSV exports | ✔ | ✔ | `json2csv` | 9 / 11 |
| ADM-15 | User & role administration | ✔ | ✔ | `User` | 2 / 11 |
| ADM-16 | Notification broadcast | ✔ | ✔ | `Notification`, Brevo | 7 / 11 |
| ADM-17 | Audit log viewer | ✔ | ✔ | `AuditLog` | 9 / 11 |
| ADM-18 | Gym settings (branding, policies, rules) | ✔ | ✔ | `GymSettings` | 9 / 11 |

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

## 5. Database models

See `03-database.md` for full field-level detail. IDs: `DB-01`…`DB-20`.

| ID | Model | Phase | Notes |
|----|-------|:---:|-------|
| DB-01 | `User` | 1 | Identity, roles, credentials |
| DB-02 | `Member` | 3 | Member profile + membership state |
| DB-03 | `TrainerProfile` | 3 | Coach profile + branch scope |
| DB-04 | `Branch` | 3 | Locations |
| DB-05 | `MembershipPlan` | 3 | Products |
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
| DB-16 | `ChatRoom` | 7 | Conversations |
| DB-17 | `ChatMessage` | 7 | Messages |
| DB-18 | `RefreshToken` | 2 | Rotating sessions |
| DB-19 | `AuditLog` | 1 | Privileged action trail |
| DB-20 | `GymSettings` | 9 | Singleton configuration |

## 6. Security features

See `06-security.md`. Implementation phase mapping:

| Control | Phase |
|---------|:---:|
| Password hashing (bcrypt cost 12), policy validation | 2 |
| JWT access/refresh with rotation + reuse detection | 2 |
| Role guards + branch scoping + ownership checks | 2 |
| Zod validation + mongo-sanitize + hpp | 1 |
| Centralised error handling, no stack leaks | 1 |
| Rate limiting (global, auth, OTP, enquiry, upload) | 1 |
| Helmet, CORS allow-list, HSTS, cookie hardening | 1 |
| OTP expiry/attempts/single-use/no-enumeration | 2 |
| Password reset single-use + expiry | 2 |
| Payment signature verification + server-side confirmation + idempotency | 4 |
| QR token single-use + expiry + dedupe index + transaction | 5 |
| Socket.IO handshake auth + room authorization | 7 |
| Upload mime/size validation | 6 |
| Audit logging for privileged mutations | 1 / 9 |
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
| Socket.IO authorization integration tests | 7 |
| Frontend component tests (both SPAs) | 10, 11 |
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
DB-08/09 (QR scan) → DB-11/10 (workouts) → DB-16/17 (chat).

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
