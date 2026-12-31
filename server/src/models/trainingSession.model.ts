import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';

export const TRAINING_SESSION_STATUSES = [
  'requested',
  'confirmed',
  'completed',
  'cancelled',
  'missed',
] as const;
export type TrainingSessionStatus = (typeof TRAINING_SESSION_STATUSES)[number];

export const ACTIVE_TRAINING_SESSION_STATUSES: TrainingSessionStatus[] = ['requested', 'confirmed'];

const rescheduleHistorySchema = new Schema(
  {
    fromDateKey: { type: String, required: true },
    fromStartMinute: { type: Number, required: true },
    fromEndMinute: { type: Number, required: true },
    toDateKey: { type: String, required: true },
    toStartMinute: { type: Number, required: true },
    toEndMinute: { type: Number, required: true },
    reason: { type: String, trim: true, maxlength: 500 },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    changedAt: { type: Date, default: () => new Date(), required: true },
  },
  { _id: false },
);

const trainingSessionSchema = new Schema(
  {
    member: {
      type: Schema.Types.ObjectId,
      ref: 'Member',
      required: true,
    },
    trainer: {
      type: Schema.Types.ObjectId,
      ref: 'TrainerProfile',
      required: true,
    },
    branch: {
      type: Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
    },
    assignment: {
      type: Schema.Types.ObjectId,
      ref: 'TrainerAssignment',
      required: true,
    },
    dateKey: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, 'dateKey must use YYYY-MM-DD format'],
    },
    startMinute: {
      type: Number,
      required: true,
      min: [0, 'startMinute cannot be negative'],
      max: [1439, 'startMinute must be within a day'],
    },
    endMinute: {
      type: Number,
      required: true,
      min: [1, 'endMinute must be after startMinute'],
      max: [1440, 'endMinute must be within a day'],
    },
    durationMinutes: {
      type: Number,
      required: true,
      min: [15, 'durationMinutes must be at least 15'],
      max: [180, 'durationMinutes must be at most 180'],
    },
    startsAt: {
      type: Date,
      required: true,
    },
    endsAt: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: TRAINING_SESSION_STATUSES,
      default: 'requested',
      required: true,
    },
    source: {
      type: String,
      enum: ['member_request', 'staff_created'],
      default: 'staff_created',
      required: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 2_000,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    cancelledBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    cancellationReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    rescheduleHistory: {
      type: [rescheduleHistorySchema],
      default: [],
    },
    busyMinutes: {
      type: [Number],
      default: [],
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: { virtuals: true },
  },
);

trainingSessionSchema.index(
  { trainer: 1, dateKey: 1, busyMinutes: 1 },
  { unique: true, partialFilterExpression: { busyMinutes: { $type: 'number' } } },
);
trainingSessionSchema.index(
  { member: 1, dateKey: 1, busyMinutes: 1 },
  { unique: true, partialFilterExpression: { busyMinutes: { $type: 'number' } } },
);
trainingSessionSchema.index({ status: 1, dateKey: 1 });
trainingSessionSchema.index({ branch: 1, status: 1, startsAt: -1 });
trainingSessionSchema.index({ trainer: 1, dateKey: 1, startMinute: 1 });
trainingSessionSchema.index({ member: 1, dateKey: 1, startMinute: 1 });

trainingSessionSchema.pre('validate', function validateSession() {
  if (this.endMinute <= this.startMinute) {
    this.invalidate('endMinute', 'endMinute must be later than startMinute');
  }
  if (this.endMinute - this.startMinute !== this.durationMinutes) {
    this.invalidate('durationMinutes', 'durationMinutes must match the session time range');
  }
  const busyMinutes = Array.isArray(this.busyMinutes) ? this.busyMinutes : [];
  const holdsSlot = ACTIVE_TRAINING_SESSION_STATUSES.includes(this.status);
  if (holdsSlot && busyMinutes.length === 0) {
    this.invalidate('busyMinutes', 'active sessions must reserve a time slot');
  }
  if (!holdsSlot && busyMinutes.length > 0) {
    this.invalidate('busyMinutes', 'closed sessions cannot reserve a time slot');
  }
});

export type TrainingSession = InferSchemaType<typeof trainingSessionSchema>;
export type TrainingSessionDocument = HydratedDocument<TrainingSession>;

export const TrainingSessionModel: Model<TrainingSession> =
  (mongoose.models.TrainingSession as Model<TrainingSession> | undefined) ??
  model<TrainingSession>('TrainingSession', trainingSessionSchema);
