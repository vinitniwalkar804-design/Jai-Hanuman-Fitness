# 01 — Requirements & Scope

## 1. Product overview

**Jai Hanuman Fitness** is a multi-branch gym management platform consisting of:

- A **public marketing website** that converts visitors into enquiries and memberships.
- A **member portal** for self-service membership, payments, attendance (QR), workouts and trainer chat.
- An **admin/trainer back office** for branch, staff, membership, attendance, finance and enquiry operations.
- A **backend API** that owns all business rules, and a **realtime channel** for trainer/member chat.

The platform is operated by the gym owner and a small staff team. It is designed to be maintained
by a small developer team, so the emphasis is on clarity, conventional structure, and low
operational complexity rather than on microservices or heavy infrastructure.

## 2. Actors / personas

| Persona | Description | Primary surfaces |
|---------|-------------|-----------------|
| **Prospect** | Visits the website, browses plans and trainers, sends an enquiry | Public website (`client/`) |
| **Member** | Pays for a membership, trains at a branch | Member dashboard (`client/`) |
| **Trainer** | Staff member delivering coaching, assigned to specific branches | Admin app (`admin/`), mobile/web scan |
| **Administrator** | Gym owner/manager; manages branches, staff, plans, finance, reports | Admin app (`admin/`) |
| **System (server)** | Sole owner of business rules, payments, attendance validation, notifications | `server/` |

## 3. Functional requirements

### 3.1 Public website (React + Vite — `client/`)

| ID | Requirement |
|----|-------------|
| PUB-01 | Home page with professional gym branding, hero, highlights, CTAs (Join Now / Enquire), trainer and plan previews |
| PUB-02 | About page: gym story, mission, values, milestones, team |
| PUB-03 | Facilities page: equipment, amenities, floor areas, with images |
| PUB-04 | Branches page: list of branches with address, timings, map link, plan availability |
| PUB-05 | Contact page: address, phone, email, embedded map, contact form |
| PUB-06 | Membership plans & pricing page: tier comparison, duration, features, CTA to enrol |
| PUB-07 | Trainer profiles: photo, specialisation, certifications, experience, associated branch |
| PUB-08 | Exercise library: searchable/filterable catalogue (muscle group, equipment, difficulty) |
| PUB-09 | BMI calculator: metric/imperial input, BMI band interpretation, disclaimer |
| PUB-10 | Enquiry form: name, phone, email, branch, plan interest, message → stored as `Enquiry` |
| PUB-11 | Registration: name, email, phone, password, branch selection, OTP email verification |
| PUB-12 | Login with email + password; failed-attempt lockout and abuse protection |
| PUB-13 | OTP verification for registration, login (optional MFA-style step), and email verification |
| PUB-14 | Password recovery: request reset link/code by email → reset with token validation |
| PUB-15 | Privacy policy, terms & conditions, refund/cancellation policy pages (admin-editable text) |
| PUB-16 | Responsive design across mobile / tablet / desktop; accessible navigation and forms |
| PUB-17 | Public content (plans, trainers, branches, exercises) readable without authentication |

### 3.2 Member dashboard (`client/` — authenticated area)

| ID | Requirement |
|----|-------------|
| MEM-01 | Profile view/edit: personal details, avatar upload (Cloudinary), contact info |
| MEM-02 | Fitness profile: height, weight, goal, blood group, medical notes, emergency contact |
| MEM-03 | Membership card: current plan, status, start date, expiry date, days remaining |
| MEM-04 | Membership renewal workflow (Razorpay test mode) + upgrade/downgrade intent |
| MEM-05 | Payment history with invoice download/view and status |
| MEM-06 | QR-based attendance: live rotating QR for gate entry |
| MEM-07 | Attendance calendar (month view) and statistics (visits this month, streak, % of days) |
| MEM-08 | Exercise catalogue access + assigned workout plan (from trainer) with sets/reps/rest |
| MEM-09 | Workout logging: mark sets done, log duration/calories, personal notes |
| MEM-10 | Trainer communication: chat with assigned trainer, message history, online status |
| MEM-11 | Dashboard statistics: membership status, attendance this month, next due date, active plan |
| MEM-12 | Notifications centre: read/unread, mark all read, deep links |
| MEM-13 | BMI / body-progress tracking (uses MEM-02 height/weight) |
| MEM-14 | Notification preferences (in-app / email opt-in) |

### 3.3 Admin & trainer dashboard (React + Vite — `admin/`)

