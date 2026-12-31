import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';

export const ATTENDANCE_STATUSES = ['present', 'left', 'invalid'] as const;
export const ATTENDANCE_METHODS = ['qr', 'manual', 'auto'] as const;
export const ATTENDANCE_SOURCES = ['self_scan', 'trainer_scan', 'admin'] as const;

/**
 * An auditable record of a single gym visit.
 *
 * `date` is the IST business day (`YYYY-MM-DD`) and is part of the duplicate guard: at most one
 * *open* (`status: 'present'`) record may exist per member per day, enforced by a unique partial
 * index. Closing a visit flips `status` to `left`, which frees the index slot so a member may
 * re-enter later the same day if the gym permits it.
 *
 * Administrative edits are never destructive: each change appends to `corrections` and is also
 * written to the security audit log.
 */
const correctionSchema = new Schema(
  {
    at: { type: Date, required: true },
    by: { type: Schema.Types.ObjectId, ref: 'User' },
    field: { type: String, required: true, trim: true, maxlength: 40 },
    from: { type: Date },
    to: { type: Date },
    reason: { type: String, trim: true, maxlength: 500 },
  },
  { _id: false },
);

const attendanceSchema = new Schema(
  {
    member: {
      type: Schema.Types.ObjectId,
      ref: 'Member',
      required: true,
    },
    branch: {
      type: Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
    },
    subscription: {
      type: Schema.Types.ObjectId,
      ref: 'Subscription',
    },
    date: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, 'date must be an IST business day (YYYY-MM-DD)'],
    },
    checkInAt: {
      type: Date,
      required: true,
    },
    checkOutAt: {
      type: Date,
    },
    method: {
      type: String,
      enum: ATTENDANCE_METHODS,
      default: 'qr',
      required: true,
    },
    qrToken: {
      type: Schema.Types.ObjectId,
      ref: 'QrToken',
    },
    recordedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    status: {
      type: String,
      enum: ATTENDANCE_STATUSES,
      default: 'present',
      required: true,
    },
    deviceInfo: {
      type: String,
      trim: true,
      maxlength: 200,
    },
    ipHash: {
      type: String,
      trim: true,
      maxlength: 128,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 2_000,
    },
    source: {
      type: String,
      enum: ATTENDANCE_SOURCES,
      required: true,
    },
    corrections: {
      type: [correctionSchema],
      default: [],
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

attendanceSchema.index({ member: 1, date: 1 });
attendanceSchema.index({ branch: 1, date: 1 });
attendanceSchema.index({ checkInAt: -1 });
attendanceSchema.index({ member: 1, checkInAt: -1 });
attendanceSchema.index({ branch: 1, checkInAt: -1 });
attendanceSchema.index(
  { member: 1, date: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'present' },
    name: 'one_open_attendance_per_member_day',
  },
);

export type Attendance = InferSchemaType<typeof attendanceSchema>;
export type AttendanceDocument = HydratedDocument<Attendance>;

export const AttendanceModel: Model<Attendance> =
  (mongoose.models.Attendance as Model<Attendance> | undefined) ??
  model<Attendance>('Attendance', attendanceSchema);
