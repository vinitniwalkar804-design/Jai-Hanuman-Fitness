import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';

const paymentWebhookEventSchema = new Schema(
  {
    eventId: {
      type: String,
      required: true,
      trim: true,
      unique: true,
      maxlength: 200,
    },
    event: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    payloadHash: {
      type: String,
      trim: true,
      maxlength: 128,
    },
    signatureValid: {
      type: Boolean,
      default: false,
    },
    processed: {
      type: Boolean,
      default: false,
      required: true,
    },
    processing: {
      type: Boolean,
      default: false,
      required: true,
    },
    processingStartedAt: Date,
    processedAt: Date,
    processingError: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    orderId: {
      type: String,
      trim: true,
    },
    paymentId: {
      type: String,
      trim: true,
    },
    subscriptionId: {
      type: Schema.Types.ObjectId,
      ref: 'Subscription',
    },
    memberId: {
      type: Schema.Types.ObjectId,
      ref: 'Member',
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

paymentWebhookEventSchema.index({ event: 1, createdAt: -1 });
paymentWebhookEventSchema.index({ orderId: 1 });
paymentWebhookEventSchema.index({ processed: 1, createdAt: -1 });

export type PaymentWebhookEvent = InferSchemaType<typeof paymentWebhookEventSchema>;
export type PaymentWebhookEventDocument = HydratedDocument<PaymentWebhookEvent>;

export const PaymentWebhookEventModel: Model<PaymentWebhookEvent> =
  (mongoose.models.PaymentWebhookEvent as Model<PaymentWebhookEvent> | undefined) ??
  model<PaymentWebhookEvent>('PaymentWebhookEvent', paymentWebhookEventSchema);
