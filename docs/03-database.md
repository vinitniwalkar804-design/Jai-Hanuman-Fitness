# 03 — Database Design (MongoDB Atlas / Mongoose)

> **Implementation status: Phase 2 authentication and the Phase 3 catalogue/member-profile, Phase 4
> subscription/Razorpay test-mode payment and Phase 5 attendance/QR slices, plus trainer management
> and scheduling.** `User`, `RefreshToken`, `OtpRecord`, `PasswordResetToken`, `Branch`,
> `MembershipPlan`, `TrainerProfile`, `TrainerAvailability`, `TrainerAssignment`, `TrainingSession`,
> `Member`, `Subscription`, `Payment`, `PaymentWebhookEvent`, `Attendance`, `QrToken`, `AuditLog`
> and `GymSettings` exist in `server/src/models/`. Authentication fields, lockout counters,
> verification state, subscription lifecycle, payment verification/webhook replay records,
> attendance dedupe/indexes and QR token expiry/revocation are implemented. Trainer availability,
> assignment and training-session records use IST slot keys, a partial unique index for one active
> assignment per member and unique busy-minute indexes for slot holding. Branch, membership-plan,
> trainer-profile, member-profile, subscription/payment, attendance/QR and training fields below
> reflect the delivered APIs; fields reserved for refunds, invoices or later workflows are not
> active until those workflows ship. `Conversation`, `Message` and `Notification` are implemented
> for authenticated member↔trainer chat and persistent in-app notifications. Workouts and enquiries
> are not delivered.
> `GymSettings` is a single-organization singleton: an immutable `singletonKey` (always `default`)
> with a unique index prevents duplicate documents. Subscription/payment authority stays out of
> `Member`.

## 1. Conventions

- Database: `jai_hanuman_fitness` (prod), `jai_hanuman_fitness_dev` (staging).
- Every schema has `timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' }`.
- Soft delete on business entities (`isDeleted`, `deletedAt`); hard delete only on short-lived
  security artefacts (OTP, QR tokens, refresh tokens) — enforced by TTL indexes.
- Monetary values stored as **integer paise**.
- Dates stored as `Date` (UTC). `Date` only, no strings.
- `schema.set({ toJSON: { virtuals: true, versionKey: false } })` on every schema.
- All models live in `server/src/models/<name>.model.ts` with a matching Zod/validation layer in
  `server/src/validators/`.

## 2. Entity relationship overview

```
User (identity) 1──1 Member          (role=member)
User (identity) 1──1 TrainerProfile  (role=trainer)
User (identity) 1──1 StaffProfile?   → represented by TrainerProfile + admin flag

Branch 1──* Member        (home branch)
Branch 1──* TrainerProfile(assigned branches)
Branch 1──* MembershipPlan (null = available at all branches)
Branch 1──* Attendance
Branch 1──* Enquiry
Branch 1──* TrainerAssignment
Branch 1──* TrainingSession

TrainerProfile 1──1 TrainerAvailability  (one bookable-hours document per trainer)
TrainerProfile 1──* TrainerAssignment *──1 Member
TrainerAssignment 1──* TrainingSession
Member 1──* TrainingSession

MembershipPlan 1──* Subscription *──1 Member
Subscription 1──* Payment
Member 1──* Payment
Member 1──* Attendance
Member 1──* WorkoutLog *──1 WorkoutPlan *──* Exercise
Member 1──* Notification
User 1──* OtpRecord (by email identifier)
User 1──* RefreshToken
User 1──* PasswordResetToken

Enquiry 1──0..1 Member      (on conversion)

ChatRoom *──* User (members)
ChatRoom 1──* ChatMessage *──1 User (sender)

Exercise *──* WorkoutPlan (via embedded plan items)

User 1──* AuditLog
User 1──* WorkoutPlan (createdBy, for trainers)
```

## 3. Model catalogue

> Every model below lists: **purpose → key fields → relationships → indexes**.
> `·` marks required fields.

### DB-01 `User` — `users`

**Purpose:** Authentication identity and authorization principal. Holds credentials and the
account state. Domain data lives in `Member` / `TrainerProfile`.

| Field | Type | Notes |
|-------|------|-------|
| `fullName` | String | required, trim, 2–80 |
| `email` | String | required, unique, lowercase, indexed |
| `phone` | String | optional, unique sparse, E.164-ish (`+91XXXXXXXXXX`) |
| `passwordHash` | String | required for password accounts, bcrypt, `select:false` |
| `role` | Enum | `admin` \| `trainer` \| `member` — default `member` |
| `isActive` | Boolean | default `true` (deactivation blocks login and refresh) |
| `isEmailVerified` | Boolean | default `false`; login requires `true` |
| `emailVerifiedAt` | Date | set when the email code is consumed |
| `lastLoginAt` | Date | updated on successful login |
| `failedLoginAttempts` | Number | default 0; reset on success |
| `lockedUntil` | Date | brute-force lockout window |
| `passwordChangedAt` | Date | invalidates access tokens issued before this |

**Relationships:** 1→1 `Member` (when `role=member`); 1→1 `TrainerProfile` (when `role=trainer`);
1→* `RefreshToken`, `OtpRecord` and `PasswordResetToken`.
**Indexes:** `{ email: 1 }` unique; `{ phone: 1 }` unique sparse; `{ role: 1, isActive: 1 }`.
**Security:** `passwordHash` is never selected by default, stripped by `toJSON`, and excluded by
the explicit API serializer.

