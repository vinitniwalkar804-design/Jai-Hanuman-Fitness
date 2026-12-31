import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * A sellable membership package. Prices are stored as integer paise so currency calculations
 * never depend on floating-point rounding. An empty branch list means the plan is available at
 * every branch.
 */
const membershipPlanSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: [2, 'name must be at least 2 characters'],
      maxlength: [120, 'name must be at most 120 characters'],
    },
    slug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      match: [SLUG_PATTERN, 'slug must be lowercase kebab-case'],
    },
    description: {
      type: String,
      required: true,
      trim: true,
      minlength: [10, 'description must be at least 10 characters'],
      maxlength: [2_000, 'description must be at most 2000 characters'],
    },
    durationDays: {
      type: Number,
      required: true,
      min: [1, 'durationDays must be at least 1'],
      max: [3_650, 'durationDays must be at most 3650'],
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'durationDays must be a whole number',
      },
    },
    pricePaise: {
      type: Number,
      required: true,
      min: [1, 'pricePaise must be at least 1'],
      max: [100_000_000, 'pricePaise must be at most 100000000'],
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'pricePaise must be a whole number',
      },
    },
    currency: {
      type: String,
      enum: ['INR'],
      default: 'INR',
      required: true,
    },
    branchIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Branch' }],
      default: [],
      validate: {
        validator: (value: unknown[]) => new Set(value.map(String)).size === value.length,
        message: 'branchIds must not contain duplicates',
      },
    },
    features: {
      type: [{ type: String, trim: true, maxlength: 120 }],
      default: [],
    },
    displayOrder: {
      type: Number,
      default: 0,
      min: [0, 'displayOrder cannot be negative'],
      max: [9_999, 'displayOrder must be at most 9999'],
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'displayOrder must be a whole number',
      },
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
  },
);

membershipPlanSchema.index({ slug: 1 }, { unique: true });
membershipPlanSchema.index({ isActive: 1, displayOrder: 1 });
membershipPlanSchema.index({ branchIds: 1 });

export type MembershipPlan = InferSchemaType<typeof membershipPlanSchema>;
export type MembershipPlanDocument = HydratedDocument<MembershipPlan>;

export const MembershipPlanModel: Model<MembershipPlan> =
  (mongoose.models.MembershipPlan as Model<MembershipPlan> | undefined) ??
  model<MembershipPlan>('MembershipPlan', membershipPlanSchema);
