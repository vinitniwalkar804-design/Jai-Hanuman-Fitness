# 03 — Database Design (MongoDB Atlas / Mongoose)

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

MembershipPlan 1──* Subscription *──1 Member
Subscription 1──* Payment
Member 1──* Payment
Member 1──* Attendance
Member 1──* WorkoutLog *──1 WorkoutPlan *──* Exercise
Member 1──* Notification
Member 1──* OtpRecord (by email/phone)
Member 1──* RefreshToken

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
| `phone` | String | required, unique, E.164-ish (`+91XXXXXXXXXX`) |
| `passwordHash` | String | required (except OTP-only signup), bcrypt, `select:false` |
| `role` | Enum | `admin` \| `trainer` \| `member` — default `member` |
| `isActive` | Boolean | default `true` (deactivation = soft ban) |
| `isEmailVerified` | Boolean | default `false` |
| `isPhoneVerified` | Boolean | default `false` |
| `avatarUrl` / `avatarPublicId` | String | Cloudinary |
| `lastLoginAt` | Date | |
| `failedLoginAttempts` | Number | default 0 |
| `lockedUntil` | Date | brute-force lockout window |
| `passwordChangedAt` | Date | invalidates access tokens issued before this |
| `twoFactorEnabled` | Boolean | default `false` (reserved) |
| `notificationPreferences` | Embedded | `{ email: Boolean, inApp: Boolean, sms: Boolean }` |
| `createdBy` | ObjectId → User | admin-created accounts |
| `deletedAt` | Date | soft delete |

**Relationships:** 1→1 `Member` (when `role=member`); 1→1 `TrainerProfile` (when `role=trainer`).
**Indexes:** `{ email: 1 }` unique; `{ phone: 1 }` unique; `{ role: 1, isActive: 1 }`;
`{ createdBy: 1 }`; `{ deletedAt: 1 }` (sparse).
**Security:** `passwordHash` is never selected by default and never returned by any controller.

---

### DB-02 `Member` — `members`

**Purpose:** The gym-facing profile and membership state of a paying member. One-to-one with
`User` (`role=member`).

| Field | Type | Notes |
|-------|------|-------|
| `user` | ObjectId → User | required, unique |
| `memberCode` | String | required, unique, human-readable (`JHF000123`) |
| `branch` | ObjectId → Branch | required — home branch |
| `status` | Enum | `pending_verification` \| `active` \| `inactive` \| `suspended` \| `cancelled` |
| `joiningDate` | Date | default now |
| `currentSubscription` | ObjectId → Subscription | denormalised pointer for fast reads |
| `plan` | ObjectId → MembershipPlan | convenience pointer to current plan |
| `planExpiryDate` | Date | denormalised for fast queries/UI |
| `trainer` | ObjectId → TrainerProfile | assigned coach (nullable) |
| `heightCm` / `weightKg` | Number | for BMI/progress |
| `goal` | String | `lose_weight` \| `gain_muscle` \| `endurance` \| `general` |
| `bloodGroup` | String | optional |
| `gender` | Enum | `male` \| `female` \| `other` \| `prefer_not_to_say` |
| `dateOfBirth` | Date | optional |
| `emergencyContact` | Embedded | `{ name, relation, phone }` |
| `medicalNotes` | String | sensitive — visible to admin/trainer only, never returned to other members |
| `totalVisits` | Number | denormalised counter, default 0 |
| `lastVisitDate` | Date | denormalised |
| `notes` | String | admin-only internal notes |
| `deletedAt` | Date | |

**Relationships:** `user` 1→1; `branch`, `trainer`, `plan`, `currentSubscription` → refs.
**Indexes:** `{ user: 1 }` unique; `{ memberCode: 1 }` unique; `{ branch: 1, status: 1 }`;
`{ planExpiryDate: 1 }` (expiry job); `{ trainer: 1 }`; `{ status: 1, createdAt: -1 }`.

---

### DB-03 `TrainerProfile` — `trainerprofiles`

**Purpose:** Coaching profile of staff who deliver training. One-to-one with `User` (`role=trainer`).

