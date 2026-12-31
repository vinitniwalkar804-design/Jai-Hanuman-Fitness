import { Types, type PipelineStage } from 'mongoose';
import {
  AttendanceModel,
  BranchModel,
  MemberModel,
  PaymentModel,
  SubscriptionModel,
  TrainerAvailabilityModel,
  TrainerAssignmentModel,
  TrainerProfileModel,
  TrainingSessionModel,
  UserModel,
} from '../models/index.js';
import type { AnalyticsExportKind, AnalyticsQuery } from '../validators/analytics.validator.js';
import {
  analyticsDayCount,
  buildTimeSeries,
  dailyMapFromRows,
  resolveAnalyticsRange,
  type AnalyticsRange,
  type TimePoint,
} from '../utils/analytics.util.js';
import { buildCsv } from '../utils/csv.util.js';
import { addIstDays, parseDateKey } from '../utils/date.util.js';

interface CountRow {
  _id: unknown;
  count: number;
}

interface SumRow {
  _id: unknown;
  count: number;
  amountPaise: number;
}

interface AggregateSource {
  aggregate: (pipeline: PipelineStage[]) => { exec(): Promise<unknown[]> };
}

interface TimeSeriesBundle {
  daily: TimePoint[];
  weekly: TimePoint[];
  monthly: TimePoint[];
}

interface SeriesOptions {
  includeSeries?: boolean;
}

const IST_TIMEZONE = 'Asia/Kolkata';
const WEEK_DAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

const VISIT_STATUSES = ['present', 'left'] as const;

const MEMBER_REPORT_NOTES = [
  'Active members require an active, email-verified user account as well as member status.',
  'New members and growth charts use server-recorded creation timestamps in IST.',
];

const SUBSCRIPTION_REPORT_NOTES = [
  'Payment-pending subscriptions are reported separately and are not counted as active paid memberships.',
  'Active subscriptions with a past end date are reported as expired.',
  'Renewals are subscriptions created from an earlier subscription.',
];

const REVENUE_REPORT_NOTES = [
  'Revenue counts one verified captured payment document per payment; webhook retries are not counted again.',
  'Failed, created, authorized and unverified payments are excluded from captured revenue.',
  'Captured payments on cancelled subscriptions remain in collected revenue and are shown by subscription status.',
  'Reconciliation-required captures are reported separately until resolved by the reconciliation workflow.',
  'Refund totals are shown only where a refund status exists; no refund workflow is provided by this module.',
];

const ATTENDANCE_REPORT_NOTES = [
  'Visits use server-recorded check-in timestamps and IST business days.',
  'Invalid scans are reported separately and excluded from visit counts.',
];

const TRAINER_REPORT_NOTES = [
  'Utilization is calculated only for active trainers with weekly availability in the selected range.',
  'Booked minutes include requested, confirmed and completed sessions; cancelled and missed sessions are excluded.',
];

function branchMatch(branchId?: string): Record<string, unknown> {
  return branchId ? { branch: new Types.ObjectId(branchId) } : {};
}

async function runAggregate(
  source: AggregateSource,
  pipeline: PipelineStage[],
): Promise<unknown[]> {
  return source.aggregate(pipeline).exec();
}

async function countDocuments(
  source: AggregateSource,
  match: Record<string, unknown>,
): Promise<number> {
  const rows = (await runAggregate(source, [{ $match: match }, { $count: 'count' }])) as CountRow[];
  return rows[0]?.count ?? 0;
}

async function groupCount(
  source: AggregateSource,
  match: Record<string, unknown>,
  field: string,
): Promise<CountRow[]> {
  return (await runAggregate(source, [
    { $match: match },
    { $group: { _id: field.startsWith('$') ? field : `$${field}`, count: { $sum: 1 } } },
  ])) as CountRow[];
}

async function groupSum(
  source: AggregateSource,
  match: Record<string, unknown>,
  sumField: string,
): Promise<SumRow[]> {
  return (await runAggregate(source, [
    { $match: match },
    { $group: { _id: null, count: { $sum: 1 }, amountPaise: { $sum: `$${sumField}` } } },
  ])) as SumRow[];
}

function totalFromSum(rows: SumRow[]): { count: number; amountPaise: number } {
  const row = rows[0];
  return { count: row?.count ?? 0, amountPaise: row?.amountPaise ?? 0 };
}

function dateRangeOrFallback(
  primaryField: string,
  fallbackField: string,
  range: AnalyticsRange,
): Record<string, unknown> {
  return {
    $or: [
      { [primaryField]: { $gte: range.from, $lte: range.to } },
      {
        [primaryField]: { $exists: false },
        [fallbackField]: { $gte: range.from, $lte: range.to },
      },
    ],
  };
}

function dayGroupExpression(field: string): Record<string, unknown> {
  return { $dateToString: { format: '%Y-%m-%d', timezone: IST_TIMEZONE, date: `$${field}` } };
}