---

### DB-02 `Member` — `members`

**Purpose:** The gym-facing profile attached one-to-one to a `User` with `role=member`. Subscription
and payment authority live outside this model. The admin member-profile slice is implemented;
member self-service and trainer branch-scoped access remain planned.

| Field | Type | Notes |
|-------|------|-------|
| `user` | ObjectId → User | required, unique |
| `memberCode` | String | required, unique, uppercase, 3-32 characters; generated as `JHF` + 6 digits when omitted on create |
| `branch` | ObjectId → Branch | required — home branch |
| `status` | Enum | `pending_verification` \| `active` \| `inactive` \| `suspended` \| `cancelled`; model default `pending_verification`, admin create default `active` |
| `joiningDate` | Date | default now |
| `dateOfBirth` | Date | optional, cannot be in the future |
| `gender` | Enum | `male` \| `female` \| `other` \| `prefer_not_to_say` |
| `heightCm` / `weightKg` | Number | optional; 30-300 cm and 20-500 kg |
| `goal` | String | `lose_weight` \| `gain_muscle` \| `endurance` \| `general` |
| `bloodGroup` | String | optional, uppercase, up to 8 characters |
| `emergencyContact` | Embedded | optional `{ name, relationship, phone }` |
| `medicalNotes` | String | sensitive, optional, up to 2,000 characters; admin API only |
| `createdAt` / `updatedAt` | Date | timestamps |

**Relationships:** `user` 1→1; `branch` many→1.
**Indexes:** `{ user: 1 }` unique; `{ memberCode: 1 }` unique.
**Status semantics:** changing `Member.status` does not change the linked `User.isActive`.
Activating a member re-checks that the user still has the `member` role, is active and has verified
their email.
**Deferred fields:** current-subscription/plan pointers, plan expiry, assigned trainer,
denormalised visit counters, admin notes and soft-delete fields arrive with their workflows.

---

### DB-03 `TrainerProfile` — `trainerprofiles`

**Purpose:** Coaching profile of staff who deliver training. One-to-one with `User` (`role=trainer`).
The admin catalogue attaches a profile to an existing, active, email-verified user; it does not
create an account or send an invitation.

| Field | Type | Notes |
|-------|------|-------|
| `user` | ObjectId → User | required, unique |
| `branches` | [ObjectId → Branch] | branch assignments; no duplicates |
| `bio` | String | optional, up to 2,000 characters |
| `specializations` | [String] | optional, no duplicates, max 20 |
| `experienceYears` | Number | optional, integer 0-80 |
| `photoUrl` / `photoPublicId` | String | optional; upload pipeline is deferred |
| `isActive` | Boolean | default `true` |
| `createdAt` / `updatedAt` | Date | timestamps |

**Relationships:** `user` 1→1; `branches` many→many with `Branch`.
**Indexes:** `{ user: 1 }` unique.
**Deferred fields:** employee code, designation, certifications, per-session fee, languages,
availability slots and ratings arrive with scheduling/public-profile work.

---

### DB-04 `Branch` — `branches`

**Purpose:** A physical gym location. Central to authorization scoping, plan availability and
reporting.

| Field | Type | Notes |
|-------|------|-------|
| `name` | String | required |
| `slug` | String | required, unique, lowercase kebab-case |
| `addressLine1` / `addressLine2` | String | first line required |
| `city` / `state` / `pincode` | String | required / required / required |
| `country` | String | default `India` |
| `phone` / `email` | String | optional |
| `openingHours` | Embedded | `[{ day, openTime, closeTime }]`; unique days, `HH:mm` |
| `isActive` | Boolean | default `true`; public reads expose active branches only |
| `createdAt` / `updatedAt` | Date | timestamps |

**Relationships:** referenced by `Member`, `TrainerProfile` and `MembershipPlan` assignments.
**Indexes:** `{ slug: 1 }` unique.
**Deferred fields:** branch code, geolocation, facilities, images, capacity, opening date, soft
delete and additional query indexes arrive with their consuming workflows.

---

### DB-05 `MembershipPlan` — `membershipplans`

**Purpose:** A global purchasable product definition with optional branch availability.

| Field | Type | Notes |
|-------|------|-------|
| `name` | String | required |
| `slug` | String | required, unique, lowercase kebab-case |
| `description` | String | required, 10-2,000 characters |
| `durationDays` | Number | required integer, 1-3,650 |
| `pricePaise` | Number | **integer paise**, required; server-authoritative |
| `currency` | String | fixed `INR` |
| `branchIds` | [ObjectId → Branch] | empty ⇒ available at all branches; no duplicates |
| `features` | [String] | optional, no duplicates, max 20 |
| `displayOrder` | Number | non-negative integer; pricing-page ordering |
| `isActive` | Boolean | default `true`; public reads expose active plans only |
| `createdAt` / `updatedAt` | Date | timestamps |

**Relationships:** will be referenced by `Subscription`, `Member` (pointer) and `Enquiry` (interest).
**Indexes:** `{ slug: 1 }` unique; `{ isActive: 1, displayOrder: 1 }`; `{ branchIds: 1 }`.
**Deferred fields:** tier, sessions per week, bundled personal training/nutrition flags, per-branch
capacity, popularity badge, validity window and soft delete arrive with subscriptions/commerce.

