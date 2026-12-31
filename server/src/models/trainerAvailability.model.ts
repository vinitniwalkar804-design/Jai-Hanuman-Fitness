import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';
import { WEEK_DAYS } from './shared/weekly-hours.schema.js';

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function timeToMinutes(value: string): number {
  const hours = Number(value.slice(0, 2));
  const minutes = Number(value.slice(3, 5));
  return hours * 60 + minutes;
}

function isValidAvailabilitySlot(slot: {
  startTime: string;
  endTime: string;
  breakStart?: string | null;
  breakEnd?: string | null;
}): boolean {
  const start = timeToMinutes(slot.startTime);
  const end = timeToMinutes(slot.endTime);
  if (end <= start) {
    return false;
  }
  if (!slot.breakStart || !slot.breakEnd) {
    return !slot.breakStart && !slot.breakEnd;
  }
  const breakStart = timeToMinutes(slot.breakStart);
  const breakEnd = timeToMinutes(slot.breakEnd);
  return breakEnd > breakStart && breakStart >= start && breakEnd <= end;
}

const availabilitySlotSchema = new Schema(
  {
    startTime: {
      type: String,
      required: true,
      match: [TIME_PATTERN, 'startTime must use 24-hour HH:mm format'],
    },
    endTime: {
      type: String,
      required: true,
      match: [TIME_PATTERN, 'endTime must use 24-hour HH:mm format'],
    },
    breakStart: {
      type: String,
      match: [TIME_PATTERN, 'breakStart must use 24-hour HH:mm format'],
    },
    breakEnd: {
      type: String,
      match: [TIME_PATTERN, 'breakEnd must use 24-hour HH:mm format'],
    },
  },
  { _id: false },
);

availabilitySlotSchema.pre('validate', function validateSlot() {
  if (!isValidAvailabilitySlot(this.toObject())) {
    this.invalidate('endTime', 'availability times must be ordered and contain any break');
  }
});

const weeklyAvailabilitySlotSchema = new Schema(
  {
    day: { type: String, enum: WEEK_DAYS, required: true },
    startTime: {
      type: String,
      required: true,
      match: [TIME_PATTERN, 'startTime must use 24-hour HH:mm format'],
    },
    endTime: {
      type: String,
      required: true,
      match: [TIME_PATTERN, 'endTime must use 24-hour HH:mm format'],
    },
    breakStart: {
      type: String,
      match: [TIME_PATTERN, 'breakStart must use 24-hour HH:mm format'],
    },
    breakEnd: {
      type: String,
      match: [TIME_PATTERN, 'breakEnd must use 24-hour HH:mm format'],
    },
  },
  { _id: false },
);

weeklyAvailabilitySlotSchema.pre('validate', function validateSlot() {
  if (!isValidAvailabilitySlot(this.toObject())) {
    this.invalidate('endTime', 'availability times must be ordered and contain any break');
  }
});

const availabilityExceptionSchema = new Schema(
  {
    dateKey: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, 'dateKey must use YYYY-MM-DD format'],
    },
    type: { type: String, enum: ['unavailable', 'custom'], required: true },
    slots: { type: [availabilitySlotSchema], default: [] },
    reason: { type: String, trim: true, maxlength: 200 },
  },
  { _id: false },
);

availabilityExceptionSchema.pre('validate', function validateException() {
  if (this.type === 'custom' && this.slots.length === 0) {
    this.invalidate('slots', 'custom exceptions require at least one slot');
  }
  if (this.type === 'unavailable' && this.slots.length > 0) {
    this.invalidate('slots', 'unavailable exceptions cannot define slots');
  }
});

const trainerAvailabilitySchema = new Schema(
  {
    trainer: {
      type: Schema.Types.ObjectId,
      ref: 'TrainerProfile',
      required: true,
    },
    timezone: {
      type: String,
      enum: ['Asia/Kolkata'],
      default: 'Asia/Kolkata',
      required: true,
    },
    slotMinutes: {
      type: Number,
      required: true,
      min: [15, 'slotMinutes must be at least 15'],
      max: [180, 'slotMinutes must be at most 180'],
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'slotMinutes must be a whole number',
      },
    },
    bufferMinutes: {
      type: Number,
      required: true,
      default: 0,
      min: [0, 'bufferMinutes cannot be negative'],
      max: [60, 'bufferMinutes must be at most 60'],
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'bufferMinutes must be a whole number',
      },
    },
    weeklySlots: {
      type: [weeklyAvailabilitySlotSchema],
      default: [],
      validate: {
        validator: (value: Array<{ day: string }>) =>
          new Set(value.map((slot) => slot.day)).size === value.length,
        message: 'weeklySlots must not contain duplicate days',
      },
    },
    exceptions: {
      type: [availabilityExceptionSchema],
      default: [],
      validate: {
        validator: (value: Array<{ dateKey: string }>) =>
          new Set(value.map((exception) => exception.dateKey)).size === value.length,
        message: 'exceptions must not contain duplicate dates',
      },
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

trainerAvailabilitySchema.index({ trainer: 1 }, { unique: true });

export const TRAINER_AVAILABILITY_EXCEPTION_TYPES = ['unavailable', 'custom'] as const;
export type TrainerAvailabilityExceptionType =
  (typeof TRAINER_AVAILABILITY_EXCEPTION_TYPES)[number];

export type TrainerAvailability = InferSchemaType<typeof trainerAvailabilitySchema>;
export type TrainerAvailabilityDocument = HydratedDocument<TrainerAvailability>;

export const TrainerAvailabilityModel: Model<TrainerAvailability> =
  (mongoose.models.TrainerAvailability as Model<TrainerAvailability> | undefined) ??
  model<TrainerAvailability>('TrainerAvailability', trainerAvailabilitySchema);