async function dailyCounts(
  source: AggregateSource,
  match: Record<string, unknown>,
  field: string,
): Promise<CountRow[]> {
  return (await runAggregate(source, [
    { $match: match },
    { $group: { _id: dayGroupExpression(field), count: { $sum: 1 } } },
  ])) as CountRow[];
}

async function dailySums(
  source: AggregateSource,
  match: Record<string, unknown>,
  dateField: string,
  sumField: string,
  fallbackField?: string,
): Promise<SumRow[]> {
  const dateExpression = fallbackField
    ? { $ifNull: [`$${dateField}`, `$${fallbackField}`] }
    : `$${dateField}`;
  return (await runAggregate(source, [
    { $match: match },
    {
      $group: {
        _id: {
          $dateToString: { format: '%Y-%m-%d', timezone: IST_TIMEZONE, date: dateExpression },
        },
        count: { $sum: 1 },
        amountPaise: { $sum: `$${sumField}` },
      },
    },
  ])) as SumRow[];
}

function asDailyCounts(rows: CountRow[]): Map<string, number> {
  return dailyMapFromRows(rows.map((row) => ({ _id: String(row._id), value: row.count })));
}

function asDailySums(rows: SumRow[]): Map<string, number> {
  return dailyMapFromRows(rows.map((row) => ({ _id: String(row._id), value: row.amountPaise })));
}

function seriesFrom(map: Map<string, number>, range: AnalyticsRange): TimeSeriesBundle {
  return {
    daily: buildTimeSeries(map, range, 'day'),
    weekly: buildTimeSeries(map, range, 'week'),
    monthly: buildTimeSeries(map, range, 'month'),
  };
}

function emptySeries(): TimeSeriesBundle {
  return { daily: [], weekly: [], monthly: [] };
}

async function branchNames(): Promise<Map<string, string>> {
  const rows = (await BranchModel.find({}).select('name').lean()) as Array<{
    _id: Types.ObjectId;
    name: string;
  }>;
  return new Map(rows.map((row) => [String(row._id), row.name]));
}

function namedDistribution(rows: CountRow[], names: Map<string, string>) {
  return rows
    .map((row) => {
      const id = row._id === null ? 'unassigned' : String(row._id);
      return { id, name: names.get(id) ?? 'Unassigned', count: row.count };
    })
    .sort((a, b) => b.count - a.count);
}

function namedAmounts(rows: SumRow[], names: Map<string, string>) {
  return rows
    .map((row) => {
      const id = row._id === null ? 'unassigned' : String(row._id);
      return {
        id,
        name: names.get(id) ?? 'Unassigned',
        count: row.count,
        amountPaise: row.amountPaise,
      };
    })
    .sort((a, b) => b.amountPaise - a.amountPaise);
}

function statusBreakdown(rows: CountRow[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const row of rows) {
    result[String(row._id)] = row.count;
  }
  return result;
}

async function memberMetrics(range: AnalyticsRange, options: SeriesOptions = {}) {
  const match = branchMatch(range.branchId);
  const [totalMembers, statusRows, verifiedRows, newMemberRows, branchRows] = await Promise.all([
    countDocuments(MemberModel, match),
    groupCount(MemberModel, match, 'status'),
    runAggregate(MemberModel, [
      { $match: match },
      {
        $lookup: {
          from: UserModel.collection.name,
          localField: 'user',
          foreignField: '_id',
          as: 'account',
        },
      },
      {
        $project: {
          active: {
            $and: [
              { $eq: ['$status', 'active'] },
              { $eq: [{ $arrayElemAt: ['$account.isActive', 0] }, true] },
              { $eq: [{ $arrayElemAt: ['$account.isEmailVerified', 0] }, true] },
            ],
          },
        },
      },
      { $group: { _id: '$active', count: { $sum: 1 } } },
    ]),
    dailyCounts(
      MemberModel,
      { ...match, createdAt: { $gte: range.from, $lte: range.to } },
      'createdAt',
    ),
    groupCount(MemberModel, match, 'branch'),
  ]);

  const verifiedCounts = verifiedRows as CountRow[];
  const activeMembers =
    verifiedCounts.find((row) => row._id === true)?.count ??
    verifiedCounts.find((row) => row._id === 'true')?.count ??
    0;
  const dailyCountsMap = asDailyCounts(newMemberRows);
  const names = await branchNames();

  return {
    totalMembers,
    activeMembers,
    inactiveMembers: Math.max(0, totalMembers - activeMembers),
    newMembers: Array.from(dailyCountsMap.values()).reduce((sum, value) => sum + value, 0),
    statusBreakdown: statusBreakdown(statusRows),
    branchDistribution: namedDistribution(branchRows, names),
    series: options.includeSeries ? seriesFrom(dailyCountsMap, range) : emptySeries(),
  };
}