---

### DB-06 `Subscription` — `subscriptions`

**Purpose:** A member's enrolment in a plan over a time window. The billing/membership ledger.

| Field | Type | Notes |
|-------|------|-------|
| `member` | ObjectId → Member | required |
| `plan` | ObjectId → MembershipPlan | required |
| `branch` | ObjectId → Branch | required — the branch this subscription runs at |
| `status` | Enum | `pending_payment` \| `active` \| `expired` \| `cancelled` \| `paused` \| `refunded` |
| `startDate` | Date | required |
| `endDate` | Date | required (start + durationDays) |
| `autoRenew` | Boolean | default `false` |
| `pricePaid` | Number | paise actually charged |
| `discountAmount` | Number | paise |
| `finalAmount` | Number | paise |
| `paymentIds` | [ObjectId → Payment] | |
| `renewedFrom` | ObjectId → Subscription | chain for renewal history |
| `cancellationReason` | String | |
| `cancelledAt` | Date | |
| `activatedAt` | Date | |
| `activatedBy` | ObjectId → User | admin who manually activated |
| `notes` | String | |
| `createdBy` | ObjectId → User | admin or self-service |

**Relationships:** `member`, `plan`, `branch` → refs; `paymentIds` → refs.
**Indexes:** `{ member: 1, status: 1 }`; `{ branch: 1, status: 1 }`; `{ endDate: 1, status: 1 }` (expiry job);
`{ plan: 1 }`; `{ createdAt: -1 }`.

---

### DB-07 `Payment` — `payments`

**Purpose:** Immutable financial transaction record. Money ledger — never hard-deleted.

| Field | Type | Notes |
|-------|------|-------|
| `member` | ObjectId → Member | required |
| `subscription` | ObjectId → Subscription | nullable (one-off fees) |
| `plan` | ObjectId → MembershipPlan | |
| `branch` | ObjectId → Branch | |
| `amount` | Number | paise |
| `currency` | String | default `INR` |
| `status` | Enum | `created` \| `authorized` \| `captured` \| `reconciliation_required` \| `failed` \| `refunded` \| `partially_refunded` |
| `gateway` | String | `razorpay` |
| `razorpayOrderId` | String | unique sparse |
| `razorpayPaymentId` | String | unique sparse |
| `razorpaySignature` | String | stored for audit (treated as sensitive-ish) |
| `razorpayRefundId` | String | |
| `method` | String | `card` \| `upi` \| `netbanking` \| `wallet` |
| `receiptNo` | String | unique, human-readable (`JHF-2026-0001`) |
| `invoiceNo` | String | unique sparse |
| `paidAt` | Date | |
| `refundedAmount` | Number | paise |
| `refundedAt` | Date | |
| `failureReason` | String | |
| `refundReason` | String | |
| `idempotencyKey` | String | unique sparse — prevents duplicate orders |
| `verifiedAt` | Date | when signature verification succeeded |
| `webhookReceivedAt` | Date | |
| `reconciliationReason` | String | bounded reason a capture could not be applied (e.g. `SUBSCRIPTION_CANCELLED`) |
| `reconciliationAt` | Date | when the payment was flagged `reconciliation_required` |
| `reconciliationResolvedAt` | Date | when the case was resolved |
| `reconciliationResolution` | String | bounded resolution note (e.g. `SUBSCRIPTION_ACTIVE`) |
| `statusHistory` | [Subdoc] | append-only `{ status, at, via, reason }` transition log (no secrets) |

**Relationships:** `member`, `subscription`, `plan`, `branch` → refs.
**Indexes:** `{ member: 1, createdAt: -1 }`; `{ razorpayOrderId: 1 }` unique sparse;
`{ razorpayPaymentId: 1 }` unique sparse; `{ receiptNo: 1 }` unique; `{ status: 1, createdAt: -1 }`;
`{ branch: 1, createdAt: -1 }`; `{ idempotencyKey: 1 }` unique sparse;
`{ subscription: 1, status: 1 }` (reconciliation/drift scans).

> **Implementation note.** The delivered model uses `orderId` / `paymentId` / `signature` for the
> Razorpay identifiers and `amountPaise` / `finalAmountPaise` for money. `reconciliation_required`
> is set by the shared capture state machine when a verified capture cannot be safely applied to its
> subscription; see `05-integrations.md §2.4`. Provider signatures and raw payloads are never written
> to `statusHistory` or reconciliation fields.

---

### DB-08 `Attendance` — `attendances`

**Purpose:** A single gym visit (check-in / check-out). Append-only ledger.

| Field | Type | Notes |
|-------|------|-------|
| `member` | ObjectId → Member | required |
| `branch` | ObjectId → Branch | required |
| `subscription` | ObjectId → Subscription | the plan active at visit time |
| `date` | String | `YYYY-MM-DD` (IST business day) — **part of the dedupe key** |
| `checkInAt` | Date | required |
| `checkOutAt` | Date | |
| `method` | Enum | `qr` \| `manual` \| `auto` |
| `qrToken` | ObjectId → QrToken | if method = `qr` |
| `recordedBy` | ObjectId → User | trainer/admin for manual entries |
| `status` | Enum | `present` \| `left` \| `invalid` |
| `deviceInfo` | String | optional device label |
| `ipHash` | String | hashed IP (PII minimisation) |
| `notes` | String | |
| `source` | Enum | `self_scan` \| `trainer_scan` \| `admin` |
| `corrections` | Embedded[] | append-only `{ at, by, field, from, to, reason }` audit trail |

