import { Schema } from 'mongoose';

export const WEEK_DAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

export type WeekDay = (typeof WEEK_DAYS)[number];

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export const weeklyHoursSchema = new Schema(
  {
    day: { type: String, enum: WEEK_DAYS, required: true },
    openTime: {
      type: String,
      required: true,
      match: [TIME_PATTERN, 'openTime must use 24-hour HH:mm format'],
    },
    closeTime: {
      type: String,
      required: true,
      match: [TIME_PATTERN, 'closeTime must use 24-hour HH:mm format'],
    },
  },
  { _id: false },
);

export function hasUniqueWeekDays(hours: Array<{ day: WeekDay }>): boolean {
  const seen = new Set<WeekDay>();

  for (const entry of hours) {
    if (seen.has(entry.day)) {
      return false;
    }
    seen.add(entry.day);
  }

  return true;
}