async function subscriptionMetrics(range: AnalyticsRange, options: SeriesOptions = {}) {
  const match = branchMatch(range.branchId);
  const rangeMatch = { ...match, createdAt: { $gte: range.from, $lte: range.to } };
  const now = new Date();
  const effectiveStatus: Record<string, unknown> = {
    $cond: [
      {
        $and: [{ $eq: ['$status', 'active'] }, { $lt: ['$endDate', now] }],
      },
      'expired',
      { $ifNull: ['$status', 'unknown'] },
    ],
  };

  const [statusRows, periodStatusRows, effectiveBranchRows, planRows, dailyRows, renewals] =
    await Promise.all([
      runAggregate(SubscriptionModel, [
        { $match: match },
        { $group: { _id: effectiveStatus, count: { $sum: 1 } } },
      ]),
      groupCount(SubscriptionModel, rangeMatch, 'status'),
      runAggregate(SubscriptionModel, [
        { $match: match },
        {
          $group: {
            _id: { branch: '$branch', status: effectiveStatus },
            count: { $sum: 1 },
          },
        },
      ]),
      runAggregate(SubscriptionModel, [
        { $match: rangeMatch },
        {
          $group: {
            _id: { slug: '$planSlug', name: '$planName' },
            count: { $sum: 1 },
          },
        },
      ]),
      dailyCounts(SubscriptionModel, rangeMatch, 'createdAt'),
      countDocuments(SubscriptionModel, { ...rangeMatch, renewedFrom: { $exists: true } }),
    ]);

  const currentStatuses = statusBreakdown(statusRows as CountRow[]);
  const names = await branchNames();
  const activeByBranch = new Map<string, number>();
  for (const row of effectiveBranchRows as Array<{
    _id: { branch: Types.ObjectId; status: string };
    count: number;
  }>) {
    if (row._id.status === 'active') {
      activeByBranch.set(String(row._id.branch), row.count);
    }
  }
  const dailyCountsMap = asDailyCounts(dailyRows);
  const createdInPeriod = Array.from(dailyCountsMap.values()).reduce(
    (sum, value) => sum + value,
    0,
  );

  return {
    activePaidSubscriptions: currentStatuses.active ?? 0,
    pendingPaymentSubscriptions: currentStatuses.pending_payment ?? 0,
    expiredSubscriptions: currentStatuses.expired ?? 0,
    cancelledSubscriptions: currentStatuses.cancelled ?? 0,
    subscriptionsCreatedInPeriod: createdInPeriod,
    renewalsInPeriod: renewals,
    statusBreakdown: currentStatuses,
    periodStatusBreakdown: statusBreakdown(periodStatusRows),
    planPopularity: (planRows as Array<{ _id: { slug: string; name: string }; count: number }>)
      .map((row) => ({ slug: row._id.slug, name: row._id.name, count: row.count }))
      .sort((a, b) => b.count - a.count),
    activeByBranch: Array.from(activeByBranch, ([id, count]) => ({
      id,
      name: names.get(id) ?? 'Unassigned',
      count,
    })).sort((a, b) => b.count - a.count),
    series: options.includeSeries ? seriesFrom(dailyCountsMap, range) : emptySeries(),
  };
}