**Relationships:** `member`, `branch`, `subscription`, `qrToken`, `recordedBy` → refs.
**Indexes:**
- `{ member: 1, date: 1 }` — member history
- `{ branch: 1, date: 1 }` — branch roster
- **`{ member: 1, date: 1 }` unique (partial, `status: 'present'`)** — at most one open visit per
  member per day; closing to `left` frees the slot
- `{ checkInAt: -1 }` — recent activity
- `{ member: 1, checkInAt: -1 }` — stats
- `{ branch: 1, checkInAt: -1 }` — branch activity

---

### DB-09 `QrToken` — `qrtokens`

**Purpose:** Short-lived, single-use credential that a member presents as a QR code at the gate.

| Field | Type | Notes |
|-------|------|-------|
| `member` | ObjectId → Member | required |
| `branch` | ObjectId → Branch | required — the branch the token is valid at |
| `tokenHash` | String | required, unique, `select: false` — SHA-256 of the raw token; raw token never stored |
| `purpose` | Enum | `attendance` |
| `expiresAt` | Date | required — TTL index; `QR_TOKEN_TTL_SECONDS` (default 60 s) |
| `usedAt` | Date | set on redemption; cleared if check-in fails after the atomic claim |
| `revokedAt` | Date | set when superseded or manually revoked |
| `revokedReason` | Enum | `regenerated` \| `manual` \| `admin` |
| `attendance` | ObjectId → Attendance | set on redemption |
| `sessionId` | String | ties to the issuing device/session for replay defence |
| `ipHash` | String | |

**Indexes:** `{ tokenHash: 1 }` unique; `{ member: 1, createdAt: -1 }`;
`{ member: 1, usedAt: 1, revokedAt: 1 }`; `{ expiresAt: 1 }` TTL (`expireAfterSeconds: 0`).

---

### DB-10 `Exercise` — `exercises`

**Purpose:** Catalogue of exercises used by the public library and by workout plans.

| Field | Type | Notes |
|-------|------|-------|
| `name` | String | required |
| `slug` | String | required, unique |
| `description` | String | |
| `primaryMuscle` | String | required — `chest\|back\|legs\|shoulders\|arms\|core\|full_body\|cardio` |
| `secondaryMuscles` | [String] | |
| `equipment` | Enum | `bodyweight\|dumbbell\|barbell\|kettlebell\|machine\|cable\|band\|cardio` |
| `difficulty` | Enum | `beginner\|intermediate\|advanced` |
| `instructions` | [String] | ordered steps |
| `mediaUrl` / `mediaPublicId` | String | Cloudinary image |
| `videoUrl` / `videoPublicId` | String | Cloudinary video |
| `thumbnailUrl` | String | derived transformation URL |
| `caloriesBurnedPerMin` | Number | average estimate |
| `durationSeconds` | Number | for timers |
| `tags` | [String] | free-form search tags |
| `isActive` | Boolean | default `true` |
| `createdBy` | ObjectId → User | |
| `deletedAt` | Date | |

**Indexes:** `{ slug: 1 }` unique; `{ primaryMuscle: 1, difficulty: 1 }`; `{ equipment: 1 }`;
`{ isActive: 1, name: 1 }`; text index on `{ name: 1, description: 1, tags: 1 }`;
`{ createdBy: 1 }`.

---

### DB-11 `WorkoutPlan` — `workoutplans`

**Purpose:** A structured routine, either a template in the library or a plan assigned to a member.

| Field | Type | Notes |
|-------|------|-------|
| `name` | String | required |
| `description` | String | |
| `level` | Enum | `beginner\|intermediate\|advanced` |
| `goal` | String | aligns with `Member.goal` |
| `durationMinutes` | Number | |
| `daysPerWeek` | Number | |
| `exercises` | [Embedded PlanItem] | `[{ exercise: ObjectId→Exercise, sets, reps, restSeconds, tempo, order, notes }]` |
| `totalExercises` | Number | denormalised |
| `member` | ObjectId → Member | null ⇒ library template |
| `trainer` | ObjectId → TrainerProfile | author/owner |
| `branch` | ObjectId → Branch | |
| `startDate` / `endDate` | Date | for assigned plans |
| `isActive` | Boolean | |
| `createdBy` | ObjectId → User | |
| `deletedAt` | Date | |

**Indexes:** `{ member: 1, isActive: 1 }`; `{ trainer: 1 }`; `{ level: 1, goal: 1 }`;
`{ exercises.exercise: 1 }`; `{ isActive: 1, createdAt: -1 }`.

---

### DB-12 `WorkoutLog` — `workoutlogs`

**Purpose:** A member's completion record for a workout session.

| Field | Type | Notes |
|-------|------|-------|
| `member` | ObjectId → Member | required |
| `workoutPlan` | ObjectId → WorkoutPlan | required |
| `date` | String | `YYYY-MM-DD` |
| `completedExerciseIds` | [ObjectId] | which exercises were done |
| `completedSets` | Number | |
| `durationMinutes` | Number | |
| `caloriesBurned` | Number | |
| `weightLifted` | Number | optional |
| `notes` | String | member's own notes |
| `rating` | Number | 1–5, member's self-rating |
| `trainerFeedback` | String | trainer comment |
| `reviewedBy` | ObjectId → TrainerProfile | |

