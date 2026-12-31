import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';

export const MESSAGE_SENDER_ROLES = ['member', 'trainer'] as const;
export type MessageSenderRole = (typeof MESSAGE_SENDER_ROLES)[number];

const messageSchema = new Schema(
  {
    conversation: {
      type: Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
    },
    sender: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    senderRole: {
      type: String,
      enum: MESSAGE_SENDER_ROLES,
      required: true,
    },
    body: {
      type: String,
      required: true,
      trim: true,
      minlength: [1, 'message cannot be empty'],
      maxlength: [2_000, 'message must be at most 2000 characters'],
    },
    clientMessageId: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    readByMemberAt: {
      type: Date,
    },
    readByTrainerAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: { virtuals: true },
  },
);

messageSchema.index({ conversation: 1, createdAt: -1 });
messageSchema.index(
  { conversation: 1, sender: 1, clientMessageId: 1 },
  { unique: true, sparse: true },
);

export type Message = InferSchemaType<typeof messageSchema>;
export type MessageDocument = HydratedDocument<Message>;

export const MessageModel: Model<Message> =
  (mongoose.models.Message as Model<Message> | undefined) ??
  model<Message>('Message', messageSchema);