async function revenueMetrics(range: AnalyticsRange, options: SeriesOptions = {}) {
  const match = branchMatch(range.branchId);
  const capturedMatch = {
    ...match,
    status: 'captured',
    ...dateRangeOrFallback('capturedAt', 'createdAt', range),
  };
  const createdMatch = { ...match, createdAt: { $gte: range.from, $lte: range.to } };
  const pendingMatch = {
    ...createdMatch,
    status: { $in: ['created', 'authorized'] },
  };
  const failedMatch = {
    ...match,
    status: 'failed',
    ...dateRangeOrFallback('failedAt', 'createdAt', range),
  };
  const refundMatch = {
    ...match,
    status: { $in: ['refunded', 'partially_refunded'] },
    ...dateRangeOrFallback('refundedAt', 'createdAt', range),
  };
  const reconciliationMatch = { ...createdMatch, status: 'reconciliation_required' };

  const [
    captured,
    pending,
    failed,
    refunds,
    reconciliation,
    statusRows,
    dailyRows,
    branchRows,
    bySubscription,
  ] = await Promise.all([
    groupSum(PaymentModel, capturedMatch, 'amountPaise'),
    groupSum(PaymentModel, pendingMatch, 'amountPaise'),
    groupSum(PaymentModel, failedMatch, 'amountPaise'),
    groupSum(PaymentModel, refundMatch, 'amountPaise'),
    groupSum(PaymentModel, reconciliationMatch, 'amountPaise'),
    groupCount(PaymentModel, createdMatch, 'status'),
    dailySums(PaymentModel, capturedMatch, 'capturedAt', 'amountPaise', 'createdAt'),
    runAggregate(PaymentModel, [
      { $match: capturedMatch },
      { $group: { _id: '$branch', count: { $sum: 1 }, amountPaise: { $sum: '$amountPaise' } } },
    ]),
    runAggregate(PaymentModel, [
      { $match: capturedMatch },
      {
        $lookup: {
          from: SubscriptionModel.collection.name,
          localField: 'subscription',
          foreignField: '_id',
          as: 'subscriptionDoc',
        },
      },
      {
        $group: {
          _id: { $ifNull: [{ $arrayElemAt: ['$subscriptionDoc.status', 0] }, 'unknown'] },
          count: { $sum: 1 },
          amountPaise: { $sum: '$amountPaise' },
        },
      },
    ]),
  ]);

  const capturedTotal = totalFromSum(captured);
  const failedTotal = totalFromSum(failed);
  const refundTotal = totalFromSum(refunds);
  const pendingTotal = totalFromSum(pending);
  const reconciliationTotal = totalFromSum(reconciliation);
  const attempts = capturedTotal.count + failedTotal.count;
  const names = await branchNames();
  const dailyValues = asDailySums(dailyRows);

  return {
    capturedPaise: capturedTotal.amountPaise,
    capturedPayments: capturedTotal.count,
    pendingPaise: pendingTotal.amountPaise,
    pendingPayments: pendingTotal.count,
    failedPayments: failedTotal.count,
    refundPaise: refundTotal.amountPaise,
    netCollectedPaise: Math.max(0, capturedTotal.amountPaise - refundTotal.amountPaise),
    reconciliationRequiredPayments: reconciliationTotal.count,
    reconciliationRequiredPaise: reconciliationTotal.amountPaise,
    paymentSuccessRate: attempts === 0 ? 0 : Math.round((capturedTotal.count / attempts) * 100),
    statusBreakdown: statusBreakdown(statusRows),
    capturedBySubscriptionStatus: statusBreakdown(
      (bySubscription as SumRow[]).map((row) => ({ _id: String(row._id), count: row.count })),
    ),
    capturedBySubscriptionAmountPaise: Object.fromEntries(
      (bySubscription as SumRow[]).map((row) => [String(row._id), row.amountPaise]),
    ),
    branchRevenue: namedAmounts(branchRows as SumRow[], names),
    series: options.includeSeries ? seriesFrom(dailyValues, range) : emptySeries(),
    notes: REVENUE_REPORT_NOTES,
  };
}

async function attendanceMetrics(range: AnalyticsRange, options: SeriesOptions = {}) {
  const match = branchMatch(range.branchId);
  const dateMatch = { ...match, date: { $gte: range.fromKey, $lte: range.toKey } };
  const visitMatch = { ...dateMatch, status: { $in: ['present', 'left'] } };

  const [statusRows, dailyRows, branchRows, hourRows, uniqueMembers, checkedInNow] =
    await Promise.all([
      groupCount(AttendanceModel, dateMatch, 'status'),
      dailyCounts(
        AttendanceModel,
        { ...visitMatch, checkInAt: { $gte: range.from, $lte: range.to } },
        'checkInAt',
      ),
      groupCount(AttendanceModel, visitMatch, 'branch'),
      runAggregate(AttendanceModel, [
        { $match: visitMatch },
        {
          $group: {
            _id: { $dateToString: { format: '%H', timezone: IST_TIMEZONE, date: '$checkInAt' } },
            count: { $sum: 1 },
          },
        },
      ]),
      AttendanceModel.distinct('member', {
        ...dateMatch,
        status: { $in: VISIT_STATUSES },
      }),
      countDocuments(AttendanceModel, {
        ...match,
        status: 'present',
        checkOutAt: { $exists: false },
      }),
    ]);

  const names = await branchNames();
  const dailyValues = asDailyCounts(dailyRows);
  const peakHourRows = hourRows as CountRow[];
  const peakHour = peakHourRows.reduce<CountRow | null>(
    (best, row) => (!best || row.count > best.count ? row : best),
    null,
  );

  return {
    totalVisits: Array.from(dailyValues.values()).reduce((sum, value) => sum + value, 0),
    uniqueMembers: uniqueMembers.length,
    checkedInNow,
    statusBreakdown: statusBreakdown(statusRows),
    branchDistribution: namedDistribution(branchRows as CountRow[], names),
    peakHour: peakHour ? { hour: Number(String(peakHour._id)), visits: peakHour.count } : null,
    series: options.includeSeries ? seriesFrom(dailyValues, range) : emptySeries(),
    notes: ATTENDANCE_REPORT_NOTES,
  };
}

function timeToMinutes(value: string): number {
  const hours = Number(value.slice(0, 2));
  const minutes = Number(value.slice(3, 5));
  return hours * 60 + minutes;
}

function weekDayForDateKey(dateKey: string): (typeof WEEK_DAYS)[number] {
  const parsed = parseDateKey(dateKey)!;
  const weekday = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay();
  return WEEK_DAYS[(weekday + 6) % 7]!;
}

function slotDurationMinutes(slot: {
  startTime: string;
  endTime: string;
  breakStart?: string | null;
  breakEnd?: string | null;
}): number {
  const start = timeToMinutes(slot.startTime);
  const end = timeToMinutes(slot.endTime);
  const duration = end - start;
  if (slot.breakStart && slot.breakEnd) {
    return Math.max(0, duration - (timeToMinutes(slot.breakEnd) - timeToMinutes(slot.breakStart)));
  }
  return Math.max(0, duration);
}