**Indexes:** `{ member: 1, date: -1 }`; `{ workoutPlan: 1 }`; `{ member: 1, workoutPlan: 1, date: 1 }`.

---

### DB-13 `Enquiry` — `enquiries`

**Purpose:** A lead captured from the public website (or converted into a member).

| Field | Type | Notes |
|-------|------|-------|
| `name` | String | required |
| `email` | String | required, lowercase |
| `phone` | String | required |
| `branch` | ObjectId → Branch | interest branch |
| `plan` | ObjectId → MembershipPlan | interest plan |
| `source` | Enum | `website_form\|walk_in\|whatsapp\|referral\|social_media\|other` |
| `message` | String | |
| `status` | Enum | `new\|contacted\|qualified\|converted\|lost` |
| `assignedTo` | ObjectId → User | admin/trainer owner |
| `notes` | [{ text, by, at }] | embedded activity notes |
| `convertedMember` | ObjectId → Member | set on conversion |
| `followUpAt` | Date | |
| `sourceUrl` | String | originating page |
| `ipHash` | String | |
| `spamScore` | Number | simple heuristic (honeypot/velocity) |

**Indexes:** `{ status: 1, createdAt: -1 }`; `{ assignedTo: 1, status: 1 }`; `{ email: 1 }`;
`{ branch: 1, createdAt: -1 }`; `{ phone: 1 }`; `{ createdAt: -1 }`.

---

### DB-14 `OtpRecord` — `otprecords`

**Purpose:** Single-use email verification code lifecycle.

| Field | Type | Notes |
|-------|------|-------|
| `identifier` | String | email, lowercased — required |
| `identifierType` | Enum | `email` \| `phone` (email used today) |
| `purpose` | Enum | `verify_email` \| `reset_password` (reset links use `PasswordResetToken`) |
| `codeHash` | String | required, `select:false` — HMAC-SHA-256 of the code |
| `attempts` | Number | default 0 |
| `maxAttempts` | Number | copied from `OTP_MAX_ATTEMPTS` |
| `expiresAt` | Date | required — TTL index |
| `consumedAt` | Date | set on successful verification (single-use) |
| `lastSentAt` | Date | resend cooldown anchor |
| `requestIpHash` | String | hashed request IP |
| `userAgent` | String | truncated |

**Indexes:** `{ identifier: 1, purpose: 1, createdAt: -1 }`; `{ expiresAt: 1 }` TTL.
**Security:** the raw code is never stored or logged; wrong attempts are counted atomically and
the code is locked once `maxAttempts` is reached.

---

### DB-15 `Notification` — `notifications`

**Purpose:** Persistent, user-owned in-app notification and delivery log.

| Field | Type | Notes |
|-------|------|-------|
| `user` | ObjectId → User | required; ownership filter for every read/update |
| `type` | Enum | `chat.message`, `training.session_requested`, `training.session_confirmed`, `training.session_cancelled`, `training.session_rescheduled`, `training.assignment_created`, `training.assignment_ended`, `membership.reminder` |
| `category` | Enum | `chat\|training\|membership\|system` |
| `title` | String | required, max 160 |
| `body` | String | required, max 500 |
| `actionUrl` | String | in-app route hint, max 300 |
| `entityType` | String | required, max 64 |
| `entityId` | String | optional source id, max 100 |
| `metadata` | Mixed | default `{}`; small non-sensitive context |
| `readAt` | Date | absent means unread |
| `dedupeKey` | String | required, max 240; unique per user |
| `emailSent` | Boolean | default `false` |
| `emailSentAt` | Date | set when the mail adapter accepts the message |

**Indexes:** `{ user: 1, dedupeKey: 1 }` unique; `{ user: 1, readAt: 1, createdAt: -1 }`;
`{ user: 1, type: 1, createdAt: -1 }`.

**Delivery:** `notifyUsers()` deduplicates by `(user, dedupeKey)`, publishes `notification:new` to
`user:{userId}`, then calls the existing `MAIL_MODE` adapter. Mail failure is logged without message
content and never fails the originating workflow. `membership.reminder` is a supported type, but no
scheduled expiry/reminder job is mounted yet.

---

### DB-16 `Conversation` — `conversations`

**Purpose:** One member↔trainer conversation per active `TrainerAssignment`.

| Field | Type | Notes |
|-------|------|-------|
| `member` | ObjectId → Member | required |
| `trainer` | ObjectId → TrainerProfile | required |
| `branch` | ObjectId → Branch | required |
| `assignment` | ObjectId → TrainerAssignment | required; one conversation per assignment |
| `status` | Enum | `active\|archived`, default `active` |
| `lastMessageAt` | Date | required, default now |
| `lastMessagePreview` | String | max 240, list preview |
| `lastMessageSenderRole` | Enum | `member\|trainer`, optional |

**Indexes:** `{ member: 1, trainer: 1, assignment: 1 }` unique;
`{ member: 1, status: 1, lastMessageAt: -1 }`; `{ trainer: 1, status: 1, lastMessageAt: -1 }`;
`{ assignment: 1, status: 1 }`.

