import type { AttendanceDocument } from '../models/attendance.model.js';
import type { BranchDocument } from '../models/branch.model.js';
import type { MemberDocument } from '../models/member.model.js';
import type { UserDocument } from '../models/user.model.js';
import { serializeBranchSummary } from './catalog.serializer.js';

export interface AttendanceRelations {
  member?: MemberDocument;
  user?: UserDocument;
  branch?: BranchDocument;
}

function durationMinutes(checkInAt: Date, checkOutAt: Date | null | undefined): number | null {
  if (!checkOutAt) {
    return null;
  }
  const ms = checkOutAt.getTime() - checkInAt.getTime();
  return ms > 0 ? Math.round(ms / 60_000) : 0;
}

export function serializeAttendance(
  attendance: AttendanceDocument,
  relations: AttendanceRelations,
) {
  const { member, user, branch } = relations;
  return {
    id: attendance._id.toString(),
    member: member
      ? {
          id: member._id.toString(),
          memberCode: member.memberCode,
          fullName: user?.fullName ?? null,
          email: user?.email ?? null,
          phone: user?.phone ?? null,
        }
      : null,
    branch: branch ? serializeBranchSummary(branch) : null,
    subscriptionId: attendance.subscription ? attendance.subscription.toString() : null,
    date: attendance.date,
    checkInAt: attendance.checkInAt.toISOString(),
    checkOutAt: attendance.checkOutAt?.toISOString() ?? null,
    durationMinutes: durationMinutes(attendance.checkInAt, attendance.checkOutAt),
    method: attendance.method,
    status: attendance.status,
    source: attendance.source,
    recordedBy: attendance.recordedBy ? attendance.recordedBy.toString() : null,
    deviceInfo: attendance.deviceInfo ?? null,
    notes: attendance.notes ?? null,
    corrections: attendance.corrections.map((entry) => ({
      at: entry.at.toISOString(),
      by: entry.by ? entry.by.toString() : null,
      field: entry.field,
      from: entry.from?.toISOString() ?? null,
      to: entry.to?.toISOString() ?? null,
      reason: entry.reason ?? null,
    })),
    createdAt: attendance.createdAt.toISOString(),
    updatedAt: attendance.updatedAt.toISOString(),
  };
}

export type AttendanceView = ReturnType<typeof serializeAttendance>;
