import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';

export const TRAINER_ASSIGNMENT_STATUSES = ['active', 'ended'] as const;
export type TrainerAssignmentStatus = (typeof TRAINER_ASSIGNMENT_STATUSES)[number];

const trainerAssignmentSchema = new Schema(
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
    status: {
      type: String,
      enum: TRAINER_ASSIGNMENT_STATUSES,
      default: 'active',
      required: true,
    },
    assignedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    startedAt: {
      type: Date,
      default: () => new Date(),
      required: true,
    },
    endedAt: {
      type: Date,
    },
    endReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 2_000,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: { virtuals: true },
  },
);

trainerAssignmentSchema.index(
  { member: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: 'active' } },
);
trainerAssignmentSchema.index({ trainer: 1, status: 1, startedAt: -1 });
trainerAssignmentSchema.index({ branch: 1, status: 1 });
trainerAssignmentSchema.index({ branch: 1, startedAt: -1 });

trainerAssignmentSchema.pre('validate', function validateAssignment() {
  if (this.status === 'ended' && !this.endedAt) {
    this.endedAt = new Date();
  }
  if (this.status === 'active' && this.endedAt) {
    this.invalidate('endedAt', 'active assignments cannot have an end date');
  }
});

export type TrainerAssignment = InferSchemaType<typeof trainerAssignmentSchema>;
export type TrainerAssignmentDocument = HydratedDocument<TrainerAssignment>;

export const TrainerAssignmentModel: Model<TrainerAssignment> =
  (mongoose.models.TrainerAssignment as Model<TrainerAssignment> | undefined) ??
  model<TrainerAssignment>('TrainerAssignment', trainerAssignmentSchema);
