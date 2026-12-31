import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';

export const CONVERSATION_STATUSES = ['active', 'archived'] as const;
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

const conversationSchema = new Schema(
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
    status: {
      type: String,
      enum: CONVERSATION_STATUSES,
      default: 'active',
      required: true,
    },
    lastMessageAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
    lastMessagePreview: {
      type: String,
      trim: true,
      maxlength: 240,
      default: '',
    },
    lastMessageSenderRole: {
      type: String,
      enum: ['member', 'trainer'],
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: { virtuals: true },
  },
);

conversationSchema.index({ member: 1, trainer: 1, assignment: 1 }, { unique: true });
conversationSchema.index({ member: 1, status: 1, lastMessageAt: -1 });
conversationSchema.index({ trainer: 1, status: 1, lastMessageAt: -1 });
conversationSchema.index({ assignment: 1, status: 1 });

export type Conversation = InferSchemaType<typeof conversationSchema>;
export type ConversationDocument = HydratedDocument<Conversation>;

export const ConversationModel: Model<Conversation> =
  (mongoose.models.Conversation as Model<Conversation> | undefined) ??
  model<Conversation>('Conversation', conversationSchema);