async function trainerMetrics(range: AnalyticsRange, options: SeriesOptions = {}) {
  const match = branchMatch(range.branchId);
  const [
    profiles,
    assignmentRows,
    statusRows,
    sessionByTrainerRows,
    sessionStatusRows,
    dailyRows,
    upcomingSessions,
  ] = await Promise.all([
    TrainerProfileModel.find(match).select('_id user branches isActive').lean(),
    groupCount(
      TrainerAssignmentModel,
      { ...match, startedAt: { $gte: range.from, $lte: range.to } },
      'status',
    ),
    groupCount(
      TrainingSessionModel,
      { ...match, startsAt: { $gte: range.from, $lte: range.to } },
      'status',
    ),
    runAggregate(TrainingSessionModel, [
      {
        $match: {
          ...match,
          startsAt: { $gte: range.from, $lte: range.to },
          status: { $in: ['requested', 'confirmed', 'completed'] },
        },
      },
      {
        $group: {
          _id: '$trainer',
          bookedMinutes: { $sum: '$durationMinutes' },
          sessionCount: { $sum: 1 },
        },
      },
    ]),
    runAggregate(TrainingSessionModel, [
      { $match: { ...match, startsAt: { $gte: range.from, $lte: range.to } } },
      { $group: { _id: { trainer: '$trainer', status: '$status' }, count: { $sum: 1 } } },
    ]),
    dailyCounts(
      TrainingSessionModel,
      { ...match, startsAt: { $gte: range.from, $lte: range.to } },
      'startsAt',
    ),
    countDocuments(TrainingSessionModel, {
      ...match,
      startsAt: { $gte: new Date() },
      status: { $in: ['requested', 'confirmed'] },
    }),
  ]);

  const profileRows = profiles as Array<{
    _id: Types.ObjectId;
    user: Types.ObjectId;
    branches: Types.ObjectId[];
    isActive: boolean;
  }>;
  const userIds = profileRows.map((row) => row.user);
  const users = (await UserModel.find({ _id: { $in: userIds } })
    .select('fullName isActive isEmailVerified')
    .lean()) as Array<{
    _id: Types.ObjectId;
    fullName: string;
    isActive: boolean;
    isEmailVerified: boolean;
  }>;
  const userMap = new Map(users.map((row) => [String(row._id), row]));
  const branchNamesMap = await branchNames();

  const availabilityRows = (await TrainerAvailabilityModel.find({
    trainer: { $in: profileRows.map((row) => row._id) },
  }).lean()) as Array<{
    trainer: Types.ObjectId;
    weeklySlots: Array<{
      day: string;
      startTime: string;
      endTime: string;
      breakStart?: string;
      breakEnd?: string;
    }>;
    exceptions: Array<{
      dateKey: string;
      type: string;
      slots: Array<{
        startTime: string;
        endTime: string;
        breakStart?: string;
        breakEnd?: string;
      }>;
    }>;
  }>;
  const availabilityMap = new Map(availabilityRows.map((row) => [String(row.trainer), row]));

  const bookedMap = new Map<
    string,
    { bookedMinutes: number; sessionCount: number; statusBreakdown: Record<string, number> }
  >();
  for (const row of sessionByTrainerRows as Array<{
    _id: Types.ObjectId;
    bookedMinutes: number;
    sessionCount: number;
  }>) {
    bookedMap.set(String(row._id), {
      bookedMinutes: row.bookedMinutes,
      sessionCount: row.sessionCount,
      statusBreakdown: {},
    });
  }
  for (const row of sessionStatusRows as Array<{
    _id: { trainer: Types.ObjectId; status: string };
    count: number;
  }>) {
    const id = String(row._id.trainer);
    const entry = bookedMap.get(id) ?? { bookedMinutes: 0, sessionCount: 0, statusBreakdown: {} };
    entry.statusBreakdown[row._id.status] = row.count;
    bookedMap.set(id, entry);
  }

  const dayCount = analyticsDayCount(range.fromKey, range.toKey) ?? 0;
  const dailyKeys = Array.from({ length: dayCount }, (_, offset) =>
    addIstDays(range.fromKey, offset),
  );

  let eligibleScheduledMinutes = 0;
  let eligibleBookedMinutes = 0;

  const byTrainer = profileRows
    .map((profile) => {
      const id = String(profile._id);
      const account = userMap.get(String(profile.user));
      const active = profile.isActive && Boolean(account?.isActive && account?.isEmailVerified);
      const availability = availabilityMap.get(id);
      const booked = bookedMap.get(id) ?? {
        bookedMinutes: 0,
        sessionCount: 0,
        statusBreakdown: {},
      };
      let scheduledMinutes = 0;

      if (availability) {
        const exceptionMap = new Map(availability.exceptions.map((item) => [item.dateKey, item]));
        for (const dayKey of dailyKeys) {
          const exception = exceptionMap.get(dayKey);
          if (exception?.type === 'unavailable') {
            continue;
          }
          const slots =
            exception?.type === 'custom' && exception.slots.length > 0
              ? exception.slots
              : availability.weeklySlots.filter((slot) => slot.day === weekDayForDateKey(dayKey));
          scheduledMinutes += slots.reduce((sum, slot) => sum + slotDurationMinutes(slot), 0);
        }
      }

      const utilizationPercent =
        active && scheduledMinutes > 0
          ? Math.min(100, Math.round((booked.bookedMinutes / scheduledMinutes) * 100))
          : null;

      if (active && scheduledMinutes > 0) {
        eligibleScheduledMinutes += scheduledMinutes;
        eligibleBookedMinutes += booked.bookedMinutes;
      }

      return {
        id,
        name: account?.fullName ?? 'Trainer',
        branches: profile.branches.map((branchId) => ({
          id: String(branchId),
          name: branchNamesMap.get(String(branchId)) ?? 'Unassigned',
        })),
        active,
        sessionCount: booked.sessionCount,
        statusBreakdown: booked.statusBreakdown,
        bookedMinutes: booked.bookedMinutes,
        scheduledMinutes,
        utilizationPercent,
      };
    })
    .sort((a, b) => b.sessionCount - a.sessionCount);

  const dailyValues = asDailyCounts(dailyRows);

  return {
    activeTrainers: byTrainer.filter((row) => row.active).length,
    assignmentsStartedInPeriod: (assignmentRows as CountRow[]).reduce(
      (sum, row) => sum + row.count,
      0,
    ),
    assignmentStatusBreakdown: statusBreakdown(assignmentRows as CountRow[]),
    sessionsInPeriod: (statusRows as CountRow[]).reduce((sum, row) => sum + row.count, 0),
    sessionStatusBreakdown: statusBreakdown(statusRows as CountRow[]),
    upcomingSessions,
    overallUtilizationPercent:
      eligibleScheduledMinutes > 0
        ? Math.min(100, Math.round((eligibleBookedMinutes / eligibleScheduledMinutes) * 100))
        : null,
    byTrainer,
    series: options.includeSeries ? seriesFrom(dailyValues, range) : emptySeries(),
    notes: TRAINER_REPORT_NOTES,
  };
}

