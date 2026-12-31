# 05 — Third-Party Integrations

All integrations are **server-side only**. The browser talks to our API; our API talks to the
providers. No provider secret ever reaches the client bundle.

> **Implementation status: email (mock + Brevo HTTP adapters), Razorpay test-mode payments,
> internal QR attendance tokens and Socket.IO chat/notification delivery are implemented and
> covered by automated tests. Cloudinary remains design-only. Real credentials are not committed;
> see `10-environment.md` for variable names.**

---

## 1. Brevo — transactional email & OTP

**Purpose:** send OTP codes, welcome mail, payment receipts, renewal reminders, password reset
links, and admin broadcasts.

| Aspect | Decision |
|--------|----------|
| Transport | Brevo **REST API** (`POST /v3/smtp/email`) via `fetch`; no SMTP credentials and no `nodemailer` dependency |
| Modes | `mock` (in-memory outbox for local/tests) and `brevo` (production) |
| Account type | Brevo free tier (300 emails/day) is sufficient for a single gym at launch |
| Templates | Server-side text templates in the mail service; no external template repository is required |
| From address | `noreply@<gym-domain>` — requires a verified sender/domain in Brevo |

### 1.1 Email inventory

| Status | Trigger | Recipients |
|--------|---------|------------|
| Implemented | Email verification / login OTP | user email |
| Implemented | Password reset link | user email |
| Planned | Welcome, payment receipt, renewal reminders, broadcasts | member/admin email |

### 1.2 Implementation notes

- `getMailService()` returns the in-memory mock in `mock`/test mode and `BrevoMailProvider` when
  `MAIL_MODE=brevo`.
- Auth sends catch provider failures and log a redacted error; a mail failure does not leak the
  provider key into logs or responses.
- Production requires `MAIL_MODE=brevo`, a real verified sender, and an HTTPS Brevo API URL.
- Auth email endpoints use bounded per-IP and per-identity rate limiters plus OTP cooldown caps.

### 1.3 Testing approach

Mail provider tests use the in-memory adapter and a recording/rejecting fake; no test calls Brevo.
Sender/template rendering is asserted through the mail service interface.

---

## 2. Razorpay — payments (TEST MODE)

**Purpose:** collect membership payments.

| Aspect | Decision |
|--------|----------|
| Mode | **Test mode only**; production startup refuses `RAZORPAY_MODE=live` |
| SDK | None — server-side REST calls via `fetch` to `https://api.razorpay.com/v1` |
| Keys | `RAZORPAY_KEY_ID` + `RAZORPAY_KEY_SECRET` are server-only; the public key id is returned by `GET /payments/config` |
| Order creation | Server-side via `POST /payments/orders` → `POST /v1/orders` |
| Client checkout | Razorpay Checkout.js with the public key id + `order_id` + handler callback |
| Verification | Client calls `POST /payments/verify` with `razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature` |
| Server check | The server also fetches `GET /v1/payments/:id` to confirm amount, currency, order association and status |
| Webhook | `POST /api/v1/webhooks/razorpay` verifies the `x-razorpay-signature` HMAC over the raw body |
| Webhook events | `payment.captured`, `order.paid`, `payment.failed`; refund events are not processed |
| Refunds | Not implemented |

### 2.1 Verification design (the critical control)

```
expected = HMAC_SHA256(order_id + "|" + payment_id, RAZORPAY_KEY_SECRET)
valid    = timingSafeEqual(expected, receivedSignature)
```

Then, additionally:
1. Fetch the payment from Razorpay's API and confirm `status` is `captured` (or `authorized`, which
   is treated as captured).
2. Confirm `payment.order_id` matches our stored `Payment.razorpayOrderId`.
3. Confirm `payment.amount` matches the server-side `Payment.amountPaise` / subscription amount.
4. Confirm `payment.currency` is `INR` and matches the stored payment currency.
5. Confirm the provider payment id is not already linked to a different payment record
   (unique-index/idempotent handling).

**If any check fails → the subscription stays `pending_payment` and no access is granted.**

### 2.2 Idempotency

- `Idempotency-Key` header on `POST /payments/orders` → stored uniquely on `Payment`.
- A repeated request with the same key returns the original Razorpay order.
- The webhook handler stores an event id derived from the signed payload only; unsigned headers
  cannot influence replay protection, and duplicate events are ignored.
- `POST /payments/verify` is safe to call repeatedly — the second call returns the already
  captured payment rather than double-activating.

