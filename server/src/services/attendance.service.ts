import { env } from '../config/env.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  AttendanceModel,
  BranchModel,
  MemberModel,
  QrTokenModel,
  TrainerProfileModel,
  UserModel,
  type AttendanceDocument,
  type BranchDocument,
  type MemberDocument,
  type QrTokenDocument,
  type UserDocument,
} from '../models/index.js';
import type { UserRole } from '../models/user.model.js';
import {
  serializeAttendance,
  type AttendanceRelations,
  type AttendanceView,
} from '../serializers/attendance.serializer.js';
import { paginationView } from '../serializers/catalog.serializer.js';
import { addIstDays, istDateKey } from '../utils/date.util.js';
import { isDuplicateKeyError } from '../utils/mongo.js';
import type { RequestMeta } from '../utils/request.js';
import { assertMemberEligibleForAttendance } from './attendance.eligibility.js';
import { recordAuditEvent } from './audit.service.js';
import { claimToken, findRedeemableToken, releaseClaimedToken } from './qr.service.js';

export interface AttendanceActor {
  userId: string;
  role: UserRole;
}

const HISTORY_STATUSES = ['present', 'left'] as const;

// ---------------------------------------------------------------------------------------------
// Relation loading + serialization helpers
// ---------------------------------------------------------------------------------------------

interface RelationMaps {
  memberById: Map<string, MemberDocument>;
  userById: Map<string, UserDocument>;
  branchById: Map<string, BranchDocument>;
}

async function loadRelationMaps(attendances: AttendanceDocument[]): Promise<RelationMaps> {
  const memberIds = [...new Set(attendances.map((item) => item.member.toString()))];
  const branchIds = [...new Set(attendances.map((item) => item.branch.toString()))];

  const members = await MemberModel.find({ _id: { $in: memberIds } });
  const memberById = new Map(members.map((member) => [member._id.toString(), member]));

  const userIds = [...new Set(members.map((member) => member.user.toString()))];
  const users = await UserModel.find({ _id: { $in: userIds } });
  const userById = new Map(users.map((user) => [user._id.toString(), user]));

  const branches = await BranchModel.find({ _id: { $in: branchIds } });
  const branchById = new Map(branches.map((branch) => [branch._id.toString(), branch]));

  return { memberById, userById, branchById };
}

function relationsFor(attendance: AttendanceDocument, maps: RelationMaps): AttendanceRelations {
  const member = maps.memberById.get(attendance.member.toString());
  return {
    member,
    user: member ? maps.userById.get(member.user.toString()) : undefined,
    branch: maps.branchById.get(attendance.branch.toString()),
  };
}

async function presentOne(attendance: AttendanceDocument): Promise<AttendanceView> {
  const maps = await loadRelationMaps([attendance]);
  return serializeAttendance(attendance, relationsFor(attendance, maps));
}

async function presentMany(attendances: AttendanceDocument[]): Promise<AttendanceView[]> {
  if (attendances.length === 0) {
    return [];
  }
  const maps = await loadRelationMaps(attendances);
  return attendances.map((attendance) =>
    serializeAttendance(attendance, relationsFor(attendance, maps)),
  );
}

// ---------------------------------------------------------------------------------------------
// Branch scoping
// ---------------------------------------------------------------------------------------------

async function getTrainerBranchIds(userId: string): Promise<string[]> {
  const profile = await TrainerProfileModel.findOne({ user: userId });
  if (!profile || !profile.isActive) {
    return [];
  }
  return profile.branches.map((branch) => branch.toString());
}

/** Admins are global; trainers are limited to their assigned branches; members have no access. */
export async function assertBranchAccess(actor: AttendanceActor, branchId: string): Promise<void> {
  if (actor.role === 'admin') {
    return;
  }
  if (actor.role === 'trainer') {
    const allowed = await getTrainerBranchIds(actor.userId);
    if (!allowed.includes(branchId)) {
      throw new HttpError(403, 'You are not assigned to this branch.', 'BRANCH_FORBIDDEN');
    }
    return;
  }
  throw new HttpError(403, 'You do not have permission to access this resource.', 'FORBIDDEN');
}

