import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';

/**
 * Professional trainer details attached to a User whose role is `trainer`.
 * Branch assignments are the source of the trainer's future authorization scope.
 */
const trainerProfileSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    branches: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Branch' }],
      default: [],
      validate: {
        validator: (value: unknown[]) => new Set(value.map(String)).size === value.length,
        message: 'branches must not contain duplicates',
      },
    },
    bio: {
      type: String,
      trim: true,
      maxlength: [2_000, 'bio must be at most 2000 characters'],
    },
    specializations: {
      type: [{ type: String, trim: true, maxlength: 80 }],
      default: [],
      validate: {
        validator: (value: string[]) =>
          new Set(value.map((item) => item.toLowerCase())).size === value.length,
        message: 'specializations must not contain duplicates',
      },
    },
    experienceYears: {
      type: Number,
      min: [0, 'experienceYears cannot be negative'],
      max: [80, 'experienceYears must be at most 80'],
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'experienceYears must be a whole number',
      },
    },
    photoUrl: {
      type: String,
      trim: true,
      maxlength: 2_048,
    },
    photoPublicId: {
      type: String,
      trim: true,
      maxlength: 255,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: { virtuals: true },
  },
);

trainerProfileSchema.index({ user: 1 }, { unique: true });

export type TrainerProfile = InferSchemaType<typeof trainerProfileSchema>;
export type TrainerProfileDocument = HydratedDocument<TrainerProfile>;

export const TrainerProfileModel: Model<TrainerProfile> =
  (mongoose.models.TrainerProfile as Model<TrainerProfile> | undefined) ??
  model<TrainerProfile>('TrainerProfile', trainerProfileSchema);
