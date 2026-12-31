import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';

export const QR_TOKEN_PURPOSES = ['attendance'] as const;
export const QR_TOKEN_REVOKE_REASONS = ['regenerated', 'manual', 'admin'] as const;

/**
 * Short-lived, single-use attendance credential presented by a member as a QR code.
 *
 * Only `sha256(rawToken)` is ever persisted; the raw token is returned to the member once and never
 * stored. The document intentionally holds no personal data — the raw payload the member scans is an
 * opaque random string, so a leaked QR image reveals nothing about the member beyond the opaque
 * token, which expires quickly and can be revoked.
 */
const qrTokenSchema = new Schema(
  {
    member: {
      type: Schema.Types.ObjectId,
      ref: 'Member',
      required: true,
    },
    branch: {
      type: Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
    },
    tokenHash: {
      type: String,
      required: true,
      select: false,
    },
    purpose: {
      type: String,
      enum: QR_TOKEN_PURPOSES,
      default: 'attendance',
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    usedAt: {
      type: Date,
    },
    revokedAt: {
      type: Date,
    },
    revokedReason: {
      type: String,
      enum: QR_TOKEN_REVOKE_REASONS,
    },
    attendance: {
      type: Schema.Types.ObjectId,
      ref: 'Attendance',
    },
    sessionId: {
      type: String,
      trim: true,
      maxlength: 128,
    },
    ipHash: {
      type: String,
      trim: true,
      maxlength: 128,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

qrTokenSchema.index({ tokenHash: 1 }, { unique: true });
qrTokenSchema.index({ member: 1, createdAt: -1 });
qrTokenSchema.index({ member: 1, usedAt: 1, revokedAt: 1 });
qrTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type QrToken = InferSchemaType<typeof qrTokenSchema>;
export type QrTokenDocument = HydratedDocument<QrToken>;

export const QrTokenModel: Model<QrToken> =
  (mongoose.models.QrToken as Model<QrToken> | undefined) ??
  model<QrToken>('QrToken', qrTokenSchema);
