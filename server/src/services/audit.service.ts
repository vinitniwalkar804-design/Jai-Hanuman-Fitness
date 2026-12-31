import type { AuditAction, AuditOutcome, AuditSeverity } from '../models/auditLog.model.js';
import { AuditLogModel } from '../models/auditLog.model.js';
import type { UserRole } from '../models/user.model.js';
import type { RequestMeta } from '../utils/request.js';

export type AuditMetadataValue = string | number | boolean | null;

export interface AuditEventInput {
  action: AuditAction;
  outcome: AuditOutcome;
  severity?: AuditSeverity;
  actorId?: string;
  actorRole?: UserRole;
  entityType?: string;
  entityId?: string;
  meta?: RequestMeta;
  metadata?: Record<string, AuditMetadataValue | undefined>;
}

/**
 * Writes a security audit event without making authentication depend on the audit store.
 *
 * Audit failures are logged and swallowed so a transient database issue cannot turn a valid
 * login into an outage. Callers must only provide non-secret metadata.
 */
export async function recordAuditEvent(input: AuditEventInput): Promise<void> {
  const metadata = Object.fromEntries(
    Object.entries(input.metadata ?? {}).filter(([, value]) => value !== undefined),
  );
  const entityType = input.entityType ?? (input.actorId ? 'User' : undefined);
  const entityId = input.entityId ?? input.actorId;

  try {
    await AuditLogModel.create({
      action: input.action,
      outcome: input.outcome,
      severity: input.severity ?? 'info',
      ...(input.actorId ? { actor: input.actorId } : {}),
      ...(input.actorRole ? { actorRole: input.actorRole } : {}),
      ...(entityType ? { entityType } : {}),
      ...(entityId ? { entityId } : {}),
      ...(input.meta?.ipHash ? { ipHash: input.meta.ipHash } : {}),
      ...(input.meta?.userAgent ? { userAgent: input.meta.userAgent } : {}),
      ...(input.meta?.requestId ? { requestId: input.meta.requestId } : {}),
      ...(Object.keys(metadata).length > 0 ? { metadata } : {}),
    });
  } catch (error) {
    console.error(
      '[audit] failed to record event',
      input.action,
      error instanceof Error ? error.name : 'UnknownError',
    );
  }
}