function resolveQuery(query: AnalyticsQuery): AnalyticsRange {
  return resolveAnalyticsRange(query);
}

export async function getAnalyticsOverview(query: AnalyticsQuery) {
  const range = resolveQuery(query);
  const [members, subscriptions, revenue, attendance, trainers] = await Promise.all([
    memberMetrics(range),
    subscriptionMetrics(range),
    revenueMetrics(range),
    attendanceMetrics(range),
    trainerMetrics(range),
  ]);

  return {
    range: { from: range.fromKey, to: range.toKey, branchId: range.branchId ?? null },
    kpis: {
      totalMembers: members.totalMembers,
      activeMembers: members.activeMembers,
      newMembers: members.newMembers,
      activePaidSubscriptions: subscriptions.activePaidSubscriptions,
      pendingPaymentSubscriptions: subscriptions.pendingPaymentSubscriptions,
      capturedPaise: revenue.capturedPaise,
      netCollectedPaise: revenue.netCollectedPaise,
      visits: attendance.totalVisits,
      checkedInNow: attendance.checkedInNow,
      activeTrainers: trainers.activeTrainers,
      upcomingSessions: trainers.upcomingSessions,
    },
  };
}

export async function getMembersAnalytics(query: AnalyticsQuery) {
  const range = resolveQuery(query);
  return {
    range: { from: range.fromKey, to: range.toKey, branchId: range.branchId ?? null },
    ...(await memberMetrics(range, { includeSeries: true })),
    notes: MEMBER_REPORT_NOTES,
  };
}

export async function getSubscriptionsAnalytics(query: AnalyticsQuery) {
  const range = resolveQuery(query);
  return {
    range: { from: range.fromKey, to: range.toKey, branchId: range.branchId ?? null },
    ...(await subscriptionMetrics(range, { includeSeries: true })),
    notes: SUBSCRIPTION_REPORT_NOTES,
  };
}

export async function getRevenueAnalytics(query: AnalyticsQuery) {
  const range = resolveQuery(query);
  return {
    range: { from: range.fromKey, to: range.toKey, branchId: range.branchId ?? null },
    ...(await revenueMetrics(range, { includeSeries: true })),
  };
}

export async function getAttendanceAnalytics(query: AnalyticsQuery) {
  const range = resolveQuery(query);
  return {
    range: { from: range.fromKey, to: range.toKey, branchId: range.branchId ?? null },
    ...(await attendanceMetrics(range, { includeSeries: true })),
  };
}

export async function getTrainersAnalytics(query: AnalyticsQuery) {
  const range = resolveQuery(query);
  return {
    range: { from: range.fromKey, to: range.toKey, branchId: range.branchId ?? null },
    ...(await trainerMetrics(range, { includeSeries: true })),
  };
}

