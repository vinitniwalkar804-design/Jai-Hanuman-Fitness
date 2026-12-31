import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';

export const NOTIFICATION_TYPES = [
  'chat.message',
  'training.session_requested',
  'training.session_confirmed',
  'training.session_cancelled',
  'training.session_rescheduled',
  'training.assignment_created',
  'training.assignment_ended',
  'membership.reminder',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_CATEGORIES = ['chat', 'training', 'membership', 'system'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

const notificationSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      required: true,
    },
    category: {
      type: String,
      enum: NOTIFICATION_CATEGORIES,
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: [1, 'title cannot be empty'],
      maxlength: 160,
    },
    body: {
      type: String,
      required: true,
      trim: true,
      minlength: [1, 'body cannot be empty'],
      maxlength: 500,
    },
    actionUrl: {
      type: String,
      trim: true,
      maxlength: 300,
    },
    entityType: {
      type: String,
      trim: true,
      maxlength: 64,
      required: true,
    },
    entityId: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
    readAt: {
      type: Date,
    },
    dedupeKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 240,
    },
    emailSent: {
      type: Boolean,
      default: false,
      required: true,
    },
    emailSentAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: { virtuals: true },
  },
);

notificationSchema.index({ user: 1, dedupeKey: 1 }, { unique: true });
notificationSchema.index({ user: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ user: 1, type: 1, createdAt: -1 });

export type Notification = InferSchemaType<typeof notificationSchema>;
export type NotificationDocument = HydratedDocument<Notification>;

export const NotificationModel: Model<Notification> =
  (mongoose.models.Notification as Model<Notification> | undefined) ??
  model<Notification>('Notification', notificationSchema);
