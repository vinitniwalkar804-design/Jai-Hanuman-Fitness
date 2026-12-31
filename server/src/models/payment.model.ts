import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';

export const PAYMENT_STATUSES = [
  'created',
  'authorized',
  'captured',
  'reconciliation_required',
  'failed',
  'refunded',
  'partially_refunded',
] as const;

/**
 * Append-only transition log for a payment.
 *
 * Only non-secret, bounded context is recorded: the resulting status, when it happened, how it was
 * driven (`verify`, `webhook`, `reconcile`, `admin`) and a short reason. Provider signatures and raw
 * payloads are deliberately never written here.
 */
const paymentStatusEventSchema = new Schema(
  {
    status: {
      type: String,
      enum: PAYMENT_STATUSES,
      required: true,
    },
    at: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
    via: {
      type: String,
      trim: true,
      maxlength: 32,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 200,
    },
  },
  { _id: false },
);

const paymentSchema = new Schema(
  {
    subscription: {
      type: Schema.Types.ObjectId,
      ref: 'Subscription',
      required: true,
    },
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
    provider: {
      type: String,
      enum: ['razorpay'],
      default: 'razorpay',
      required: true,
    },
    orderId: {
      type: String,
      trim: true,
    },
    paymentId: {
      type: String,
      trim: true,
    },
    signature: {
      type: String,
      trim: true,
    },
    status: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: 'created',
      required: true,
    },
    amountPaise: {
      type: Number,
      required: true,
      min: 0,
      max: 100_000_000,
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'amountPaise must be a whole number',
      },
    },
    currency: {
      type: String,
      enum: ['INR'],
      default: 'INR',
      required: true,
    },
    receipt: {
      type: String,
      trim: true,
      maxlength: 80,
    },
    notes: Schema.Types.Mixed,
    errorCode: {
      type: String,
      trim: true,
    },
    errorDescription: {
      type: String,
      trim: true,
    },
    verifiedAt: Date,
    capturedAt: Date,
    failedAt: Date,
    refundedAt: Date,
    /**
     * Set when the provider confirms a capture that cannot be safely applied to its subscription
     * (for example the subscription was cancelled while the capture was in flight). The captured
     * provider data is preserved; an admin must resolve the case via the reconciliation workflow.
     */
    reconciliationReason: {
      type: String,
      trim: true,
      maxlength: 200,
    },
    reconciliationAt: Date,
    reconciliationResolvedAt: Date,
    reconciliationResolution: {
      type: String,
      trim: true,
      maxlength: 200,
    },
    statusHistory: {
      type: [paymentStatusEventSchema],
      default: [],
    },
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 200,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

paymentSchema.index({ subscription: 1, createdAt: -1 });
paymentSchema.index({ member: 1, createdAt: -1 });
paymentSchema.index({ branch: 1, createdAt: -1 });
paymentSchema.index({ status: 1, capturedAt: -1, branch: 1 });
paymentSchema.index({ status: 1, createdAt: -1 });
paymentSchema.index({ subscription: 1, status: 1 }, { name: 'payment_subscription_status' });
paymentSchema.index({ orderId: 1 }, { unique: true, sparse: true, name: 'unique_order_id' });
paymentSchema.index({ paymentId: 1 }, { unique: true, sparse: true, name: 'unique_payment_id' });
paymentSchema.index(
  { subscription: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'created' },
    name: 'one_open_payment_per_subscription',
  },
);
paymentSchema.index(
  { member: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $exists: true } },
    name: 'payment_idempotency_key',
  },
);

export type Payment = InferSchemaType<typeof paymentSchema>;
export type PaymentDocument = HydratedDocument<Payment>;

export const PaymentModel: Model<Payment> =
  (mongoose.models.Payment as Model<Payment> | undefined) ??
  model<Payment>('Payment', paymentSchema);