async function resolveBranchScope(
  actor: AttendanceActor,
  requestedBranchId?: string,
): Promise<Record<string, unknown>> {
  if (actor.role === 'admin') {
    return requestedBranchId ? { branch: requestedBranchId } : {};
  }

  const allowed = await getTrainerBranchIds(actor.userId);
  if (requestedBranchId) {
    if (!allowed.includes(requestedBranchId)) {
      throw new HttpError(403, 'You are not assigned to this branch.', 'BRANCH_FORBIDDEN');
    }
    return { branch: requestedBranchId };
  }
  return { branch: { $in: allowed } };
}

// ---------------------------------------------------------------------------------------------
// Check-in / check-out
// ---------------------------------------------------------------------------------------------

async function assertWithinDailyLimit(memberId: string, dateKey: string): Promise<void> {
  const count = await AttendanceModel.countDocuments({
    member: memberId,
    date: dateKey,
    status: { $in: HISTORY_STATUSES },
  });
  if (count >= env.MAX_CHECKINS_PER_DAY) {
    throw new HttpError(
      409,
      'The check-in limit for today has been reached.',
      'DUPLICATE_ATTENDANCE',
    );
  }
}

interface RedeemParams {
  rawToken: string;
  source: 'self_scan' | 'trainer_scan' | 'admin';
  actor: AttendanceActor;
  expectedMemberId?: string;
  recordedBy?: string;
  meta: RequestMeta;
  deviceInfo?: string;
  token?: QrTokenDocument;
}

async function redeemAndCheckIn(params: RedeemParams) {
  const {
    rawToken,
    source,
    actor,
    expectedMemberId,
    recordedBy,
    meta,
    deviceInfo,
    token: preloaded,
  } = params;

  const token = preloaded ?? (await findRedeemableToken(rawToken));
  if (expectedMemberId && token.member.toString() !== expectedMemberId) {
    throw new HttpError(403, 'This QR code does not belong to your account.', 'QR_NOT_OWNED');
  }

  const member = await MemberModel.findById(token.member);
  if (!member) {
    throw new HttpError(404, 'Member profile not found.', 'MEMBER_NOT_FOUND');
  }

  const subscription = await assertMemberEligibleForAttendance(member, token.branch.toString());

  const now = new Date();
  const dateKey = istDateKey(now);
  await assertWithinDailyLimit(member._id.toString(), dateKey);

  const claimed = await claimToken(token._id.toString());

  let attendance: AttendanceDocument;
  try {
    attendance = await AttendanceModel.create({
      member: member._id,
      branch: token.branch,
      subscription: subscription._id,
      date: dateKey,
      checkInAt: now,
      method: 'qr',
      qrToken: claimed._id,
      status: 'present',
      source,
      ...(recordedBy ? { recordedBy } : {}),
      ...(meta.ipHash ? { ipHash: meta.ipHash } : {}),
      ...(deviceInfo ? { deviceInfo } : {}),
    });
  } catch (error) {
    await releaseClaimedToken(claimed._id.toString());
    if (isDuplicateKeyError(error)) {
      throw new HttpError(
        409,
        'You already have an open check-in for today.',
        'DUPLICATE_ATTENDANCE',
      );
    }
    throw error;
  }

  await QrTokenModel.updateOne({ _id: claimed._id }, { $set: { attendance: attendance._id } });

  await recordAuditEvent({
    action: 'attendance.check_in',
    outcome: 'success',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'Attendance',
    entityId: attendance._id.toString(),
    meta,
    metadata: {
      memberId: member._id.toString(),
      branchId: token.branch.toString(),
      method: 'qr',
      source,
    },
  });

  return presentOne(attendance);
}

export async function checkInSelf(
  actor: AttendanceActor,
  rawToken: string,
  meta: RequestMeta,
  deviceInfo?: string,
) {
  if (!env.ALLOW_SELF_CHECKIN) {
    throw new HttpError(403, 'Self check-in is currently disabled.', 'SELF_CHECKIN_DISABLED');
  }

  const member = await MemberModel.findOne({ user: actor.userId });
  if (!member) {
    throw new HttpError(404, 'Member profile not found.', 'MEMBER_PROFILE_NOT_FOUND');
  }

  return redeemAndCheckIn({
    rawToken,
    source: 'self_scan',
    actor,
    expectedMemberId: member._id.toString(),
    meta,
    deviceInfo,
  });
}