**Lifecycle:** conversations are created only from a current assignment. Ending an assignment
archives the conversation; archived history remains queryable for audit but REST and socket writes
are rejected with `CONVERSATION_ARCHIVED`.

---

### DB-17 `Message` — `messages`

**Purpose:** A single persisted chat message.

| Field | Type | Notes |
|-------|------|-------|
| `conversation` | ObjectId → Conversation | required |
| `sender` | ObjectId → User | required; authenticated identity only |
| `senderRole` | Enum | `member\|trainer` |
| `body` | String | required, trimmed, max 2000; rendered as text by the UI |
| `clientMessageId` | String | optional idempotency key, max 100 |
| `readByMemberAt` | Date | optional read receipt |
| `readByTrainerAt` | Date | optional read receipt |

**Indexes:** `{ conversation: 1, createdAt: -1 }`;
`{ conversation: 1, sender: 1, clientMessageId: 1 }` unique sparse.

**Delivery:** the same persisted message is returned by the REST send endpoint and broadcast as
`message:new`; replaying the same `(conversation, sender, clientMessageId)` returns the original
message instead of creating a duplicate.

---

### DB-18 `RefreshToken` — `refreshtokens`

**Purpose:** Stored, rotating refresh tokens enabling revocation and multi-session control.

| Field | Type | Notes |
|-------|------|-------|
| `user` | ObjectId → User | required |
| `tokenHash` | String | required, unique, `select:false` — SHA-256; raw token only in the HttpOnly cookie |
| `family` | String | rotation family id — reuse of an old token revokes the family |
| `expiresAt` | Date | required — TTL index |
| `revokedAt` | Date | |
| `revokedReason` | String | `rotated\|logout\|logout_all\|reuse_detected\|password_reset\|account_disabled\|admin_revoked\|expired` |
| `replacedBy` | ObjectId → RefreshToken | rotation chain |
| `userAgent` / `ipHash` | String | hashed IP, truncated user agent |

**Indexes:** `{ tokenHash: 1 }` unique; `{ user: 1, revokedAt: 1 }`; `{ family: 1 }`;
`{ expiresAt: 1 }` TTL.
**Security:** reuse of a rotated token is treated as theft and revokes every token in its family.

---

### DB-19 `AuditLog` — `auditlogs`

**Purpose:** Security event trail. Authentication events are implemented; privileged business
mutations will add to the same collection.

| Field | Type | Notes |
|-------|------|-------|
| `actor` | ObjectId → User | optional for failed/anonymous attempts |
| `actorRole` | String | role at time of action, when known |
| `action` | String enum | auth actions now; e.g. `member.suspend`, `payment.refund` later |
| `outcome` | String enum | `success\|failure` |
| `severity` | String enum | `info\|warning\|critical` |
| `entityType` | String | optional; defaults to `User` when an actor is present |
| `entityId` | ObjectId | optional |
| `ipHash` | String | SHA-256 hashed network identifier; raw IP is not stored |
| `userAgent` | String | truncated to 512 characters |
| `requestId` | String | bounded correlation ID from `X-Request-Id` |
| `metadata` | Mixed | non-secret reason/context (never tokens, OTPs or passwords) |

Auth actions currently include `auth.register`, `auth.login_succeeded`, `auth.login_failed`,
`auth.account_locked`, `auth.email_verified`, `auth.verification_resent`,
`auth.password_reset_requested`, `auth.password_reset_completed`, `auth.logout`,
`auth.logout_all`, `auth.refresh_failed` and `auth.refresh_reuse_detected`. Earlier design notes
mentioned `before`/`after` snapshots and raw `ip`; those fields are intentionally not implemented.

**Indexes:** `{ actor: 1, createdAt: -1 }`; `{ entityType: 1, entityId: 1, createdAt: -1 }`;
`{ action: 1, createdAt: -1 }`; `{ createdAt: -1 }`.

---

### DB-20 `GymSettings` — `gymsettings`

**Purpose:** Singleton document for gym-wide configuration and editable policy text.

| Field | Type | Notes |
|-------|------|-------|
| `gymName` / `logoUrl` / `logoPublicId` | String | branding |
| `tagline` | String | |
| `contact` | Embedded | `{ phone, email, whatsapp, address }` |
| `social` | Embedded | `{ instagram, facebook, youtube, x }` |
| `businessHours` | Embedded | `[{ day, open, close }]` |
| `policies` | Embedded | `{ privacyPolicy, termsAndConditions, cancellationPolicy, refundPolicy }` (markdown) |
| `attendanceRules` | Embedded | `{ checkInGraceHours, maxCheckInsPerDay, expiryGraceDays }` |
| `paymentRules` | Embedded | `{ currency, taxPercent, cancellationWindowDays, refundPercent }` |
| `updatedBy` | ObjectId → User | |

**Indexes:** `{ gymName: 1 }` (singleton — enforced in the service layer).

---

### DB-21 `PasswordResetToken` — `passwordresettokens`

**Purpose:** Single-use, expiring password-reset link.

| Field | Type | Notes |
|-------|------|-------|
| `user` | ObjectId → User | required |
| `tokenHash` | String | required, unique, `select:false` — SHA-256; raw token only in the email |
| `expiresAt` | Date | required — TTL index |
| `usedAt` | Date | set when consumed; a second use is rejected |
| `requestIpHash` / `userAgent` | String | request metadata |