| Field | Type | Notes |
|-------|------|-------|
| `user` | ObjectId → User | required, unique |
| `employeeCode` | String | unique, sparse |
| `designation` | String | e.g. "Senior Strength Coach" |
| `specializations` | [String] | e.g. `['Weight Loss','Strength','Hypertrophy']` |
| `certifications` | [{ title, issuer, year, certificateUrl }] | embedded |
| `experienceYears` | Number | |
| `bio` | String | public-facing |
| `photoUrl` / `photoPublicId` | String | Cloudinary |
| `branches` | [ObjectId → Branch] | **branch scope** — a trainer only sees these branches |
| `feePerSession` | Number (paise) | optional |
| `languages` | [String] | |
| `availability` | Embedded | weekly slots `[{ day, startTime, endTime }]` |
| `rating` | Number | denormalised average, default 0 |
| `ratingCount` | Number | default 0 |
| `isAvailable` | Boolean | default `true` |
| `deletedAt` | Date | |

**Relationships:** `user` 1→1; `branches` many→many with `Branch`.
**Indexes:** `{ user: 1 }` unique; `{ employeeCode: 1 }` unique sparse; `{ branches: 1 }`;
`{ specializations: 1 }`; `{ isAvailable: 1, deletedAt: 1 }`.

---

### DB-04 `Branch` — `branches`

**Purpose:** A physical gym location. Central to authorization scoping and reporting.

| Field | Type | Notes |
|-------|------|-------|
| `name` | String | required |
| `slug` | String | required, unique, URL-safe |
| `code` | String | unique, e.g. `JHF-BPL-01` |
| `addressLine1` / `addressLine2` | String | |
| `city` / `state` / `pincode` | String | required / required / required |
| `country` | String | default `India` |
| `geo` | `{ type: 'Point', coordinates: [lon, lat] }` | GeoJSON — enables `$near` queries |
| `phone` / `email` | String | |
| `openingHours` | Embedded | `[{ day, openTime, closeTime }]` |
| `facilities` | [String] | e.g. `['Steam Room','Parking','Locker Room']` |
| `images` | [{ url, publicId, caption }] | Cloudinary |
| `capacity` | Number | max members |
| `isActive` | Boolean | default `true` |
| `openedAt` | Date | |
| `deletedAt` | Date | |

**Relationships:** referenced by `Member`, `TrainerProfile`, `MembershipPlan`, `Attendance`, `Enquiry`, `Subscription`.
**Indexes:** `{ slug: 1 }` unique; `{ code: 1 }` unique sparse; `{ city: 1, isActive: 1 }`;
`{ geo: '2dsphere' }`.

---

### DB-05 `MembershipPlan` — `membershipplans`

**Purpose:** A purchasable product definition (price, duration, entitlements).

| Field | Type | Notes |
|-------|------|-------|
| `name` | String | required |
| `slug` | String | required, unique |
| `tier` | String | `basic` \| `standard` \| `premium` \| `elite` |
| `description` | String | |
| `price` | Number | **paise**, required |
| `currency` | String | default `INR` |
| `durationDays` | Number | required, > 0 |
| `sessionsPerWeek` | Number | nullable = unlimited |
| `includesPersonalTraining` | Boolean | default `false` |
| `includesNutritionPlan` | Boolean | default `false` |
| `features` | [String] | bullet list shown on pricing page |
| `branchIds` | [ObjectId → Branch] | empty ⇒ available at all branches |
| `maxMembersPerBranch` | Number | optional cap |
| `displayOrder` | Number | pricing page ordering |
| `isPopular` | Boolean | highlight badge |
| `isActive` | Boolean | default `true` |
| `validFrom` / `validTo` | Date | optional price-window validity |
| `deletedAt` | Date | |

**Relationships:** referenced by `Subscription`, `Member` (pointer), `Enquiry` (interest).
**Indexes:** `{ slug: 1 }` unique; `{ isActive: 1, displayOrder: 1 }`; `{ branchIds: 1 }`; `{ tier: 1 }`.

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
| `status` | Enum | `created` \| `authorized` \| `captured` \| `failed` \| `refunded` \| `partially_refunded` |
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

**Relationships:** `member`, `subscription`, `plan`, `branch` → refs.
**Indexes:** `{ member: 1, createdAt: -1 }`; `{ razorpayOrderId: 1 }` unique sparse;
`{ razorpayPaymentId: 1 }` unique sparse; `{ receiptNo: 1 }` unique; `{ status: 1, createdAt: -1 }`;
`{ branch: 1, createdAt: -1 }`; `{ idempotencyKey: 1 }` unique sparse.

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