export async function checkInByScan(
  actor: AttendanceActor,
  rawToken: string,
  meta: RequestMeta,
  deviceInfo?: string,
) {
  const token = await findRedeemableToken(rawToken);
  await assertBranchAccess(actor, token.branch.toString());

  return redeemAndCheckIn({
    rawToken,
    token,
    source: actor.role === 'trainer' ? 'trainer_scan' : 'admin',
    actor,
    recordedBy: actor.userId,
    meta,
    deviceInfo,
  });
}

export async function checkOutSelf(
  actor: AttendanceActor,
  meta: RequestMeta,
  attendanceId?: string,
) {
  const member = await MemberModel.findOne({ user: actor.userId });
  if (!member) {
    throw new HttpError(404, 'Member profile not found.', 'MEMBER_PROFILE_NOT_FOUND');
  }

  const filter: Record<string, unknown> = {
    member: member._id,
    status: 'present',
    checkOutAt: null,
  };
  if (attendanceId) {
    filter._id = attendanceId;
  }

  const attendance = await AttendanceModel.findOneAndUpdate(
    filter,
    { $set: { checkOutAt: new Date(), status: 'left' } },
    { returnDocument: 'after', sort: { checkInAt: -1 } },
  );
  if (!attendance) {
    throw new HttpError(404, 'No open check-in was found to check out.', 'NO_OPEN_ATTENDANCE');
  }

  await recordAuditEvent({
    action: 'attendance.check_out',
    outcome: 'success',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'Attendance',
    entityId: attendance._id.toString(),
    meta,
    metadata: { memberId: member._id.toString(), self: true },
  });

  return presentOne(attendance);
}

// ---------------------------------------------------------------------------------------------
// Staff operations
// ---------------------------------------------------------------------------------------------

export interface ManualCheckInInput {
  memberId: string;
  branchId?: string;
  checkInAt?: Date;
  notes?: string;
}

