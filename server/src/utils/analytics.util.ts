import type { AnalyticsQuery } from '../validators/analytics.validator.js';
import { addIstDays, endOfIstDay, istDateKey, parseDateKey, startOfIstDay } from './date.util.js';

const MS_PER_DAY = 86_400_000;

export interface AnalyticsRange {
  fromKey: string;
  toKey: string;
  from: Date;
  to: Date;
  branchId?: string;
  page: number;
  limit: number;
}

export interface TimePoint {
  key: string;
  value: number;
}

export type TimeBucket = 'day' | 'week' | 'month';

export function analyticsDayCount(fromKey: string, toKey: string): number | null {
  const from = parseDateKey(fromKey);
  const to = parseDateKey(toKey);
  if (!from || !to) {
    return null;
  }

  const fromUtc = Date.UTC(from.year, from.month - 1, from.day);
  const toUtc = Date.UTC(to.year, to.month - 1, to.day);
  return Math.round((toUtc - fromUtc) / MS_PER_DAY) + 1;
}

export function isWithinAnalyticsRange(fromKey: string, toKey: string, maxDays = 366): boolean {
  const count = analyticsDayCount(fromKey, toKey);
  return count !== null && count >= 1 && count <= maxDays;
}

export function resolveAnalyticsRange(
  query: AnalyticsQuery,
  now: Date = new Date(),
): AnalyticsRange {
  const today = istDateKey(now);
  let fromKey: string;
  let toKey = today;

  if (query.preset === 'custom') {
    fromKey = query.from!;
    toKey = query.to!;
  } else if (query.preset === 'today') {
    fromKey = today;
  } else if (query.preset === '7d') {
    fromKey = addIstDays(today, -6);
  } else if (query.preset === '30d') {
    fromKey = addIstDays(today, -29);
  } else {
    const parsed = parseDateKey(today)!;
    const firstOfThisMonth = `${String(parsed.year)}-${String(parsed.month).padStart(2, '0')}-01`;
    if (query.preset === 'this_month') {
      fromKey = firstOfThisMonth;
    } else {
      const lastMonthEnd = istDateKey(
        new Date(startOfIstDay(firstOfThisMonth).getTime() - MS_PER_DAY),
      );
      fromKey = `${lastMonthEnd.slice(0, 7)}-01`;
      toKey = lastMonthEnd;
    }
  }

  return {
    fromKey,
    toKey,
    from: startOfIstDay(fromKey),
    to: endOfIstDay(toKey),
    ...(query.branchId ? { branchId: query.branchId } : {}),
    page: query.page,
    limit: query.limit,
  };
}

export function bucketKeyForDate(dateKey: string, bucket: TimeBucket): string {
  if (bucket === 'day') {
    return dateKey;
  }
  if (bucket === 'month') {
    return dateKey.slice(0, 7);
  }

  const parsed = parseDateKey(dateKey)!;
  const weekday = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay();
  return addIstDays(dateKey, -((weekday + 6) % 7));
}

export function buildTimeSeries(
  dailyValues: Map<string, number>,
  range: AnalyticsRange,
  bucket: TimeBucket = 'day',
): TimePoint[] {
  const buckets = new Map<string, number>();
  const days = analyticsDayCount(range.fromKey, range.toKey);
  if (!days) {
    return [];
  }

  for (let offset = 0; offset < days; offset += 1) {
    const dayKey = addIstDays(range.fromKey, offset);
    const key = bucketKeyForDate(dayKey, bucket);
    buckets.set(key, (buckets.get(key) ?? 0) + (dailyValues.get(dayKey) ?? 0));
  }

  return Array.from(buckets, ([key, value]) => ({ key, value }));
}

export function dailyMapFromRows(rows: Array<{ _id: string; value: number }>): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of rows) {
    if (typeof row._id === 'string' && row._id) {
      map.set(row._id, row.value);
    }
  }
  return map;
}
