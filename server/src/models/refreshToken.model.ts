import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';

export const REFRESH_TOKEN_REVOKE_REASONS = [
  'rotated',
  'logout',
  'logout_all',
  'reuse_detected',
  'password_reset',
  'account_disabled',
  'admin_revoked',
  'expired',
] as const;

/**
 * A rotating refresh-token session.
 *
 * Only a SHA-256 hash of the raw token is stored; the raw value lives exclusively in the
 * HttpOnly cookie. `family` links a rotation chain so reuse of a revoked token can revoke the
 * whole chain.
 */
const refreshTokenSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    tokenHash: {
      type: String,
      required: true,
      select: false,
    },
    family: {
      type: String,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
    },
    revokedReason: {
      type: String,
      enum: REFRESH_TOKEN_REVOKE_REASONS,
    },
    replacedBy: {
      type: Schema.Types.ObjectId,
      ref: 'RefreshToken',
    },
    userAgent: {
      type: String,
      trim: true,
      maxlength: 512,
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
    toJSON: {
      virtuals: true,
      transform: (_document, returned: Record<string, unknown>) => {
        delete returned.tokenHash;
        return returned;
      },
    },
  },
);

refreshTokenSchema.index({ tokenHash: 1 }, { unique: true });
refreshTokenSchema.index({ user: 1, revokedAt: 1 });
refreshTokenSchema.index({ family: 1 });
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type RefreshToken = InferSchemaType<typeof refreshTokenSchema>;
export type RefreshTokenDocument = HydratedDocument<RefreshToken>;

export const RefreshTokenModel: Model<RefreshToken> =
  (mongoose.models.RefreshToken as Model<RefreshToken> | undefined) ??
  model<RefreshToken>('RefreshToken', refreshTokenSchema);
