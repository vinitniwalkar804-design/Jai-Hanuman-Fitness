# 05 — Third-Party Integrations

All integrations are **server-side only**. The browser talks to our API; our API talks to the
providers. No provider secret ever reaches the client bundle.

> **Implementation status: NONE of these integrations has been implemented, configured, or tested.**
> Every section below is a design. Credentials do not exist yet — see `10-environment.md` for the
> variable names that will be required.

---

## 1. Brevo — transactional email & OTP

**Purpose:** send OTP codes, welcome mail, payment receipts, renewal reminders, password reset
links, and admin broadcasts.

| Aspect | Decision |
|--------|----------|
| Transport | Brevo **SMTP** via `nodemailer` (primary) — simple, works with any provider switch later |
| Fallback | Brevo **REST API** (`POST /v3/smtp/email`) for transactional sends without SMTP |
| Account type | Brevo free tier (300 emails/day) is sufficient for a single gym at launch |
| Templates | Transactional templates kept in `server/src/integrations/brevo/templates/*.html` (versioned in git) |
| From address | `noreply@<gym-domain>` — requires a verified sender/domain in Brevo |
| Template variables | `{{memberName}}`, `{{otp}}`, `{{expiryMinutes}}`, `{{planName}}`, `{{amount}}`, `{{receiptNo}}`, `{{branchName}}` |

### 1.1 Email inventory

| Template key | Trigger | Recipients |
|--------------|---------|------------|
| `otp-verification` | Register / verify / login OTP | member email |
| `welcome-member` | After successful OTP verification | member email |
| `password-reset` | Forgot password | member email |
| `payment-receipt` | Payment captured | member email + optional admin CC |
| `subscription-activated` | Subscription becomes active | member email |
| `subscription-expiring` | Cron job, N days before expiry | member email |
| `subscription-expired` | Cron job, on expiry | member email |
| `enquiry-received` | Public enquiry submitted | customer email (ack) + admin notification |
| `membership-assigned` | Admin assigns a trainer/plan | member email |
| `admin-invite` | Staff account created | new staff email |
| `admin-broadcast` | Admin broadcast | target list |

### 1.2 Implementation notes

- The email service must **never throw into the request path**. Send failures are caught,
  logged, and recorded in `Notification.emailSent = false`; the HTTP request still succeeds.
  A failed receipt email must not roll back a successful payment.
- Every send goes through a small wrapper that records `{ template, to, subject, correlationId }`
  and supports a `dryRun` mode used by tests (no network call).
- Rate limiting: max 3 OTP emails per identifier per 15 minutes, max 10 per IP per hour.

### 1.3 Testing approach

`server/tests/unit/integrations/brevo.test.ts` will mock `nodemailer` transport and assert
template rendering + variable substitution. A `TEST_SMTP` mode can send to a real mailbox only
when explicitly enabled by env var — never by default.

---

## 2. Razorpay — payments (TEST MODE)

**Purpose:** collect membership payments.

| Aspect | Decision |
|--------|----------|
| Mode | **Test mode only** for all development and demos |
| SDK | `razorpay` (Node) |
| Keys | `RAZORPAY_KEY_ID` (safe to expose to the client) + `RAZORPAY_KEY_SECRET` (server only) |
| Order creation | Server-side via `POST /payments/orders` → `razorpay.orders.create` |
| Client checkout | Razorpay Checkout.js with `key_id` + `order_id` + `handler` callback |
| Verification | Client calls `POST /payments/verify` with `razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature` |
| Server check | **Additionally** the server fetches the payment from Razorpay (`GET /v1/payments/:id`) to confirm amount, currency, and status |
| Webhook | `POST /webhooks/razorpay` verifies the `x-razorpay-signature` HMAC over the raw body |
| Refunds | Admin-initiated via `razorpay.payments.refund` |

### 2.1 Verification design (the critical control)

```
expected = HMAC_SHA256(order_id + "|" + payment_id, RAZORPAY_KEY_SECRET)
valid    = timingSafeEqual(expected, receivedSignature)
```

Then, additionally:
1. Fetch the payment from Razorpay's API and confirm `status === 'captured'`.
2. Confirm `payment.amount === subscription.finalAmount` (paise).
3. Confirm `payment.currency === subscription.currency`.
4. Confirm `payment.notes['orderId'] === subscription.reference` (binds the payment to our order).
5. Confirm the payment has not already been consumed (idempotent).

**If any check fails → the subscription stays `pending_payment` and no access is granted.**