### 2.3 Test-mode notes for the team

- Test cards: `4111 1111 1111 1111` (success), `4000 0000 0000 0002` (failure).
- Test UPI: `success@razorpay` / `failure@razorpay`.
- Razorpay **webhooks do not fire reliably to `localhost`**; local testing must therefore rely on
  the client-driven `/payments/verify` path or a local tunnel with signed test payloads.
- In hosted environments set the Razorpay webhook URL to
  `https://<api-domain>/api/v1/webhooks/razorpay` and enable only `payment.captured`, `order.paid`
  and `payment.failed` with the deployed `RAZORPAY_WEBHOOK_SECRET`.
- Test-mode orders and payments appear in the Razorpay dashboard under "Test mode".
- **Never** switch to live keys in a shared environment. Live mode requires a separate deployment
  target and a separate set of environment variables.

### 2.4 Payment state machine and reconciliation

Both capture paths — the client callback (`POST /payments/verify`) and the signed webhook
(`POST /webhooks/razorpay`) — funnel through a single internal state machine
(`settleCapturedPayment`). This guarantees the two paths can never diverge and that a capture is
never silently lost.

**Payment states:** `created` → `captured` | `failed` | `reconciliation_required`;
`authorized` is treated as captured; `refunded` / `partially_refunded` are reserved for the future
refund workflow (no refunds are issued automatically).

**Invariants (enforced without multi-document transactions, so they hold on a standalone MongoDB):**

1. A subscription is activated by exactly one atomic, conditional update
   (`pending_payment` → `active`, adding the payment id to `paymentIds`). Concurrent captures can
   never double-activate or double-count.
2. Every captured payment ends in one of three states: it activated its subscription, it was a
   harmless no-op because the subscription was already active, or it is flagged
   `reconciliation_required`. It is never left silently `captured` with an inactive subscription.
3. An unauthenticated caller can never mutate a payment: signature verification precedes every
   write, and a failed signature only records an audit event.
4. Repeated deliveries (duplicate webhooks, verify replays, out-of-order events) are idempotent:
   the `created`/`failed` → `captured` claim is a single atomic conditional update.

**When a capture cannot grant access** (for example the subscription was cancelled while the
capture was in flight, or the member already has another active subscription) the payment moves to
`reconciliation_required` with a bounded `reconciliationReason` (e.g. `SUBSCRIPTION_CANCELLED`,
`SUBSCRIPTION_EXPIRED`, `SUBSCRIPTION_MISSING`, `OTHER_ACTIVE_SUBSCRIPTION`). The provider capture
data (`paymentId`, `capturedAt`) is preserved so the money is always visible in the ledger. No
refund or capture is ever issued automatically.

**Resolution.** An admin inspects the reconciliation report and either re-activates the intended
subscription or handles the money out-of-band (manual refund). The reconciliation run is
idempotent and only performs safe repairs:

- a flagged payment whose subscription is now active is returned to `captured`;
- a captured payment whose subscription can no longer grant access (and which was never applied) is
  flagged;
- a captured payment for a still-`pending_payment` subscription is applied.

A payment that was legitimately applied and whose subscription later expired/cancelled is **not**
flagged: drift is defined as "captured and the payment id is absent from the subscription's
`paymentIds`".

Every transition is recorded in the payment's append-only `statusHistory` and in the audit log
(`payment.reconciliation_required`, `payment.reconciled`, `payment.reconciliation_run`).

### 2.5 Webhook abuse protection

The webhook endpoint is unauthenticated by design (the HMAC is the authenticity check), so it is
hardened against floods:

- a per-IP, bounded in-memory rate limiter (`RATE_LIMIT_WEBHOOK_MAX` per
  `RATE_LIMIT_WEBHOOK_WINDOW_MINUTES`);
- a raw-body size cap (`WEBHOOK_MAX_BODY_BYTES`) enforced before the body is buffered; oversize
  requests get `413 PAYLOAD_TOO_LARGE`;
- repeated invalid-signature deliveries are recorded at most `WEBHOOK_INVALID_AUDIT_MAX` times per
  caller per minute, so an attacker cannot grow the audit collection without bound while operators
  still see the start of an attack.

---

## 3. Cloudinary — media storage (planned, not implemented)

**Status:** no Cloudinary SDK, upload route, signed-upload endpoint, transformation helper, or asset
cleanup job exists in this build. `docs/04-api.md` does not expose `/uploads/*` as implemented API
routes, and `CLOUDINARY_*` variables are not read by the server.

