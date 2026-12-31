/**
 * IST (Asia/Kolkata, UTC+05:30) business-day helpers.
 *
 * The gym operates in a single timezone, so attendance "days" are computed in IST regardless of
 * the server's local timezone. India has no daylight saving, so a fixed offset is exact.
 */
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1_000;
const MS_PER_DAY = 86_400_000;
const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface ParsedDateKey {
  year: number;
  month: number;
  day: number;
}

/** Parses a `YYYY-MM-DD` key, rejecting impossible calendar dates (e.g. 2025-02-30). */
export function parseDateKey(value: string): ParsedDateKey | null {
  const match = DATE_KEY_PATTERN.exec(value.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

export function isValidDateKey(value: string): boolean {
  return parseDateKey(value) !== null;
}

/** The IST calendar day (`YYYY-MM-DD`) that a given instant falls on. */
export function istDateKey(date: Date = new Date()): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** The UTC instant at which the given IST day begins (00:00 IST). */
export function startOfIstDay(dateKey: string): Date {
  const parsed = parseDateKey(dateKey);
  if (!parsed) {
    throw new Error(`Invalid IST date key: ${dateKey}`);
  }
  return new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day) - IST_OFFSET_MS);
}

/** The UTC instant at which the given IST day ends (23:59:59.999 IST). */
export function endOfIstDay(dateKey: string): Date {
  return new Date(startOfIstDay(dateKey).getTime() + MS_PER_DAY - 1);
}

export function istTodayBounds(now: Date = new Date()): {
  dateKey: string;
  start: Date;
  end: Date;
} {
  const dateKey = istDateKey(now);
  return { dateKey, start: startOfIstDay(dateKey), end: endOfIstDay(dateKey) };
}

export function addIstDays(dateKey: string, days: number): string {
  const start = startOfIstDay(dateKey);
  return istDateKey(new Date(start.getTime() + days * MS_PER_DAY));
}

/** Inclusive list of IST date keys between two keys. Capped to avoid unbounded ranges. */
export function eachIstDate(fromKey: string, toKey: string, maxDays = 366): string[] {
  const keys: string[] = [];
  let cursor = fromKey;
  let guard = 0;

  while (cursor <= toKey && guard <= maxDays) {
    keys.push(cursor);
    cursor = addIstDays(cursor, 1);
    guard += 1;
  }

  return keys;
}
