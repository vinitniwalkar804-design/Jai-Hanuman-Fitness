import { z } from 'zod';
import { WEEK_DAYS } from '../models/shared/weekly-hours.schema.js';
import { isValidDateKey } from '../utils/date.util.js';

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const objectIdSchema = z.string().trim().regex(OBJECT_ID_PATTERN, 'Invalid identifier');
const timeSchema = z.string().regex(TIME_PATTERN, 'Time must use 24-hour HH:mm format');
const dateKeySchema = z.string().refine(isValidDateKey, 'dateKey must be a valid YYYY-MM-DD date');

const pageSchema = z.coerce.number().int().min(1).default(1);
const limitSchema = z.coerce.number().int().min(1).max(100).default(20);

function timeToMinutes(value: string): number {
  const hours = Number(value.slice(0, 2));
  const minutes = Number(value.slice(3, 5));
  return hours * 60 + minutes;
}

function availabilitySlotRefinement(
  slot: {
    startTime: string;
    endTime: string;
    breakStart?: string;
    breakEnd?: string;
  },
  ctx: z.RefinementCtx,
): void {
  const start = timeToMinutes(slot.startTime);
  const end = timeToMinutes(slot.endTime);

  if (end <= start) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['endTime'],
      message: 'endTime must be later than startTime',
    });
  }
  if (Boolean(slot.breakStart) !== Boolean(slot.breakEnd)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['breakEnd'],
      message: 'breakStart and breakEnd must be provided together',
    });
    return;
  }
  if (!slot.breakStart || !slot.breakEnd) {
    return;
  }

  const breakStart = timeToMinutes(slot.breakStart);
  const breakEnd = timeToMinutes(slot.breakEnd);
  if (breakEnd <= breakStart || breakStart < start || breakEnd > end) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['breakStart'],
      message: 'break must be ordered and contained within the slot',
    });
  }
}

const availabilitySlotFields = z.object({
  startTime: timeSchema,
  endTime: timeSchema,
  breakStart: timeSchema.optional(),
  breakEnd: timeSchema.optional(),
});

const availabilitySlotSchema = availabilitySlotFields
  .strict()
  .superRefine(availabilitySlotRefinement);

const weeklyAvailabilitySlotSchema = availabilitySlotFields
  .extend({ day: z.enum(WEEK_DAYS) })
  .strict()
  .superRefine(availabilitySlotRefinement);

const availabilityExceptionSchema = z
  .object({
    dateKey: dateKeySchema,
    type: z.enum(['unavailable', 'custom']),
    slots: z.array(availabilitySlotSchema).max(10).default([]),
    reason: z.string().trim().max(200).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.type === 'custom' && value.slots.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['slots'],
        message: 'custom exceptions require at least one slot',
      });
    }
    if (value.type === 'unavailable' && value.slots.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['slots'],
        message: 'unavailable exceptions cannot define slots',
      });
    }
  });

export const availabilityParamsSchema = z.object({ trainerId: objectIdSchema }).strict();

export const objectIdParamsSchema = z.object({ id: objectIdSchema }).strict();

export const availabilityUpsertSchema = z
  .object({
    slotMinutes: z.coerce.number().int().min(15).max(180).default(60),
    bufferMinutes: z.coerce.number().int().min(0).max(60).default(0),
    weeklySlots: z
      .array(weeklyAvailabilitySlotSchema)
      .max(7)
      .refine((slots) => new Set(slots.map((slot) => slot.day)).size === slots.length, {
        message: 'weeklySlots must not contain duplicate days',
      }),
    exceptions: z
      .array(availabilityExceptionSchema)
      .max(365)
      .refine(
        (exceptions) =>
          new Set(exceptions.map((exception) => exception.dateKey)).size === exceptions.length,
        { message: 'exceptions must not contain duplicate dates' },
      ),
  })
  .strict();

