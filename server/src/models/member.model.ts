import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';

export const MEMBER_STATUSES = [
  'pending_verification',
  'active',
  'inactive',
  'suspended',
  'cancelled',
] as const;

export const MEMBER_GOALS = ['lose_weight', 'gain_muscle', 'endurance', 'general'] as const;

export const MEMBER_GENDERS = ['male', 'female', 'other', 'prefer_not_to_say'] as const;

/**
 * Member-specific profile attached one-to-one to a User with role `member`.
 *
 * Subscription state, payment state and plan validity intentionally live outside this model.
 * `memberCode` is a stable human-readable identifier assigned by the member service.
 */
const memberSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    memberCode: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      minlength: [3, 'memberCode must be at least 3 characters'],
      maxlength: [32, 'memberCode must be at most 32 characters'],
    },
    branch: {
      type: Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
    },
    status: {
      type: String,
      enum: MEMBER_STATUSES,
      default: 'pending_verification',
      required: true,
    },
    joiningDate: {
      type: Date,
      default: Date.now,
    },
    dateOfBirth: {
      type: Date,
      validate: {
        validator: (value: Date) => value.getTime() <= Date.now(),
        message: 'dateOfBirth cannot be in the future',
      },
    },
    gender: {
      type: String,
      enum: MEMBER_GENDERS,
    },
    heightCm: {
      type: Number,
      min: [30, 'heightCm must be at least 30'],
      max: [300, 'heightCm must be at most 300'],
    },
    weightKg: {
      type: Number,
      min: [20, 'weightKg must be at least 20'],
      max: [500, 'weightKg must be at most 500'],
    },
    goal: {
      type: String,
      enum: MEMBER_GOALS,
    },
    bloodGroup: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 8,
    },
    emergencyContact: {
      name: { type: String, trim: true, maxlength: 80 },
      relationship: { type: String, trim: true, maxlength: 60 },
      phone: { type: String, trim: true, maxlength: 24 },
    },
    medicalNotes: {
      type: String,
      trim: true,
      maxlength: [2_000, 'medicalNotes must be at most 2000 characters'],
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: { virtuals: true },
  },
);

memberSchema.index({ user: 1 }, { unique: true });
memberSchema.index({ memberCode: 1 }, { unique: true });
memberSchema.index({ branch: 1, status: 1 });
memberSchema.index({ branch: 1, createdAt: -1 });

export type Member = InferSchemaType<typeof memberSchema>;
export type MemberDocument = HydratedDocument<Member>;

export const MemberModel: Model<Member> =
  (mongoose.models.Member as Model<Member> | undefined) ?? model<Member>('Member', memberSchema);