**Relationships:** `member`, `branch`, `subscription`, `qrToken`, `recordedBy` → refs.
**Indexes:**
- `{ member: 1, date: 1 }` — member history
- `{ branch: 1, date: 1 }` — branch roster
- **`{ member: 1, date: 1, source: 1 }` unique (partial, `status: 'present'`)** — duplicate guard
  *(alternative implementation: unique on `{member, date}` when policy allows one visit/day — confirm with owner, see Q-05)*
- `{ checkInAt: -1 }` — recent activity
- `{ member: 1, checkInAt: -1 }` — stats

---

### DB-09 `QrToken` — `qrtokens`

**Purpose:** Short-lived, single-use credential that a member presents as a QR code at the gate.

| Field | Type | Notes |
|-------|------|-------|
| `member` | ObjectId → Member | required |
| `branch` | ObjectId → Branch | required — the branch the token is valid at |
| `tokenHash` | String | required, unique — SHA-256 of the raw token; raw token never stored |
| `purpose` | Enum | `attendance` |
| `expiresAt` | Date | required — TTL index (default TTL 60–120 s) |
| `usedAt` | Date | set on redemption |
| `attendance` | ObjectId → Attendance | set on redemption |
| `sessionId` | String | ties to the issuing device/session for replay defence |
| `ipHash` | String | |

**Indexes:** `{ tokenHash: 1 }` unique; `{ member: 1, createdAt: -1 }`; `{ expiresAt: 1 }` TTL (`expireAfterSeconds: 0`);
`{ usedAt: 1 }`.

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

**Purpose:** One-time password lifecycle for registration, verification and password reset.

| Field | Type | Notes |
|-------|------|-------|
| `identifier` | String | email or phone, lowercased — required |
| `identifierType` | Enum | `email\|phone` |
| `purpose` | Enum | `register\|verify_email\|verify_phone\|login\|reset_password\|change_password` |
| `codeHash` | String | required — bcrypt/HMAC hash of the code |
| `attempts` | Number | default 0, max 5 |
| `maxAttempts` | Number | default 5 |
| `expiresAt` | Date | required — TTL index |
| `consumedAt` | Date | set on successful verification (single-use) |
| `requestIpHash` | String | |
| `userAgent` | String | truncated |
| `requestId` | String | rate-limit correlation |

**Indexes:** `{ identifier: 1, purpose: 1 }`; `{ codeHash: 1 }`; `{ expiresAt: 1 }` TTL;
`{ createdAt: -1 }`; `{ requestIpHash: 1 }`.

---

### DB-15 `Notification` — `notifications`

**Purpose:** In-app notification for a user (and a log of what was sent).

| Field | Type | Notes |
|-------|------|-------|
| `user` | ObjectId → User | required |
| `type` | Enum | `enquiry\|payment\|membership\|attendance\|workout\|chat\|system\|promotion` |
| `title` | String | required |
| `body` | String | |
| `payload` | Mixed | deep-link info `{ resourceType, resourceId }` |
| `actionUrl` | String | |
| `severity` | Enum | `info\|success\|warning\|critical` |
| `isRead` | Boolean | default `false` |
| `readAt` | Date | |
| `emailSent` | Boolean | default `false` |
| `emailSentAt` | Date | |
| `expiresAt` | Date | TTL for transient notices |

**Indexes:** `{ user: 1, isRead: 1, createdAt: -1 }`; `{ type: 1 }`; `{ expiresAt: 1 }` TTL sparse.

---

### DB-16 `ChatRoom` — `chatrooms`

**Purpose:** A conversation container. Rooms are created by the server only.

| Field | Type | Notes |
|-------|------|-------|
| `type` | Enum | `trainer_member\|trainer_support\|admin_member` |
| `participants` | [ObjectId → User] | required, min 2 — **authorization source** |
| `trainer` | ObjectId → TrainerProfile | |
| `member` | ObjectId → Member | |
| `branch` | ObjectId → Branch | |
| `subscription` | ObjectId → Subscription | optional context |
| `lastMessage` | Embedded | `{ body, sender, at }` for list preview |
| `lastMessageAt` | Date | |
| `messageCount` | Number | default 0 |
| `isClosed` | Boolean | default `false` |
| `closedBy` / `closedAt` | ObjectId → User / Date | |

