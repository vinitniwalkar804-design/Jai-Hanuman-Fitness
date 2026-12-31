import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';

export const USER_ROLES = ['admin', 'trainer', 'member'] as const;
export type UserRole = (typeof USER_ROLES)[number];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[1-9]\d{7,14}$/;

/**
 * Account identity and authorization role.
 *
 * Domain data (fitness profile, trainer details) lives in Member/TrainerProfile. Credentials
 * are part of this document so authentication can be added without a schema migration.
 */
const userSchema = new Schema(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: [2, 'fullName must be at least 2 characters'],
      maxlength: [80, 'fullName must be at most 80 characters'],
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      match: [EMAIL_PATTERN, 'email must be a valid email address'],
    },
    phone: {
      type: String,
      trim: true,
      match: [PHONE_PATTERN, 'phone must be a valid international phone number'],
    },
    passwordHash: {
      type: String,
      select: false,
    },
    role: {
      type: String,
      enum: USER_ROLES,
      default: 'member',
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
      required: true,
    },
    emailVerifiedAt: {
      type: Date,
    },
    lastLoginAt: {
      type: Date,
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    lockedUntil: {
      type: Date,
    },
    passwordChangedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      virtuals: true,
      transform: (_document, returned: Record<string, unknown>) => {
        delete returned.passwordHash;
        return returned;
      },
    },
  },
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ phone: 1 }, { unique: true, sparse: true });
userSchema.index({ role: 1, isActive: 1 });

export type User = InferSchemaType<typeof userSchema>;
export type UserDocument = HydratedDocument<User>;

export const UserModel: Model<User> =
  (mongoose.models.User as Model<User> | undefined) ?? model<User>('User', userSchema);