export async function manualCheckIn(
  actor: AttendanceActor,
  input: ManualCheckInInput,
  meta: RequestMeta,
) {
  const member = await MemberModel.findById(input.memberId);
  if (!member) {
    throw new HttpError(404, 'Member not found.', 'MEMBER_NOT_FOUND');
  }

  const branchId = input.branchId ?? member.branch.toString();
  await assertBranchAccess(actor, branchId);

  const checkInAt = input.checkInAt ?? new Date();
  if (checkInAt.getTime() > Date.now() + 60_000) {
    throw new HttpError(400, 'Check-in time cannot be in the future.', 'INVALID_CHECKIN_TIME');
  }

  const subscription = await assertMemberEligibleForAttendance(member, branchId);
  const dateKey = istDateKey(checkInAt);
  await assertWithinDailyLimit(member._id.toString(), dateKey);

  let attendance: AttendanceDocument;
  try {
    attendance = await AttendanceModel.create({
      member: member._id,
      branch: branchId,
      subscription: subscription._id,
      date: dateKey,
      checkInAt,
      method: 'manual',
      status: 'present',
      source: 'admin',
      recordedBy: actor.userId,
      ...(input.notes ? { notes: input.notes } : {}),
      ...(meta.ipHash ? { ipHash: meta.ipHash } : {}),
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new HttpError(
        409,
        'This member already has an open check-in for that day.',
        'DUPLICATE_ATTENDANCE',
      );
    }
    throw error;
  }

  await recordAuditEvent({
    action: 'attendance.manual_marked',
    outcome: 'success',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'Attendance',
    entityId: attendance._id.toString(),
    meta,
    metadata: {
      memberId: member._id.toString(),
      branchId,
      method: 'manual',
      date: dateKey,
    },
  });

  return presentOne(attendance);
}

export async function adminCheckOut(
  actor: AttendanceActor,
  attendanceId: string,
  checkOutAt: Date | undefined,
  meta: RequestMeta,
) {
  const attendance = await AttendanceModel.findById(attendanceId);
  if (!attendance) {
    throw new HttpError(404, 'Attendance record not found.', 'ATTENDANCE_NOT_FOUND');
  }
  await assertBranchAccess(actor, attendance.branch.toString());

  if (attendance.checkOutAt) {
    throw new HttpError(409, 'This visit has already been closed.', 'ALREADY_CHECKED_OUT');
  }

  const resolvedCheckOut = checkOutAt ?? new Date();
  if (resolvedCheckOut.getTime() <= attendance.checkInAt.getTime()) {
    throw new HttpError(400, 'Check-out time must be after check-in time.', 'INVALID_TIME_RANGE');
  }

  const updated = await AttendanceModel.findOneAndUpdate(
    { _id: attendance._id, status: 'present', checkOutAt: null },
    { $set: { checkOutAt: resolvedCheckOut, status: 'left' } },
    { returnDocument: 'after' },
  );
  if (!updated) {
    throw new HttpError(409, 'This visit has already been closed.', 'ALREADY_CHECKED_OUT');
  }

  await recordAuditEvent({
    action: 'attendance.check_out',
    outcome: 'success',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'Attendance',
    entityId: updated._id.toString(),
    meta,
    metadata: { memberId: updated.member.toString(), self: false },
  });

  return presentOne(updated);
}

export interface AttendanceCorrectionInput {
  checkInAt?: Date;
  checkOutAt?: Date;
  notes?: string;
  reason?: string;
}

export async function correctAttendance(
  actor: AttendanceActor,
  attendanceId: string,
  input: AttendanceCorrectionInput,
  meta: RequestMeta,
) {
  const attendance = await AttendanceModel.findById(attendanceId);
  if (!attendance) {
    throw new HttpError(404, 'Attendance record not found.', 'ATTENDANCE_NOT_FOUND');
  }
  await assertBranchAccess(actor, attendance.branch.toString());

  const now = new Date();
  if (
    (input.checkInAt && input.checkInAt.getTime() > now.getTime() + 60_000) ||
    (input.checkOutAt && input.checkOutAt.getTime() > now.getTime() + 60_000)
  ) {
    throw new HttpError(400, 'Attendance times cannot be in the future.', 'INVALID_TIME_RANGE');
  }

  const corrections: Array<{
    at: Date;
    by: string;
    field: string;
    from: Date | null;
    to: Date | null;
    reason?: string;
  }> = [];
  let changedDate: string | null = null;

  if (input.checkInAt && input.checkInAt.getTime() !== attendance.checkInAt.getTime()) {
    if (!input.reason) {
      throw new HttpError(
        400,
        'A reason is required for corrections.',
        'CORRECTION_REASON_REQUIRED',
      );
    }
    corrections.push({
      at: now,
      by: actor.userId,
      field: 'checkInAt',
      from: attendance.checkInAt,
      to: input.checkInAt,
      reason: input.reason,
    });
    attendance.checkInAt = input.checkInAt;

    const nextDate = istDateKey(input.checkInAt);
    if (nextDate !== attendance.date) {
      const existing = await AttendanceModel.countDocuments({
        member: attendance.member,
        date: nextDate,
        status: { $in: HISTORY_STATUSES },
        _id: { $ne: attendance._id },
      });
      if (existing >= env.MAX_CHECKINS_PER_DAY) {
        throw new HttpError(
          409,
          'The check-in limit for the corrected day has been reached.',
          'DUPLICATE_ATTENDANCE',
        );
      }
      changedDate = nextDate;
      attendance.date = nextDate;
    }
  }

  if (input.checkOutAt) {
    const from = attendance.checkOutAt ?? null;
    if (!from || from.getTime() !== input.checkOutAt.getTime()) {
      if (!input.reason) {
        throw new HttpError(
          400,
          'A reason is required for corrections.',
          'CORRECTION_REASON_REQUIRED',
        );
      }
      corrections.push({
        at: now,
        by: actor.userId,
        field: 'checkOutAt',
        from,
        to: input.checkOutAt,
        reason: input.reason,
      });
      attendance.checkOutAt = input.checkOutAt;
      attendance.status = 'left';
    }
  }

  if (attendance.checkOutAt && attendance.checkOutAt.getTime() <= attendance.checkInAt.getTime()) {
    throw new HttpError(400, 'Check-out time must be after check-in time.', 'INVALID_TIME_RANGE');
  }

  if (input.notes !== undefined && input.notes !== (attendance.notes ?? undefined)) {
    attendance.notes = input.notes;
  }

  if (corrections.length === 0 && input.notes === undefined) {
    throw new HttpError(400, 'No changes were supplied.', 'NO_CHANGES');
  }

  for (const entry of corrections) {
    attendance.corrections.push(entry);
  }

  try {
    await attendance.save();
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new HttpError(
        409,
        'This member already has an open check-in for the corrected day.',
        'DUPLICATE_ATTENDANCE',
      );
    }
    throw error;
  }

  await recordAuditEvent({
    action: 'attendance.corrected',
    outcome: 'success',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'Attendance',
    entityId: attendance._id.toString(),
    meta,
    metadata: {
      memberId: attendance.member.toString(),
      fields:
        [...corrections.map((entry) => entry.field), ...(changedDate ? ['date'] : [])].join(',') ||
        'notes',
      reason: input.reason ?? null,
    },
  });

  return presentOne(attendance);
}