### 2.2 Idempotency

- `Idempotency-Key` header on `POST /payments/orders` → stored uniquely on `Payment`.
- A repeated request with the same key returns the original Razorpay order.
- The webhook handler stores the Razorpay event id; duplicate events are ignored.
- `POST /payments/verify` is safe to call repeatedly — the second call returns the already
  captured payment rather than double-activating.

### 2.3 Test-mode notes for the team

- Test cards: `4111 1111 1111 1111` (success), `4000 0000 0000 0002` (failure).
- Test UPI: `success@razorpay` / `failure@razorpay`.
- Razorpay **webhooks do not fire reliably to `localhost`**; local testing must therefore rely on
  the client-driven `/payments/verify` path, with a documented `curl` command to POST a signed
  webhook payload for local testing.
- Test-mode orders and payments appear in the Razorpay dashboard under "Test mode".
- **Never** switch to live keys in a shared environment. Live mode requires a separate deployment
  target and a separate set of environment variables.

---

## 3. Cloudinary — media storage

**Purpose:** store and serve images/videos (trainer photos, branch photos, exercise media, member
avatars, chat attachments).

| Aspect | Decision |
|--------|----------|
| SDK | `cloudinary` (Node) |
| Account | Free tier (25 credits / month) |
| Folder convention | `jai-hanuman-fitness/{branchId|public}/{trainers,branches,exercises,avatars,chat}` |
| Upload path (admin media) | Server returns **signed** upload params → client uploads directly to Cloudinary → client sends the returned `public_id` back |
| Upload path (small files) | `POST /uploads/image` — multipart via `multer` memory storage → server uploads → returns URL + `public_id` |
| Transformation | Delivery URLs with `/upload/w_<width>,h_<height>,c_fill,g_auto,q_auto,f_auto/` |
| Validation | Allowed mime `image/jpeg`, `image/png`, `image/webp`, `video/mp4`; max 5 MB image / 30 MB video |
| Private assets | Exercise/trainer videos could be signed-URL only; v1 keeps all gym media public (no PII) |

### 3.1 Why signed uploads

Direct-to-Cloudinary signed upload avoids proxying large files through the Render web service,
which has request timeouts and memory limits. The server still controls the folder, the max
size, and the allowed resource type.

### 3.2 Cleanup

Deleting a `Exercise`/`Branch`/`TrainerProfile` soft-deletes the record; a background job
destroys the Cloudinary asset if no other record references the `public_id`.

### 3.3 Testing approach

Cloudinary calls are wrapped behind an interface (`uploadImage`, `destroyAsset`) that the tests
replace with an in-memory fake. No test will ever hit the Cloudinary network.

---

## 4. QR-based attendance

**Purpose:** members prove presence with a QR code; trainers scan at the gate.

### 4.1 Flow

1. Member opens **My QR** in the member app.
2. Client calls `GET /attendance/qr`. Server:
   - verifies the member has an `active` subscription,
   - determines the member's home branch,
   - creates a `QrToken` with a random 32-byte secret,
   - stores **only** `sha256(secret)` in `tokenHash`,
   - sets `expiresAt = now + 60s`,
   - invalidates any previously issued unused token for that member.
3. Server returns the **raw** token + `expiresAt` to the client (client renders the QR image
   locally with the `qrcode` library — no image round-trip).
4. The client auto-refreshes every ~45 s (before the 60 s expiry) so the displayed code is always
   fresh. The previous token is invalidated on each refresh.
5. Trainer app scans the code with the device camera (`html5-qrcode` or `@zxing/browser`).
6. Trainer app posts the raw code to `POST /attendance/scan`.
7. Server validates (all must pass):
   - `sha256(code)` matches an existing, **unused**, **unexpired** `QrToken`;
   - the token's member has an active subscription covering today;
   - the token's branch matches a branch the trainer is assigned to (unless the trainer is a
     global admin);
   - the member is not `suspended`;
   - no `Attendance` row already exists for `{member, date, source}` (unique index);
   - the request is not a replay of a previously consumed token (`usedAt` is null).
8. Server creates the `Attendance` row inside a MongoDB transaction, sets `usedAt`, and emits
   `attendance:checkin` to the `branch:{id}` socket room.
9. Member app receives the socket event and shows a live "Checked in at HH:mm" toast.

### 4.2 Anti-forgery properties

