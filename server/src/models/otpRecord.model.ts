import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';

export const OTP_PURPOSES = ['verify_email', 'reset_password'] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

export const OTP_IDENTIFIER_TYPES = ['email', 'phone'] as const;

/**
 * One-time code lifecycle for email verification.
 *
 * The raw code is never stored or logged. `codeHash` is an HMAC-SHA-256 digest keyed with a
 * server secret. `expiresAt` has a TTL index; a consumed record is retained until then so the
 * single-use check is authoritative.
 */
const otpRecordSchema = new Schema(
  {
    identifier: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    identifierType: {
      type: String,
      enum: OTP_IDENTIFIER_TYPES,
      default: 'email',
      required: true,
    },
    purpose: {
      type: String,
      enum: OTP_PURPOSES,
      required: true,
    },
    codeHash: {
      type: String,
      required: true,
      select: false,
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    maxAttempts: {
      type: Number,
      required: true,
      min: 1,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    consumedAt: {
      type: Date,
    },
    lastSentAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    requestIpHash: {
      type: String,
      trim: true,
      maxlength: 128,
    },
    userAgent: {
      type: String,
      trim: true,
      maxlength: 512,
    },
  },
  { timestamps: true, versionKey: false },
);

otpRecordSchema.index({ identifier: 1, purpose: 1, createdAt: -1 });
otpRecordSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type OtpRecord = InferSchemaType<typeof otpRecordSchema>;
export type OtpRecordDocument = HydratedDocument<OtpRecord>;

export const OtpRecordModel: Model<OtpRecord> =
  (mongoose.models.OtpRecord as Model<OtpRecord> | undefined) ??
  model<OtpRecord>('OtpRecord', otpRecordSchema);