**Indexes:** `{ participants: 1 }`; `{ member: 1, type: 1 }`; `{ trainer: 1 }`;
`{ lastMessageAt: -1 }`; `{ branch: 1 }`.

---

### DB-17 `ChatMessage` — `chatmessages`

**Purpose:** A single chat message.

| Field | Type | Notes |
|-------|------|-------|
| `room` | ObjectId → ChatRoom | required |
| `sender` | ObjectId → User | required |
| `body` | String | required, max 4000 |
| `type` | Enum | `text\|image\|system\|file` |
| `attachment` | Embedded | `{ url, publicId, mimeType, size }` (Cloudinary) |
| `readBy` | [ObjectId → User] | |
| `deliveredTo` | [ObjectId → User] | |
| `editedAt` | Date | |
| `deletedAt` | Date | soft delete |
| `clientMessageId` | String | idempotency key from client, unique per room |

**Indexes:** `{ room: 1, createdAt: 1 }`; `{ sender: 1 }`; `{ room: 1, sender: 1, clientMessageId: 1 }` unique sparse.

---

### DB-18 `RefreshToken` — `refreshtokens`

**Purpose:** Stored, rotating refresh tokens enabling revocation and multi-session control.

| Field | Type | Notes |
|-------|------|-------|
| `user` | ObjectId → User | required |
| `tokenHash` | String | required, unique — SHA-256; raw token only in the httpOnly cookie |
| `family` | String | rotation family id — reuse of an old token kills the family |
| `issuedAt` / `expiresAt` | Date | required |
| `revokedAt` | Date | |
| `revokedReason` | String | `rotated\|logout\|logout_all\|reuse_detected\|admin_revoked` |
| `replacedBy` | ObjectId → RefreshToken | |
| `userAgent` / `ipHash` | String | |
| `isActive` | Boolean | derived |

**Indexes:** `{ tokenHash: 1 }` unique; `{ user: 1, isActive: 1 }`; `{ family: 1 }`;
`{ expiresAt: 1 }` TTL.

---

### DB-19 `AuditLog` — `auditlogs`

**Purpose:** Tamper-evident-ish record of privileged actions.

| Field | Type | Notes |
|-------|------|-------|
| `actor` | ObjectId → User | who |
| `actorRole` | String | role at time of action |
| `action` | String | e.g. `member.suspend`, `payment.refund`, `plan.update` |
| `entityType` | String | `Member\|Payment\|Plan\|...` |
| `entityId` | ObjectId | |
| `before` | Mixed | snapshot |
| `after` | Mixed | snapshot |
| `ip` / `userAgent` | String | |
| `requestId` | String | correlation id |
| `severity` | Enum | `info\|warning\|critical` |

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

## 4. Model-to-feature matrix

| Model | Public site | Member app | Admin app |
|-------|:---:|:---:|:---:|
| User | — | read | CRUD |
| Member | — | read/write own | CRUD |
| TrainerProfile | read (public fields) | read assigned | CRUD |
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
| Member / TrainerProfile | Indefinite | Soft delete (`isDeleted`) + anonymisation on request |
| Subscription | Indefinite | Soft cancel |
| ChatMessage | 2 years | Soft delete; hard purge optional |
| OtpRecord / QrToken | TTL expiry (minutes) | Automatic TTL index |
| RefreshToken | TTL expiry | Automatic TTL index |
| Notification | 90 days | TTL expiry |
| Enquiry | 24 months | Archive |
| `ipHash` / `ip` in AuditLog | 12 months | Rotation job |

## 6. Aggregation pipelines to plan (analytics)

- Revenue by month: `payments` match `status:'captured'` → `$group` by `createdAt` month → `$sum amount`.
- Active members by branch: `subscriptions` match `status:'active'` → `$group` by `branch`.
- Attendance trend (daily/weekly): `attendances` match date range → `$group` by `date`.
- Plan mix: `subscriptions` active → `$group` by `plan`.
- Trainer load: `workoutplans`/`members` group by `trainer`.
- Enquiry funnel: `enquiries` → `$group` by `status`.
- Member churn: members whose `planExpiryDate < now` and no new subscription.

These live in `server/src/services/analytics.service.ts`, exposed under `/api/v1/analytics/*`.