| Aspect | Target design only |
|--------|--------------------|
| Account | Free tier (25 credits / month) if the gym approves it |
| Folder convention | `jai-hanuman-fitness/{branchId|public}/{trainers,branches,exercises,avatars,chat}` |
| Upload path | Server-issued signed params → direct client upload → return `public_id` to the API |
| Validation | Allow-list MIME types and enforce image/video size caps server-side before signing |
| Cleanup | Destroy unreferenced assets when records are deleted |

Do not configure Cloudinary credentials or mark Cloudinary as deployed for this release.

---

## 4. QR-based attendance

**Purpose:** members prove presence with a QR code; trainers scan at the gate.

### 4.1 Flow

1. Member opens **My QR** in the member app.
2. Client calls `GET /attendance/qr`. Server:
   - verifies the member profile is active and the account is enabled,
   - verifies an active subscription or one expired within `ATTENDANCE_GRACE_HOURS`,
   - determines the member's home branch,
   - creates a `QrToken` with a random 32-byte secret,
   - stores **only** `sha256(secret)` in `tokenHash`,
   - sets `expiresAt = now + QR_TOKEN_TTL_SECONDS` (default 60 s),
   - revokes any previously issued unused token for that member.
3. Server returns the **raw** token + `expiresAt` to the client (client renders the QR image
   locally with the `qrcode` library — no image round-trip).
4. The client refreshes after `max(5 s, ttlSeconds - 10 s)` so the displayed code stays fresh
   without racing the expiry. The previous token is revoked on each refresh.
5. Trainer app scans the code with the device camera (`html5-qrcode` or `@zxing/browser`).
6. Trainer app posts the raw code to `POST /attendance/scan`.
7. Server validates (all must pass):
   - `sha256(code)` matches an existing, **unused**, **unexpired**, **unrevoked** `QrToken`;
   - the token's member profile is active and the account is enabled;
   - the member has an active subscription covering today (or is within the grace window);
   - the token's branch matches a branch the trainer is assigned to (unless the trainer is a
     global admin);
   - no open `present` attendance already exists for `{member, date}` (unique partial index);
   - the request is not a replay of a previously consumed token (`usedAt` is null).
8. Server atomically claims the token with a conditional `usedAt` update, creates the `Attendance`
   row and records an audit event. A concurrent duplicate claim receives `409 QR_ALREADY_USED`; a
   duplicate open visit receives `409 DUPLICATE_ATTENDANCE`.
9. The member page reflects the visit on its next overview load; live push awaits Socket.IO.

### 4.2 Anti-forgery properties

| Threat | Mitigation |
|--------|------------|
| Screenshot reuse | Configurable TTL (default 60 s) + single-use + revocation on refresh |
| Token replay after use | Conditional `usedAt` claim; only one concurrent redemption can win |
| Photo of someone else's QR | Physical presence check remains a staff procedure; staff scans record the verifying actor |
| Client forges the attendance API call | The client cannot produce a valid `tokenHash` match; tokens are server-issued |
| Duplicate check-in from double-tap | Unique partial index on `{member, date}` for open visits → `409 DUPLICATE_ATTENDANCE` |
| Trainer's app tampering | The scan endpoint re-validates branch scope server-side |

### 4.3 Manual attendance fallback

Trainers/admins can mark attendance manually (`POST /attendance/manual`) for members without a
smartphone. Manual entries are audit-logged, use `source: 'admin'` and record the acting
`recordedBy` user so they can be excluded from integrity analytics.

---

## 5. Socket.IO — realtime chat and notifications

**Purpose:** realtime, authenticated member↔trainer messaging and user-scoped notification delivery.