**Indexes:** `{ tokenHash: 1 }` unique; `{ user: 1, usedAt: 1 }`; `{ expiresAt: 1 }` TTL.
**Security:** requesting a reset invalidates previous unused tokens for the user; consuming one
revokes existing refresh sessions and invalidates access tokens issued earlier.

---

### DB-22 `TrainerAvailability` — `traineravailabilities`

**Purpose:** Bookable hours for one trainer. Recurring weekly windows plus dated overrides; one
document per trainer profile, written by an admin or by the trainer.

| Field | Type | Notes |
|-------|------|-------|
| `trainer` | ObjectId → TrainerProfile | required, unique |
| `timezone` | Enum | fixed `Asia/Kolkata` (default); all slot times are interpreted in IST |
| `slotMinutes` | Number | required integer, 15-180; booking granularity |
| `bufferMinutes` | Number | required integer, 0-60, default `0` |
| `weeklySlots` | Embedded[] | `[{ day, startTime, endTime, breakStart?, breakEnd? }]`; one entry per weekday, `HH:mm` 24-hour; times must be ordered and any break must fall inside the window |
| `exceptions` | Embedded[] | `[{ dateKey, type, slots?, reason? }]`; `dateKey` is `YYYY-MM-DD` (IST) and unique; `type` is `unavailable` (no slots) or `custom` (at least one slot) |
| `updatedBy` | ObjectId → User | admin or trainer who last saved the record |
| `createdAt` / `updatedAt` | Date | timestamps |

**Relationships:** `trainer` 1→1 with `TrainerProfile`; `updatedBy` → `User`.
**Indexes:** `{ trainer: 1 }` unique.

---

### DB-23 `TrainerAssignment` — `trainerassignments`

**Purpose:** Links a member to a trainer at a branch. Ended assignments are retained as history.

| Field | Type | Notes |
|-------|------|-------|
| `member` | ObjectId → Member | required |
| `trainer` | ObjectId → TrainerProfile | required |
| `branch` | ObjectId → Branch | required |
| `status` | Enum | `active` \| `ended`, default `active` |
| `assignedBy` | ObjectId → User | admin who created the assignment |
| `startedAt` | Date | required, defaults to now |
| `endedAt` | Date | set when the assignment ends |
| `endReason` | String | optional, up to 500 characters |
| `notes` | String | optional, up to 2,000 characters |
| `createdAt` / `updatedAt` | Date | timestamps |

**Relationships:** `member`, `trainer`, `branch`, `assignedBy` → refs; 1→* `TrainingSession`.
**Indexes:**
- `{ member: 1, status: 1 }` **unique partial** (`status: 'active'`) — at most one active assignment
  per member; ending an assignment frees the member to be reassigned
- `{ trainer: 1, status: 1, startedAt: -1 }` — trainer's current/former members
- `{ branch: 1, status: 1 }` — branch assignment list

**Status semantics:** ending sets `endedAt`; an active assignment may not carry an `endedAt`.

---

### DB-24 `TrainingSession` — `trainingsessions`

**Purpose:** A bookable personal-training slot for a member and trainer. Status and busy-minute
changes are the concurrency control for double booking; reschedules are append-only history.

| Field | Type | Notes |
|-------|------|-------|
| `member` | ObjectId → Member | required |
| `trainer` | ObjectId → TrainerProfile | required |
| `branch` | ObjectId → Branch | required |
| `assignment` | ObjectId → TrainerAssignment | required — the active assignment at booking time |
| `dateKey` | String | `YYYY-MM-DD` IST business day; part of the slot-uniqueness key |
| `startMinute` / `endMinute` | Number | minutes from IST midnight; `endMinute - startMinute = durationMinutes` |
| `durationMinutes` | Number | required integer, 15-180 |
| `startsAt` / `endsAt` | Date | UTC instants derived from `dateKey` + minute offsets |
| `status` | Enum | `requested` \| `confirmed` \| `completed` \| `cancelled` \| `missed`, default `requested` |
| `source` | Enum | `member_request` \| `staff_created` (default) |
| `notes` | String | optional, up to 2,000 characters |
| `createdBy` | ObjectId → User | member, trainer or admin who created the session |
| `cancelledBy` | ObjectId → User | set on cancellation |
| `cancellationReason` | String | optional, up to 500 characters |
| `rescheduleHistory` | Embedded[] | append-only `{ fromDateKey, fromStartMinute, fromEndMinute, toDateKey, toStartMinute, toEndMinute, reason?, changedBy, changedAt }` |
| `busyMinutes` | [Number] | every minute reserved by the session; empty for closed statuses |
| `createdAt` / `updatedAt` | Date | timestamps |

**Relationships:** `member`, `trainer`, `branch`, `assignment`, `createdBy`, `cancelledBy` → refs.
**Indexes:**
- `{ trainer: 1, dateKey: 1, busyMinutes: 1 }` **unique multikey** — one trainer cannot hold the same
  minute twice on a day
- `{ member: 1, dateKey: 1, busyMinutes: 1 }` **unique multikey** — one member cannot hold the same
  minute twice on a day
