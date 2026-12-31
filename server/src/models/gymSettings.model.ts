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

/**
 * Gym-wide configuration for the single organisation.
 *
 * This is deliberately not multi-tenant. The immutable `singletonKey` plus its unique index
 * makes the database reject a second settings document even if application code makes a
 * concurrent create request.
 */
const gymSettingsSchema = new Schema(
  {
    singletonKey: {
      type: String,
      enum: ['default'],
      default: 'default',
      required: true,
      immutable: true,
    },
    gymName: {
      type: String,
      required: true,
      trim: true,
      default: 'Jai Hanuman Fitness',
      maxlength: 120,
    },
    tagline: {
      type: String,
      trim: true,
      default: '',
      maxlength: 200,
    },
    contact: {
      phone: { type: String, trim: true, maxlength: 24 },
      email: { type: String, trim: true, lowercase: true, maxlength: 254 },
      whatsapp: { type: String, trim: true, maxlength: 24 },
      address: { type: String, trim: true, maxlength: 500 },
    },
    social: {
      instagram: { type: String, trim: true, maxlength: 500 },
      facebook: { type: String, trim: true, maxlength: 500 },
      youtube: { type: String, trim: true, maxlength: 500 },
      x: { type: String, trim: true, maxlength: 500 },
    },
    businessHours: {
      type: [weeklyHoursSchema],
      default: [],
      validate: {
        validator: (value: Array<{ day: WeekDay }>) => hasUniqueWeekDays(value),
        message: 'businessHours must not contain duplicate days',
      },
    },
    policies: {
      privacyPolicy: { type: String, default: '', maxlength: 50_000 },
      termsAndConditions: { type: String, default: '', maxlength: 50_000 },
      cancellationPolicy: { type: String, default: '', maxlength: 50_000 },
      refundPolicy: { type: String, default: '', maxlength: 50_000 },
    },
    attendanceRules: {
      checkInGraceHours: { type: Number, default: 2, min: 0, max: 24 },
      maxCheckInsPerDay: { type: Number, default: 1, min: 1, max: 10 },
      expiryGraceDays: { type: Number, default: 0, min: 0, max: 90 },
    },
    paymentRules: {
      currency: { type: String, default: 'INR', uppercase: true, trim: true, maxlength: 3 },
      taxPercent: { type: Number, default: 0, min: 0, max: 100 },
      refundPercent: { type: Number, default: 0, min: 0, max: 100 },
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: { virtuals: true },
  },
);

gymSettingsSchema.index({ singletonKey: 1 }, { unique: true });

export type GymSettings = InferSchemaType<typeof gymSettingsSchema>;
export type GymSettingsDocument = HydratedDocument<GymSettings>;

export const GymSettingsModel: Model<GymSettings> =
  (mongoose.models.GymSettings as Model<GymSettings> | undefined) ??
  model<GymSettings>('GymSettings', gymSettingsSchema);