| Threat | Mitigation |
|--------|------------|
| Screenshot reuse | 60 s TTL + single-use + invalidation on refresh |
| Token replay after use | `usedAt` set atomically in the same transaction as the attendance insert |
| Photo of someone else's QR | Physical presence check remains a staff procedure; the system records the verifying trainer |
| Client forges the attendance API call | The client cannot produce a valid `tokenHash` match; tokens are server-issued |
| Duplicate check-in from double-tap | Unique partial index + transaction → `409 DUPLICATE_ATTENDANCE` |
| Trainer's app tampering | The scan endpoint re-validates branch scope server-side |

### 4.3 Manual attendance fallback

Trainers/admins can mark attendance manually (`POST /attendance/manual`) for members without a
smartphone. Manual entries are audit-logged and flagged with `source: 'admin'|'trainer'` so they
can be excluded from integrity analytics.

---

## 5. Socket.IO — realtime chat

**Purpose:** realtime, authenticated trainer↔member messaging.

| Aspect | Decision |
|--------|----------|
| Server | Socket.IO attached to the same HTTP server (`index.ts`) |
| Authentication | Handshake `auth: { token }` — a short-lived (5 min) token from `POST /chat/socket-token`, or a full access token |
| Verification | On connection: verify JWT → load `User` → check `isActive` → attach `user` to `socket.data` |
| Rooms | `user:{userId}` (personal), `chat:room:{roomId}` (conversation), `branch:{branchId}` (trainer/admin broadcasts, role-checked) |
| Room authorization | On `chat:join` the server verifies the user is in `ChatRoom.participants`; joining is not requested from the client — the server auto-joins only authorized rooms |
| Persistence | Every message is written to MongoDB **before** broadcast; the socket event carries the persisted document id |
| Delivery fallback | `POST /chat/rooms/:id/messages` provides an HTTP path if the socket is down |
| Transport | WebSocket with polling fallback (default Socket.IO) |
| Reconnection | Client uses `socket.io-client` with exponential backoff; on reconnect it re-issues `chat:sync` to fetch missed messages |
| Scale limit | Single Render instance in v1; a Redis adapter is the documented scale path |

### 5.1 Event catalogue

| Direction | Event | Payload | Notes |
|-----------|-------|---------|-------|
| client → server | `chat:send` | `{ roomId, body, type, clientMessageId }` | Ack with persisted message |
| server → client | `chat:message` | full message object | |
| client → server | `chat:typing` | `{ roomId, isTyping }` | Rate-limited, broadcast ephemeral |
| server → client | `chat:typing` | `{ userId, isTyping }` | |
| client → server | `chat:read` | `{ roomId, messageIds }` | |
| server → client | `chat:read` | `{ roomId, userId, readAt }` | |
| server → client | `notification:new` | notification object | Personal room |
| server → client | `attendance:checkin` | attendance summary | Branch room |
| server → client | `payment:success` | receipt summary | Personal room |
| server → client | `membership:status` | subscription summary | Personal room |

### 5.2 Abuse protection

- Server-side message length limit (4000 chars) and rate limit (e.g. 20 messages / 10 s).
- Every message content is escaped at render time; no `dangerouslySetInnerHTML`.
- Attachments restricted to Cloudinary-hosted media produced through the signed-upload flow.

---

## 6. Integration dependency map

```
Brevo  ← needs User, Member, Subscription, Payment, Enquiry, OtpRecord
Razorpay ← needs MembershipPlan (price), Branch, Subscription, Member, Payment
Cloudinary ← needs TrainerProfile, Branch, Exercise, Member, ChatMessage
QR attendance ← needs Subscription, Member, Branch, TrainerProfile, Attendance, QrToken
Socket.IO ← needs User, ChatRoom, ChatMessage, Notification, Attendance, Payment
```

## 7. Integration test strategy

| Integration | Test type | Approach |
|-------------|-----------|----------|
| Brevo | Unit | Mock the mailer; assert template + variables; assert failure does not break the request |
| Razorpay | Unit + Integration | Unit: signature verify function with known vectors (generate expected HMAC locally). Integration: mock the Razorpay SDK with a fake that mimics capture/failure |
| Cloudinary | Unit | Fake the SDK; assert folder/params and mime/size rejection |
| QR | Integration | Full attendance lifecycle against `mongodb-memory-server`: issue → scan → duplicate scan rejected → expired token rejected |
| Socket.IO | Integration | Connect real socket.io-client to the server with a signed token; assert unauthorized room join is refused |

No test in CI will call a live third-party API. Provider behaviour is verified manually during
integration testing with test credentials (documented runbook in `08-deployment.md`).
