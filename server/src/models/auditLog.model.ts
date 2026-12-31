import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
} from 'mongoose';
import { USER_ROLES } from './user.model.js';

export const AUDIT_ACTIONS = [
  'auth.register',
  'auth.login_succeeded',
  'auth.login_failed',
  'auth.account_locked',
  'auth.email_verified',
  'auth.verification_resent',
  'auth.password_reset_requested',
  'auth.password_reset_completed',
  'auth.logout',
  'auth.logout_all',
  'auth.refresh_failed',
  'auth.refresh_reuse_detected',
  'branch.created',
  'branch.updated',
  'branch.status_changed',
  'trainer.created',
  'trainer.updated',
  'trainer.status_changed',
  'trainer.availability_updated',
  'training.assignment_created',
  'training.assignment_ended',
  'training.session_requested',
  'training.session_created',
  'training.session_confirmed',
  'training.session_cancelled',
  'training.session_completed',
  'training.session_missed',
  'training.session_rescheduled',
  'plan.created',
  'plan.updated',
  'plan.status_changed',
  'member.created',
  'member.updated',
  'member.status_changed',
  'subscription.created',
  'subscription.renewal_started',
  'subscription.activated',
  'subscription.cancelled',
  'subscription.updated',
  'subscription.expired',
  'payment.order_created',
  'payment.verified',
  'payment.failed',
  'payment.reconciliation_required',
  'payment.reconciled',
  'payment.reconciliation_run',
  'payment.webhook_received',
  'payment.webhook_processed',
  'attendance.qr_issued',
  'attendance.qr_revoked',
  'attendance.check_in',
  'attendance.check_out',
  'attendance.manual_marked',
  'attendance.corrected',
  'chat.conversation_created',
  'chat.message_sent',
  'chat.message_read',
  'notification.marked_read',
  'report.exported',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_OUTCOMES = ['success', 'failure'] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

export const AUDIT_SEVERITIES = ['info', 'warning', 'critical'] as const;
export type AuditSeverity = (typeof AUDIT_SEVERITIES)[number];

/**
 * Security-relevant audit event.
 *
 * The collection intentionally stores hashed network identifiers and request metadata only. Raw
 * passwords, OTPs, access tokens, refresh tokens and reset tokens must never be written here.
 */
const auditLogSchema = new Schema(
  {
    actor: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    actorRole: {
      type: String,
      enum: USER_ROLES,
    },
    action: {
      type: String,
      enum: AUDIT_ACTIONS,
      required: true,
    },
    outcome: {
      type: String,
      enum: AUDIT_OUTCOMES,
      required: true,
    },
    severity: {
      type: String,
      enum: AUDIT_SEVERITIES,
      default: 'info',
      required: true,
    },
    entityType: {
      type: String,
      trim: true,
      maxlength: 64,
    },
    entityId: {
      type: Schema.Types.ObjectId,
    },
    ipHash: {
      type: String,
      trim: true,
      maxlength: 128,
    },
    userAgent: {
      type: String,
      trim: true,
      maxlength: 512,
    },
    requestId: {
      type: String,
      trim: true,
      maxlength: 128,
    },
    metadata: {
      type: Schema.Types.Mixed,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

auditLogSchema.index({ actor: 1, createdAt: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ createdAt: -1 });

export type AuditLog = InferSchemaType<typeof auditLogSchema>;
export type AuditLogDocument = HydratedDocument<AuditLog>;

export const AuditLogModel: Model<AuditLog> =
  (mongoose.models.AuditLog as Model<AuditLog> | undefined) ??
  model<AuditLog>('AuditLog', auditLogSchema);