export async function getBranchComparison(query: AnalyticsQuery) {
  const range = resolveQuery(query);
  const match = branchMatch(range.branchId);
  const now = new Date();
  const effectiveStatus: Record<string, unknown> = {
    $cond: [
      {
        $and: [{ $eq: ['$status', 'active'] }, { $lt: ['$endDate', now] }],
      },
      'expired',
      { $ifNull: ['$status', 'unknown'] },
    ],
  };

  const [memberRows, activeRows, revenueRows, attendanceRows, sessionRows, names] =
    await Promise.all([
      groupCount(MemberModel, match, 'branch'),
      runAggregate(SubscriptionModel, [
        { $match: match },
        { $group: { _id: { branch: '$branch', status: effectiveStatus }, count: { $sum: 1 } } },
      ]),
      runAggregate(PaymentModel, [
        {
          $match: {
            ...match,
            status: 'captured',
            ...dateRangeOrFallback('capturedAt', 'createdAt', range),
          },
        },
        { $group: { _id: '$branch', count: { $sum: 1 }, amountPaise: { $sum: '$amountPaise' } } },
      ]),
      groupCount(
        AttendanceModel,
        {
          ...match,
          date: { $gte: range.fromKey, $lte: range.toKey },
          status: { $in: ['present', 'left'] },
        },
        'branch',
      ),
      groupCount(
        TrainingSessionModel,
        {
          ...match,
          startsAt: { $gte: range.from, $lte: range.to },
          status: 'completed',
        },
        'branch',
      ),
      branchNames(),
    ]);

  const activeByBranch = new Map<string, number>();
  for (const row of activeRows as Array<{
    _id: { branch: Types.ObjectId; status: string };
    count: number;
  }>) {
    if (row._id.status === 'active') {
      activeByBranch.set(String(row._id.branch), row.count);
    }
  }
  const revenueByBranch = new Map(
    (revenueRows as SumRow[]).map((row) => [String(row._id), row.amountPaise]),
  );
  const attendanceByBranch = new Map(
    (attendanceRows as CountRow[]).map((row) => [String(row._id), row.count]),
  );
  const sessionsByBranch = new Map(
    (sessionRows as CountRow[]).map((row) => [String(row._id), row.count]),
  );

  const branchIds = new Set<string>([
    ...(memberRows as CountRow[]).map((row) => String(row._id)),
    ...activeByBranch.keys(),
    ...revenueByBranch.keys(),
    ...attendanceByBranch.keys(),
    ...sessionsByBranch.keys(),
  ]);

  const branches = Array.from(branchIds)
    .map((id) => ({
      id,
      name: names.get(id) ?? 'Unassigned',
      totalMembers: (memberRows as CountRow[]).find((row) => String(row._id) === id)?.count ?? 0,
      activePaidSubscriptions: activeByBranch.get(id) ?? 0,
      capturedPaise: revenueByBranch.get(id) ?? 0,
      visits: attendanceByBranch.get(id) ?? 0,
      completedSessions: sessionsByBranch.get(id) ?? 0,
    }))
    .sort((a, b) => b.capturedPaise - a.capturedPaise);

  return {
    range: { from: range.fromKey, to: range.toKey, branchId: range.branchId ?? null },
    branches,
    notes: [
      'Revenue is based on verified captured payments in the selected period.',
      'Inactive branches with no activity in the selected period are not listed.',
    ],
  };
}

async function exportMembers(
  range: AnalyticsRange,
): Promise<{ headers: string[]; rows: unknown[][] }> {
  const members = (await MemberModel.find({
    ...branchMatch(range.branchId),
    createdAt: { $gte: range.from, $lte: range.to },
  })
    .select('memberCode status joiningDate branch createdAt')
    .sort({ createdAt: -1 })
    .limit(range.limit)
    .lean()) as Array<{
    memberCode: string;
    status: string;
    joiningDate: Date;
    branch: Types.ObjectId;
    createdAt: Date;
  }>;
  const names = await branchNames();

  return {
    headers: ['Member code', 'Branch', 'Status', 'Joining date', 'Created at'],
    rows: members.map((member) => [
      member.memberCode,
      names.get(String(member.branch)) ?? 'Unassigned',
      member.status,
      member.joiningDate?.toISOString().slice(0, 10) ?? '',
      member.createdAt.toISOString(),
    ]),
  };
}

