import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';
import {
  hasUniqueWeekDays,
  weeklyHoursSchema,
  type WeekDay,
} from './shared/weekly-hours.schema.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * A physical gym branch. Branches are referenced by members and trainer profiles and will be
 * the unit of authorization scoping in later phases.
 */
const branchSchema = new Schema(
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
    addressLine1: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    addressLine2: {
      type: String,
      trim: true,
      maxlength: 200,
    },
    city: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    state: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    pincode: {
      type: String,
      required: true,
      trim: true,
      maxlength: 12,
    },
    country: {
      type: String,
      trim: true,
      default: 'India',
      maxlength: 80,
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 24,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      match: [EMAIL_PATTERN, 'email must be a valid email address'],
    },
    openingHours: {
      type: [weeklyHoursSchema],
      default: [],
      validate: {
        validator: (value: Array<{ day: WeekDay }>) => hasUniqueWeekDays(value),
        message: 'openingHours must not contain duplicate days',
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
    toJSON: { virtuals: true },
  },
);

branchSchema.index({ slug: 1 }, { unique: true });

export type Branch = InferSchemaType<typeof branchSchema>;
export type BranchDocument = HydratedDocument<Branch>;

export const BranchModel: Model<Branch> =
  (mongoose.models.Branch as Model<Branch> | undefined) ?? model<Branch>('Branch', branchSchema);