| Aspect | Decision |
|--------|----------|
| Server | Socket.IO attached to the same HTTP server in `server/src/index.ts`; `createApp()` stays Supertest-compatible |
| Authentication | `handshake.auth.token` or Bearer `authorization` using the same in-memory access token as REST; no separate chat token |
| Verification | On connect: verify JWT → load `User` → check `isActive` and `passwordChangedAt` → cache `{userId, role, issuedAt, expiresAt}` in `socket.data`; every sensitive event rechecks expiry, active status, role and password changes before processing |
| Rooms | `user:{userId}` (notification delivery) and `conversation:{conversationId}` (chat); no admin branch rooms |
| Room authorization | `conversation:join`, leave, sends, reads and typing events call the chat service participant check every time; archived conversations allow history only and reject writes |
| Persistence | Messages are written through the same service as REST before `message:new` is broadcast; notifications are persisted before `notification:new` is emitted |
| Delivery fallback | REST chat routes provide create/history/read paths when the socket is down; clients fetch missed data on load/reconnect |
| Transport | WebSocket with polling fallback (default Socket.IO); client and server `path` must match (`SOCKET_PATH` / `VITE_SOCKET_PATH`) |
| Presence | Derived from authenticated socket connections and broadcast per conversation as `presence:update` |
| Typing | Ephemeral `typing:update`; server auto-clears after 5 seconds and rate-limits typing events |
| Scale limit | Single Render instance in v1; a Redis adapter is the documented scale path |

### 5.1 Event catalogue

| Direction | Event | Payload | Notes |
|-----------|-------|---------|-------|
| client → server | `conversation:join` | `{ conversationId }` | Acknowledged; emits `conversation:joined` and presence |
| client → server | `conversation:leave` | `{ conversationId }` | Leaves room and clears typing timer |
| client → server | `message:send` | `{ conversationId, body, clientMessageId }` | Rate-limited; uses `sendMessage()` |
| client → server | `message:read` | `{ conversationId, messageId? }` | Uses `markConversationRead()` |
| client → server | `typing:start` / `typing:stop` | `{ conversationId }` | Rate-limited; broadcast to conversation peers only |
| server → client | `conversation:joined` | `{ conversationId }` | |
| server → client | `conversation:updated` | serialized conversation without `unreadCount` | Preview/status changes; recipients get unread counts separately |
| server → client | `conversation:unread-count` | `{ conversationId, count }` | Personal `user:{userId}` room only |
| server → client | `message:new` | serialized message | Conversation room only |
| server → client | `message:read` | `{ conversationId, readAt, readerRole, messageId? }` | Conversation room only |
| server → client | `notification:new` | serialized notification | Personal `user:{userId}` room only |
| server → client | `notification:unread-count` | `{ count }` | Personal `user:{userId}` room only; replaces client-side badge guessing |
| server → client | `presence:update` | `{ conversationId, userId, isOnline }` | Conversation room only |
| server → client | `typing:update` | `{ conversationId, userId, isTyping }` | Conversation peers only |
| server → client | `socket:error` | `{ code, message }` | Also returned in event ack |

### 5.2 Abuse protection

- Server-side message length cap is 2000 characters; REST and socket sends share the limit.
- REST sends use `chatMessageRateLimiter`; socket sends, typing, room joins/leaves and read receipts
  use bounded per-user in-memory limiters configured by `RATE_LIMIT_CHAT_MESSAGE_MAX`,
  `RATE_LIMIT_CHAT_TYPING_MAX`, `RATE_LIMIT_CHAT_EVENT_MAX` and `RATE_LIMIT_CHAT_WINDOW_MINUTES`.
- Every message body is rendered as text by the UI; no HTML rendering or attachment flow is exposed.
- Mail failures in notification delivery are non-fatal; no message content is written to logs.

---

## 6. Integration dependency map

```
Brevo  ← needs User + OtpRecord for the implemented verification/password-reset emails
Razorpay ← needs MembershipPlan (price), Branch, Subscription, Member, Payment
Cloudinary ← planned only; no current dependency
QR attendance ← needs Subscription, Member, Branch, TrainerProfile, Attendance, QrToken
Socket.IO ← needs User, Conversation, Message, Notification, TrainerAssignment
```

## 7. Integration test strategy

| Integration | Test type | Approach |
|-------------|-----------|----------|
| Brevo | Unit | Use the in-memory adapter/fake; assert message content and that failure does not break the request |
| Razorpay | Unit + Integration | Unit: HMAC signature verification with known vectors. Integration: stub provider HTTP responses for capture/failure |
| Cloudinary | None | Not implemented |
| QR | Integration | Full attendance lifecycle against `mongodb-memory-server`: issue → scan → duplicate scan rejected → expired token rejected |
| Socket.IO | Integration | Chat integration suite exercises REST-first persistence, assignment eligibility, idempotency, notification delivery, read receipts and archive blocking; socket handlers enforce handshake auth, participant checks and per-user event limits |

No test in CI will call a live third-party API. Provider behaviour is verified manually during
integration testing with test credentials (documented runbook in `08-deployment.md`).
