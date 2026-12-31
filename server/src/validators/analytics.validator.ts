import { z } from 'zod';
import { isWithinAnalyticsRange } from '../utils/analytics.util.js';

const objectId = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{24}$/, 'must be a valid ObjectId');

const dateKey = z
  .string()
  .trim()
  .refine((value) => /^\d{4}-\d{2}-\d{2}$/.test(value), 'must use YYYY-MM-DD format');

export const ANALYTICS_PRESETS = [
  'today',
  '7d',
  '30d',
  'this_month',
  'last_month',
  'custom',
] as const;

export const analyticsQuerySchema = z
  .object({
    preset: z.enum(ANALYTICS_PRESETS).default('30d'),
    from: dateKey.optional(),
    to: dateKey.optional(),
    branchId: objectId.optional(),
    page: z.coerce.number().int().min(1).max(100).default(1),
    limit: z.coerce.number().int().min(1).max(1000).default(50),
  })
  .strict()
  .refine(
    (value) =>
      value.preset === 'custom' ? Boolean(value.from && value.to) : !value.from && !value.to,
    {
      message: 'Use from and to only with the custom preset',
      path: ['preset'],
    },
  )
  .refine((value) => !value.from || !value.to || isWithinAnalyticsRange(value.from, value.to), {
    message: 'The date range must be valid and cannot exceed 366 days',
    path: ['to'],
  });

export const ANALYTICS_EXPORT_KINDS = [
  'members',
  'subscriptions',
  'payments',
  'attendance',
  'trainers',
  'branches',
] as const;

export type AnalyticsPreset = (typeof ANALYTICS_PRESETS)[number];
export type AnalyticsExportKind = (typeof ANALYTICS_EXPORT_KINDS)[number];
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