| ID | Requirement |
|----|-------------|
| ADM-01 | Role-based login; route guards for `admin` vs `trainer` vs `member` |
| ADM-02 | Trainer scoped to assigned branches; admins scoped per their branch assignment or all branches |
| ADM-03 | Branch management: CRUD, address, timings, facilities, photos, active flag |
| ADM-04 | Member management: search, filter, view, edit, status change, assign plan/trainer/branch |
| ADM-05 | Trainer management: CRUD, specialisations, certifications, branch assignment, schedule |
| ADM-06 | Membership plan management: pricing, duration, features, branch availability, ordering |
| ADM-07 | Subscription management: list, activate, extend, cancel, assign branch, manual adjustments |
| ADM-08 | Exercise management: CRUD with images/video (Cloudinary), tags, difficulty, muscle groups |
| ADM-09 | Workout plan management: build plans, assign to members, monitor logs |
| ADM-10 | Attendance management: live branch roster, manual check-in, QR scan, daily register |
| ADM-11 | Payment records: transaction list, status, refunds, export |
| ADM-12 | Enquiry management: pipeline (new → contacted → converted → lost), assignment, notes |
| ADM-13 | Analytics dashboard: revenue, active members, attendance trends, plan mix, trainer load, enquiry funnel |
| ADM-14 | CSV export for members, payments, attendance, enquiries, subscriptions |
| ADM-15 | User & role administration, activation/deactivation |
| ADM-16 | Notification broadcasting (targeted by role/branch) |
| ADM-17 | Audit log viewer for sensitive admin actions |
| ADM-18 | Settings: gym profile, contact, policies, cancellation window, check-in grace window |

### 3.4 Backend & platform

| ID | Requirement |
|----|-------------|
| API-01 | Versioned REST API (`/api/v1`) with JSON responses and a consistent error envelope |
| API-02 | JWT access + refresh authentication with revocation |
| API-03 | Server-side role and branch authorization on every protected route |
| API-04 | Centralized request validation and centralized error handling |
| API-05 | Rate limiting, especially on auth, OTP, enquiry, and upload endpoints |
| API-06 | Realtime authenticated chat over Socket.IO with room authorization |
| API-07 | Razorpay order creation, signature verification, and webhook reconciliation |
| API-08 | Brevo transactional email for OTP, welcome, receipt, renewal reminders, password reset |
| API-09 | Cloudinary-backed media uploads for trainers, branches, exercises, avatars |
| API-10 | QR attendance issuance + validation with duplicate protection |
| API-11 | Analytics aggregation endpoints |
| API-12 | CSV export endpoints (server-generated, streamed) |
| API-13 | Health/readiness endpoint for hosting platform |
| API-14 | Audit logging for privileged mutations |

## 4. Non-functional requirements

| Area | Requirement |
|------|-------------|
| **Performance** | Public pages LCP < 2.5s on 4G; API p95 < 400ms for list endpoints; image optimisation via Cloudinary transformations; code-splitting on both SPAs |
| **Security** | See `06-security.md`. Minimum bar: bcrypt password hashing, server-side authz on every protected route, no secret in repo, rate limiting, input validation, verified payment signatures |
| **Availability** | Render web service with health checks; MongoDB Atlas M0 with backups enabled (paid tiers) |
| **Scalability** | Stateless API horizontally scalable; Socket.IO uses the Render single-instance adapter in Phase 1 (documented ceiling) |
| **Maintainability** | Layered structure (routes → controllers → services → repositories/models), one responsibility per file, JSDoc on service boundaries |
| **Testability** | Unit + integration + E2E coverage; CI gate blocks merge on lint/test/build failure |
| **Accessibility** | WCAG 2.1 AA contrast, keyboard navigation, ARIA labelling on forms and tables |
| **Responsiveness** | Mobile-first CSS; breakpoints ~360 / 768 / 1024 / 1440 |
| **Observability** | Structured request logging with correlation ID; error reporting to console/Sentry-later; audit trail for admin writes |
| **Data retention** | Soft-delete for member/admin records; hard delete only for OTP/QR/refresh tokens after expiry |
| **Compliance** | Consent checkbox on enquiry and registration; privacy policy acceptance recorded at registration |

## 5. Explicitly out of scope for v1

- Native iOS/Android apps (the admin SPA is expected to be responsive-web-first; QR scanning uses the device camera via a browser-based scanner library).
- Multi-tenant SaaS (single gym organisation, multi-branch).
- Hardware/turnstile integrations, biometric devices.
- Payroll, accounting integrations (Tally/Zoho), GST filing.
- Automated marketing campaigns beyond transactional email + in-app notifications.
- Real-time video/voice calling and chat attachments (chat is text only).
- Offline-first mobile mode.

## 6. Assumptions to validate with the gym owner

1. Number of branches at launch (plan assumes 1–5).
2. Whether trainers are employees (admin-managed) or independent (self-registered) — v1 assumes admin-managed only.
3. Whether a member may hold active subscriptions at more than one branch simultaneously.
4. Attendance policy: how many check-ins are allowed per day, and grace window after plan expiry.
5. Whether membership plans are branch-specific or global.
6. Cancellation/refund policy percentages (needed for `Subscription` cancellation and refunds).
7. Whether personal-training sessions are sold as add-ons or bundled into tiers.
8. Whether the gym wants Hindi/regional-language copy on the public site in v1.

See `13-risks-and-open-questions.md` for the full list and impact.
