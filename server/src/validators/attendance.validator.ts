import { z } from 'zod';
import { isValidDateKey, parseDateKey } from '../utils/date.util.js';

const objectId = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{24}$/, 'must be a valid ObjectId');

const pageSchema = z.coerce.number().int().min(1).default(1);
const limitSchema = z.coerce.number().int().min(1).max(100).default(20);

const dateKeySchema = z
  .string()
  .trim()
  .refine(isValidDateKey, 'must be a valid calendar date (YYYY-MM-DD)');

const optionalDateKey = dateKeySchema.optional();

const statusSchema = z.enum(['present', 'left', 'invalid']);

const qrTokenSchema = z
  .string()
  .trim()
  .min(16, 'QR token is too short')
  .max(512, 'QR token is too long');

const isoDateSchema = z.coerce.date();

const dateRangeRefine = <T extends { date?: string; from?: string; to?: string }>(value: T) => {
  if (value.date && (value.from || value.to)) {
    return false;
  }
  if (value.from && value.to) {
    return value.from <= value.to;
  }
  return true;
};

const dateRangeMessage = {
  message: 'Use either date or from/to, and ensure from is on or before to',
  path: ['from'],
};

const maxDateRangeRefine = <T extends { from?: string; to?: string }>(value: T) => {
  if (!value.from || !value.to) {
    return true;
  }
  const from = parseDateKey(value.from);
  const to = parseDateKey(value.to);
  if (!from || !to) {
    return true;
  }
  const fromMs = Date.UTC(from.year, from.month - 1, from.day);
  const toMs = Date.UTC(to.year, to.month - 1, to.day);
  return (toMs - fromMs) / 86_400_000 <= 366;
};

export const attendanceTokenSchema = z.object({ token: qrTokenSchema }).strict();

export const attendanceCheckOutSchema = z.object({ attendanceId: objectId.optional() }).strict();

export const attendanceManualSchema = z
  .object({
    memberId: objectId,
    branchId: objectId.optional(),
    checkInAt: isoDateSchema.optional(),
    notes: z.string().trim().max(2_000).optional(),
  })
  .strict();

export const attendanceAdminCheckOutSchema = z
  .object({ checkOutAt: isoDateSchema.optional() })
  .strict();

export const attendanceCorrectionSchema = z
  .object({
    checkInAt: isoDateSchema.optional(),
    checkOutAt: isoDateSchema.optional(),
    notes: z.string().trim().max(2_000).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.checkInAt !== undefined || value.checkOutAt !== undefined || value.notes !== undefined,
    { message: 'At least one correction field is required' },
  );

export const attendanceIdParamsSchema = z.object({ id: objectId }).strict();

export const myAttendanceQuerySchema = z
  .object({
    page: pageSchema,
    limit: limitSchema,
    status: statusSchema.optional(),
    date: optionalDateKey,
    from: optionalDateKey,
    to: optionalDateKey,
  })
  .strict()
  .refine(dateRangeRefine, dateRangeMessage);

export const adminAttendanceQuerySchema = z
  .object({
    page: pageSchema,
    limit: limitSchema,
    memberId: objectId.optional(),
    branchId: objectId.optional(),
    status: statusSchema.optional(),
    date: optionalDateKey,
    from: optionalDateKey,
    to: optionalDateKey,
  })
  .strict()
  .refine(dateRangeRefine, dateRangeMessage);

export const attendanceStatsQuerySchema = z
  .object({
    date: optionalDateKey,
    from: optionalDateKey,
    to: optionalDateKey,
    branchId: objectId.optional(),
  })
  .strict()
  .refine(dateRangeRefine, dateRangeMessage)
  .refine(maxDateRangeRefine, {
    message: 'Attendance statistics support a maximum range of 366 days',
    path: ['to'],
  });

export const branchTodayQuerySchema = z
  .object({
    date: optionalDateKey,
    branchId: objectId.optional(),
  })
  .strict();

export type AttendanceTokenInput = z.infer<typeof attendanceTokenSchema>;
export type AttendanceCheckOutInput = z.infer<typeof attendanceCheckOutSchema>;
export type AttendanceManualInput = z.infer<typeof attendanceManualSchema>;
export type AttendanceAdminCheckOutInput = z.infer<typeof attendanceAdminCheckOutSchema>;
export type AttendanceCorrectionInput = z.infer<typeof attendanceCorrectionSchema>;
export type MyAttendanceQuery = z.infer<typeof myAttendanceQuerySchema>;
export type AdminAttendanceQuery = z.infer<typeof adminAttendanceQuerySchema>;
export type AttendanceStatsQuery = z.infer<typeof attendanceStatsQuerySchema>;
export type BranchTodayQuery = z.infer<typeof branchTodayQuerySchema>;