export const availableSlotsQuerySchema = z
  .object({
    dateKey: dateKeySchema,
    durationMinutes: z.coerce.number().int().min(15).max(180).default(60),
  })
  .strict();

export const trainerPublicListQuerySchema = z
  .object({
    page: pageSchema,
    limit: limitSchema,
    branchId: objectIdSchema.optional(),
    search: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export const trainerDetailParamsSchema = z.object({ trainerId: objectIdSchema }).strict();

export const assignmentCreateSchema = z
  .object({
    memberId: objectIdSchema,
    trainerId: objectIdSchema,
    branchId: objectIdSchema,
    notes: z.string().trim().max(2_000).optional(),
  })
  .strict();

export const assignmentEndSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const assignmentListQuerySchema = z
  .object({
    page: pageSchema,
    limit: limitSchema,
    status: z.enum(['active', 'ended']).optional(),
    trainerId: objectIdSchema.optional(),
    memberId: objectIdSchema.optional(),
    branchId: objectIdSchema.optional(),
  })
  .strict();

export const memberIdParamsSchema = z.object({ memberId: objectIdSchema }).strict();

export const sessionCreateSchema = z
  .object({
    memberId: objectIdSchema.optional(),
    trainerId: objectIdSchema,
    branchId: objectIdSchema,
    dateKey: dateKeySchema,
    startMinute: z.coerce.number().int().min(0).max(1439),
    durationMinutes: z.coerce.number().int().min(15).max(180).default(60),
    notes: z.string().trim().max(2_000).optional(),
  })
  .strict();

export const sessionStatusUpdateSchema = z
  .object({
    status: z.enum(['confirmed', 'completed', 'cancelled', 'missed']),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const sessionRescheduleSchema = z
  .object({
    dateKey: dateKeySchema,
    startMinute: z.coerce.number().int().min(0).max(1439),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const sessionListQuerySchema = z
  .object({
    page: pageSchema,
    limit: limitSchema,
    status: z.enum(['requested', 'confirmed', 'completed', 'cancelled', 'missed']).optional(),
    trainerId: objectIdSchema.optional(),
    memberId: objectIdSchema.optional(),
    branchId: objectIdSchema.optional(),
    dateKey: dateKeySchema.optional(),
    fromDateKey: dateKeySchema.optional(),
    toDateKey: dateKeySchema.optional(),
  })
  .strict()
  .refine(
    (query) => !query.fromDateKey || !query.toDateKey || query.fromDateKey <= query.toDateKey,
    { message: 'fromDateKey cannot be after toDateKey', path: ['fromDateKey'] },
  );

export const scheduleQuerySchema = z
  .object({
    dateKey: dateKeySchema.optional(),
    fromDateKey: dateKeySchema.optional(),
    toDateKey: dateKeySchema.optional(),
    trainerId: objectIdSchema.optional(),
    branchId: objectIdSchema.optional(),
  })
  .strict()
  .refine(
    (query) => !query.fromDateKey || !query.toDateKey || query.fromDateKey <= query.toDateKey,
    { message: 'fromDateKey cannot be after toDateKey', path: ['fromDateKey'] },
  );

export type AvailabilityUpsertInput = z.infer<typeof availabilityUpsertSchema>;
export type AvailableSlotsQuery = z.infer<typeof availableSlotsQuerySchema>;
export type TrainerPublicListQuery = z.infer<typeof trainerPublicListQuerySchema>;
export type AssignmentCreateInput = z.infer<typeof assignmentCreateSchema>;
export type AssignmentListQuery = z.infer<typeof assignmentListQuerySchema>;
export type SessionCreateInput = z.infer<typeof sessionCreateSchema>;
export type SessionListQuery = z.infer<typeof sessionListQuerySchema>;
export type ScheduleQuery = z.infer<typeof scheduleQuerySchema>;
export type SessionStatusUpdateInput = z.infer<typeof sessionStatusUpdateSchema>;
export type SessionRescheduleInput = z.infer<typeof sessionRescheduleSchema>;