- `{ status: 1, dateKey: 1 }`; `{ trainer: 1, dateKey: 1, startMinute: 1 }`;
  `{ member: 1, dateKey: 1, startMinute: 1 }` — schedule/agenda reads

**Status semantics:** `requested` and `confirmed` are active and must reserve `busyMinutes`;
`completed`, `cancelled` and `missed` are closed and release them. Allowed transitions are
`requested → confirmed/cancelled` and `confirmed → completed/cancelled/missed`, with role
restrictions enforced in the service layer. Status updates and reschedules re-read the current
document and require the expected previous status; stale updates return `409 SESSION_CONFLICT`.
Ending an assignment sets active sessions to `cancelled`, records `cancelledBy` and a
`cancellationReason`, and clears `busyMinutes`. A member reschedule moves the slot and resets the
status to `requested`; a staff reschedule preserves an active status.

---

## 4. Model-to-feature matrix

Implemented today: public active reads for `Branch` and `MembershipPlan`, admin catalogue
management for `Branch`, `MembershipPlan` and `TrainerProfile`, and the authenticated training
module (trainer directory, availability, assignments and sessions). Other cells remain the target
design.

| Model | Public site | Member app | Admin app |
|-------|:---:|:---:|:---:|
| User | — | read | CRUD |
| Member | — | read/write own | CRUD |
| TrainerProfile | read (public fields) | read assigned | CRUD |
| TrainerAvailability | — | read slots | read/write (own for trainers) |
| TrainerAssignment | — | read own | create/end/read history |
| TrainingSession | — | request/read own, reschedule/cancel | read/book/status/reschedule |
| Branch | read | read | CRUD |
| MembershipPlan | read | read | CRUD |
| Subscription | — | read own, create | CRUD |
| Payment | — | read own, create order | read, refund |
| Attendance | — | read own, scan | read branch, manual mark |
| QrToken | — | issue | redeem |
| Exercise | read | read | CRUD |
| WorkoutPlan | read templates | read assigned | CRUD/assign |
| WorkoutLog | — | create/read own | read branch |
| Enquiry | create | — | pipeline CRUD |
| OtpRecord | — | — | (system only) |
| PasswordResetToken | — | — | (system only) |
| Notification | — | read own | broadcast |
| ChatRoom | — | read/create | read/create |
| ChatMessage | — | read/create | read/create |
| RefreshToken | — | — | (system only) |
| AuditLog | — | — | read |
| GymSettings | read public subset | read | CRUD |

## 5. Data lifecycle rules

| Data | Retention | Deletion method |
|------|-----------|----------------|
| Attendance / Payment / AuditLog | 7 years (finance/tax posture) | Never hard-deleted |
| Branch / MembershipPlan / TrainerProfile | Indefinite | No delete endpoint; `isActive` disables public exposure |
| Member | Indefinite | Soft delete + anonymisation on request (planned) |
| Subscription | Indefinite | Soft cancel |
| ChatMessage | 2 years | Soft delete; hard purge optional |
| OtpRecord / QrToken | TTL expiry (minutes) | Automatic TTL index |
| RefreshToken | TTL expiry | Automatic TTL index |
| Notification | 90 days | TTL expiry |
| Enquiry | 24 months | Archive |
| `ipHash` / `ip` in AuditLog | 12 months | Rotation job |

## 6. Implemented analytics aggregations

These run in `server/src/services/analytics.service.ts` and are exposed under
`/api/v1/analytics/*`. All range filters use IST business-day keys; all money is integer paise.

- Members: count `members` and group by `status`/`branch`; lookup `users` so "active" requires
  `isActive`, `isEmailVerified` and member `status: 'active'`; group `createdAt` into daily series.
- Subscriptions: group current and period `status`, count renewals from `previousSubscription`,
  lookup plans by `plan` for popularity, and group active paid subscriptions by `branch`. Past-dated
  active subscriptions are reported as expired; `pending_payment` is excluded from active paid.
- Revenue: match `payments` with `status: 'captured'` and `capturedAt` falling back to `createdAt`;
  `$sum amountPaise` overall, by branch, by daily series and by resolved subscription status.
  `created`/`authorized`, `failed`, refund statuses and `reconciliation_required` are reported
  separately, with `capturedAt`/`failedAt`/`refundedAt` falling back to `createdAt`.
- Attendance: group `attendances` by `date`, `status`, `branch` and IST `checkInAt` hour; visits
  include `present`/`left`, while invalid scans stay in the status breakdown but are excluded from
  visits and series.
- Trainers: group `trainerassignments` by `startedAt`/`status` and `trainingsessions` by
  `startsAt`/`status`; sum `durationMinutes` for `requested`/`confirmed`/`completed` sessions;
  calculate utilization from `traineravailabilities.weeklySlots` plus dated exceptions, active
  linked users and branch membership.
- Branches: combine member, subscription, payment, attendance and completed-session counts per
  branch for the branch comparison table.
- CSV exports reuse these services, apply `limit` to row-level reports, escape cells and neutralise
  formula-prefix values through `server/src/utils/csv.util.ts`.

Supporting indexes now cover member `branch` + `status`/`createdAt`, subscription
`branch` + `status`/`createdAt`, payment `status` + `capturedAt`/`createdAt` + `branch`, attendance
`branch`/`member` + `date`/`checkInAt`, and trainer assignment/session `branch` + `status` +
`startedAt`/`startsAt`.