async function exportSubscriptions(
  range: AnalyticsRange,
): Promise<{ headers: string[]; rows: unknown[][] }> {
  const subscriptions = (await SubscriptionModel.find({
    ...branchMatch(range.branchId),
    createdAt: { $gte: range.from, $lte: range.to },
  })
    .select('planName planSlug status branch startDate endDate finalAmountPaise createdAt')
    .sort({ createdAt: -1 })
    .limit(range.limit)
    .lean()) as Array<{
    planName: string;
    planSlug: string;
    status: string;
    branch: Types.ObjectId;
    startDate: Date;
    endDate: Date;
    finalAmountPaise: number;
    createdAt: Date;
  }>;
  const names = await branchNames();

  return {
    headers: [
      'Plan',
      'Plan slug',
      'Branch',
      'Status',
      'Start date',
      'End date',
      'Amount (paise)',
      'Created at',
    ],
    rows: subscriptions.map((subscription) => [
      subscription.planName,
      subscription.planSlug,
      names.get(String(subscription.branch)) ?? 'Unassigned',
      subscription.status,
      subscription.startDate.toISOString().slice(0, 10),
      subscription.endDate.toISOString().slice(0, 10),
      subscription.finalAmountPaise,
      subscription.createdAt.toISOString(),
    ]),
  };
}

async function exportPayments(
  range: AnalyticsRange,
): Promise<{ headers: string[]; rows: unknown[][] }> {
  const payments = (await PaymentModel.find({
    ...branchMatch(range.branchId),
    status: 'captured',
    ...dateRangeOrFallback('capturedAt', 'createdAt', range),
  })
    .select('receipt status branch amountPaise capturedAt createdAt')
    .sort({ createdAt: -1 })
    .limit(range.limit)
    .lean()) as Array<{
    receipt?: string;
    status: string;
    branch: Types.ObjectId;
    amountPaise: number;
    capturedAt?: Date;
    createdAt: Date;
  }>;
  const names = await branchNames();

  return {
    headers: ['Receipt', 'Branch', 'Status', 'Amount (paise)', 'Captured at'],
    rows: payments.map((payment) => [
      payment.receipt ?? '',
      names.get(String(payment.branch)) ?? 'Unassigned',
      payment.status,
      payment.amountPaise,
      (payment.capturedAt ?? payment.createdAt).toISOString(),
    ]),
  };
}

async function exportAttendance(
  range: AnalyticsRange,
): Promise<{ headers: string[]; rows: unknown[][] }> {
  const records = (await AttendanceModel.find({
    ...branchMatch(range.branchId),
    date: { $gte: range.fromKey, $lte: range.toKey },
    status: { $in: ['present', 'left'] },
  })
    .select('date branch status method checkInAt checkOutAt')
    .sort({ checkInAt: -1 })
    .limit(range.limit)
    .lean()) as Array<{
    date: string;
    branch: Types.ObjectId;
    status: string;
    method: string;
    checkInAt: Date;
    checkOutAt?: Date;
  }>;
  const names = await branchNames();

  return {
    headers: ['Date', 'Branch', 'Status', 'Method', 'Check-in at', 'Check-out at'],
    rows: records.map((record) => [
      record.date,
      names.get(String(record.branch)) ?? 'Unassigned',
      record.status,
      record.method,
      record.checkInAt.toISOString(),
      record.checkOutAt?.toISOString() ?? '',
    ]),
  };
}

async function exportTrainers(
  range: AnalyticsRange,
): Promise<{ headers: string[]; rows: unknown[][] }> {
  const data = await trainerMetrics(range);
  return {
    headers: [
      'Trainer',
      'Branches',
      'Active',
      'Sessions',
      'Booked minutes',
      'Scheduled minutes',
      'Utilization (%)',
    ],
    rows: data.byTrainer.map((trainer) => [
      trainer.name,
      trainer.branches.map((branch) => branch.name).join(' | '),
      trainer.active ? 'yes' : 'no',
      trainer.sessionCount,
      trainer.bookedMinutes,
      trainer.scheduledMinutes,
      trainer.utilizationPercent ?? '',
    ]),
  };
}

async function exportBranches(
  query: AnalyticsQuery,
): Promise<{ headers: string[]; rows: unknown[][] }> {
  const data = await getBranchComparison(query);
  return {
    headers: [
      'Branch',
      'Total members',
      'Active paid subscriptions',
      'Captured revenue (paise)',
      'Visits',
      'Completed sessions',
    ],
    rows: data.branches.map((branch) => [
      branch.name,
      branch.totalMembers,
      branch.activePaidSubscriptions,
      branch.capturedPaise,
      branch.visits,
      branch.completedSessions,
    ]),
  };
}

export async function buildReportCsv(
  kind: AnalyticsExportKind,
  query: AnalyticsQuery,
): Promise<{ content: string; rowCount: number }> {
  const range = resolveQuery(query);
  let table: { headers: string[]; rows: unknown[][] };

  if (kind === 'members') {
    table = await exportMembers(range);
  } else if (kind === 'subscriptions') {
    table = await exportSubscriptions(range);
  } else if (kind === 'payments') {
    table = await exportPayments(range);
  } else if (kind === 'attendance') {
    table = await exportAttendance(range);
  } else if (kind === 'trainers') {
    table = await exportTrainers(range);
  } else {
    table = await exportBranches(query);
  }

  return { content: buildCsv(table.headers, table.rows), rowCount: table.rows.length };
}
