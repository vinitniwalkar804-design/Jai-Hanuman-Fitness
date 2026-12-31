import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';

export const SUBSCRIPTION_STATUSES = [
  'pending_payment',
  'active',
  'expired',
  'cancelled',
  'paused',
  'refunded',
] as const;

/**
 * A member's enrolment in a plan for a specific branch and time window.
 *
 * Plan details are snapshotted at purchase time so later catalogue edits cannot change what a
 * member purchased. All money values are integer paise.
 */
const subscriptionSchema = new Schema(
  {
    member: {
      type: Schema.Types.ObjectId,
      ref: 'Member',
      required: true,
    },
    plan: {
      type: Schema.Types.ObjectId,
      ref: 'MembershipPlan',
      required: true,
    },
    branch: {
      type: Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
    },
    status: {
      type: String,
      enum: SUBSCRIPTION_STATUSES,
      default: 'pending_payment',
      required: true,
    },
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      required: true,
      validate: {
        validator(this: { startDate?: Date }, value: Date) {
          return !this.startDate || value.getTime() > this.startDate.getTime();
        },
        message: 'endDate must be later than startDate',
      },
    },
    autoRenew: {
      type: Boolean,
      default: false,
      required: true,
    },
    planName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    planSlug: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    durationDays: {
      type: Number,
      required: true,
      min: 1,
      max: 3_650,
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'durationDays must be a whole number',
      },
    },
    pricePaise: {
      type: Number,
      required: true,
      min: 0,
      max: 100_000_000,
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'pricePaise must be a whole number',
      },
    },
    discountPaise: {
      type: Number,
      default: 0,
      min: 0,
      max: 100_000_000,
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'discountPaise must be a whole number',
      },
    },
    finalAmountPaise: {
      type: Number,
      required: true,
      min: 0,
      max: 100_000_000,
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'finalAmountPaise must be a whole number',
      },
    },
    currency: {
      type: String,
      enum: ['INR'],
      default: 'INR',
      required: true,
    },
    paymentIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Payment' }],
      default: [],
      validate: {
        validator: (value: unknown[]) => new Set(value.map(String)).size === value.length,
        message: 'paymentIds must not contain duplicates',
      },
    },
    renewedFrom: {
      type: Schema.Types.ObjectId,
      ref: 'Subscription',
    },
    cancellationReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    cancelledAt: Date,
    activatedAt: Date,
    expiredAt: Date,
    activatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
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
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 200,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

subscriptionSchema.index({ member: 1, status: 1 });
subscriptionSchema.index({ branch: 1, status: 1 });
subscriptionSchema.index({ endDate: 1, status: 1 });
subscriptionSchema.index({ plan: 1 });
subscriptionSchema.index({ createdAt: -1 });
subscriptionSchema.index({ branch: 1, createdAt: -1, status: 1 });
subscriptionSchema.index({ planSlug: 1, createdAt: -1 });
subscriptionSchema.index(
  { member: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'active' },
    name: 'one_active_subscription_per_member',
  },
);
subscriptionSchema.index(
  { member: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'pending_payment' },
    name: 'one_pending_subscription_per_member',
  },
);
subscriptionSchema.index(
  { member: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $exists: true } },
    name: 'subscription_idempotency_key',
  },
);

export type Subscription = InferSchemaType<typeof subscriptionSchema>;
export type SubscriptionDocument = HydratedDocument<Subscription>;

export const SubscriptionModel: Model<Subscription> =
  (mongoose.models.Subscription as Model<Subscription> | undefined) ??
  model<Subscription>('Subscription', subscriptionSchema);