// ---------------------------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------------------------

interface DateRangeQuery {
  date?: string;
  from?: string;
  to?: string;
}

function buildDateFilter(query: DateRangeQuery): Record<string, unknown> {
  if (query.date) {
    return { date: query.date };
  }
  if (query.from || query.to) {
    const from = query.from ?? query.to;
    const to = query.to ?? query.from;
    return { date: { $gte: from, $lte: to } };
  }
  return {};
}

export interface MyHistoryQuery extends DateRangeQuery {
  status?: 'present' | 'left' | 'invalid';
  page: number;
  limit: number;
}

export async function listMyAttendance(userId: string, query: MyHistoryQuery) {
  const member = await MemberModel.findOne({ user: userId });
  if (!member) {
    throw new HttpError(404, 'Member profile not found.', 'MEMBER_PROFILE_NOT_FOUND');
  }

  const filter: Record<string, unknown> = { member: member._id, ...buildDateFilter(query) };
  if (query.status) {
    filter.status = query.status;
  }

  const [items, total] = await Promise.all([
    AttendanceModel.find(filter)
      .sort({ checkInAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    AttendanceModel.countDocuments(filter),
  ]);

  return {
    items: await presentMany(items),
    pagination: paginationView(query.page, query.limit, total),
  };
}

export async function getMyCurrentAttendance(userId: string) {
  const member = await MemberModel.findOne({ user: userId });
  const dateKey = istDateKey();
  if (!member) {
    throw new HttpError(404, 'Member profile not found.', 'MEMBER_PROFILE_NOT_FOUND');
  }

  const todayItems = await AttendanceModel.find({ member: member._id, date: dateKey }).sort({
    checkInAt: -1,
  });
  const open = todayItems.find((item) => item.status === 'present' && !item.checkOutAt);
  const latest = open ?? todayItems[0];

  return {
    dateKey,
    checkedIn: Boolean(open),
    attendance: latest ? await presentOne(latest) : null,
  };
}

export async function getMyStats(userId: string) {
  const member = await MemberModel.findOne({ user: userId });
  if (!member) {
    throw new HttpError(404, 'Member profile not found.', 'MEMBER_PROFILE_NOT_FOUND');
  }

  const dateKey = istDateKey();
  const monthStart = `${dateKey.slice(0, 7)}-01`;
  const yearStart = `${dateKey.slice(0, 4)}-01-01`;
  const baseFilter = { member: member._id, status: { $in: HISTORY_STATUSES } };

  const [totalVisits, thisMonthVisits, thisYearVisits, latest, visitDates] = await Promise.all([
    AttendanceModel.countDocuments(baseFilter),
    AttendanceModel.countDocuments({ ...baseFilter, date: { $gte: monthStart, $lte: dateKey } }),
    AttendanceModel.countDocuments({ ...baseFilter, date: { $gte: yearStart, $lte: dateKey } }),
    AttendanceModel.findOne(baseFilter).sort({ checkInAt: -1 }),
    AttendanceModel.distinct('date', baseFilter),
  ]);

  const days = new Set<string>(visitDates);
  let cursor = days.has(dateKey) ? dateKey : addIstDays(dateKey, -1);
  let currentStreak = 0;
  while (days.has(cursor)) {
    currentStreak += 1;
    cursor = addIstDays(cursor, -1);
  }

  return {
    totalVisits,
    thisMonthVisits,
    thisYearVisits,
    currentStreak,
    lastVisitAt: latest?.checkInAt.toISOString() ?? null,
  };
}

export interface BranchTodayQuery {
  date?: string;
  branchId?: string;
}

export async function listBranchToday(actor: AttendanceActor, query: BranchTodayQuery) {
  const dateKey = query.date ?? istDateKey();
  const scope = await resolveBranchScope(actor, query.branchId);

  const items = await AttendanceModel.find({ ...scope, date: dateKey }).sort({ checkInAt: -1 });
  const currentlyIn = items.filter((item) => item.status === 'present' && !item.checkOutAt).length;

  return {
    date: dateKey,
    summary: {
      total: items.length,
      currentlyIn,
      checkedOut: items.length - currentlyIn,
    },
    items: await presentMany(items),
  };
}

export interface AdminAttendanceQuery extends DateRangeQuery {
  memberId?: string;
  branchId?: string;
  status?: 'present' | 'left' | 'invalid';
  page: number;
  limit: number;
}

export async function listAttendanceAdmin(actor: AttendanceActor, query: AdminAttendanceQuery) {
  const scope = await resolveBranchScope(actor, query.branchId);
  const filter: Record<string, unknown> = { ...scope, ...buildDateFilter(query) };
  if (query.memberId) {
    filter.member = query.memberId;
  }
  if (query.status) {
    filter.status = query.status;
  }

  const [items, total] = await Promise.all([
    AttendanceModel.find(filter)
      .sort({ checkInAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    AttendanceModel.countDocuments(filter),
  ]);

  return {
    items: await presentMany(items),
    pagination: paginationView(query.page, query.limit, total),
  };
}

export async function getAttendanceDetail(actor: AttendanceActor, attendanceId: string) {
  const attendance = await AttendanceModel.findById(attendanceId);
  if (!attendance) {
    throw new HttpError(404, 'Attendance record not found.', 'ATTENDANCE_NOT_FOUND');
  }
  await assertBranchAccess(actor, attendance.branch.toString());
  return presentOne(attendance);
}

export async function getAttendanceStats(
  actor: AttendanceActor,
  query: DateRangeQuery & { branchId?: string },
) {
  const dateKey = istDateKey();
  const from = query.from ?? query.date ?? dateKey;
  const to = query.to ?? query.date ?? dateKey;
  const scope = await resolveBranchScope(actor, query.branchId);
  const filter = {
    ...scope,
    status: { $in: HISTORY_STATUSES },
    date: { $gte: from, $lte: to },
  };

  const [summaryRows, uniqueMembers, byBranch, byDate] = await Promise.all([
    AttendanceModel.aggregate<{
      _id: null;
      totalVisits: number;
      currentlyCheckedIn: number;
      closedCount: number;
      totalMinutes: number;
    }>([
      { $match: filter },
      {
        $group: {
          _id: null,
          totalVisits: { $sum: 1 },
          currentlyCheckedIn: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ['$status', 'present'] }, { $eq: ['$checkOutAt', null] }] },
                1,
                0,
              ],
            },
          },
          closedCount: { $sum: { $cond: [{ $ne: ['$checkOutAt', null] }, 1, 0] } },
          totalMinutes: {
            $sum: {
              $cond: [
                { $ne: ['$checkOutAt', null] },
                { $divide: [{ $subtract: ['$checkOutAt', '$checkInAt'] }, 60_000] },
                0,
              ],
            },
          },
        },
      },
    ]),
    AttendanceModel.distinct('member', filter),
    AttendanceModel.aggregate<{ _id: string; count: number }>([
      { $match: filter },
      { $group: { _id: '$branch', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 20 },
    ]),
    AttendanceModel.aggregate<{ _id: string; count: number }>([
      { $match: filter },
      { $group: { _id: '$date', count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
  ]);

  const summary = summaryRows[0];
  const currentlyCheckedIn = summary?.currentlyCheckedIn ?? 0;
  const closedCount = summary?.closedCount ?? 0;

  return {
    from,
    to,
    totalVisits: summary?.totalVisits ?? 0,
    uniqueMembers: uniqueMembers.length,
    currentlyCheckedIn,
    averageDurationMinutes:
      closedCount > 0 ? Math.round((summary?.totalMinutes ?? 0) / closedCount) : 0,
    byBranch: byBranch.map((entry) => ({ branchId: String(entry._id), count: entry.count })),
    byDate: byDate.map((entry) => ({ date: entry._id, count: entry.count })),
  };
}
