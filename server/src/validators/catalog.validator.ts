import { z } from 'zod';
import { WEEK_DAYS } from '../models/shared/weekly-hours.schema.js';
import { SLUG_PATTERN, normalizeSlug } from '../utils/slug.js';

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const objectIdSchema = z.string().trim().regex(OBJECT_ID_PATTERN, 'Invalid identifier');

const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .transform(normalizeSlug)
  .refine((value) => value.length >= 2 && value.length <= 80 && SLUG_PATTERN.test(value), {
    message: 'Slug must be 2-80 lowercase letters, numbers and single hyphens',
  });

const uniqueArray = (values: string[]): boolean =>
  new Set(values.map((value) => value.toLowerCase())).size === values.length;

const openingHoursSchema = z
  .object({
    day: z.enum(WEEK_DAYS),
    openTime: z.string().regex(TIME_PATTERN, 'openTime must use 24-hour HH:mm format'),
    closeTime: z.string().regex(TIME_PATTERN, 'closeTime must use 24-hour HH:mm format'),
  })
  .strict()
  .refine((value) => value.openTime < value.closeTime, {
    message: 'closeTime must be later than openTime',
    path: ['closeTime'],
  });

const openingHoursListSchema = z
  .array(openingHoursSchema)
  .max(7)
  .refine(
    (hours) => new Set(hours.map((entry) => entry.day)).size === hours.length,
    'openingHours must not contain duplicate days',
  );

const pageSchema = z.coerce.number().int().min(1).default(1);
const limitSchema = z.coerce.number().int().min(1).max(100).default(20);
const searchSchema = z.string().trim().min(1).max(100).optional();
const activeFilterSchema = z.enum(['true', 'false']).transform((value) => value === 'true');

export const branchCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    slug: slugSchema.optional(),
    addressLine1: z.string().trim().min(3).max(200),
    addressLine2: z.string().trim().max(200).optional(),
    city: z.string().trim().min(2).max(80),
    state: z.string().trim().min(2).max(80),
    pincode: z.string().trim().min(3).max(12),
    country: z.string().trim().min(2).max(80).optional(),
    phone: z
      .string()
      .trim()
      .min(7)
      .max(24)
      .regex(/^[0-9+() -]+$/, 'Phone can contain digits, spaces and + ( ) - only')
      .optional(),
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    openingHours: openingHoursListSchema.optional(),
  })
  .strict();

export const branchUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    slug: slugSchema.optional(),
    addressLine1: z.string().trim().min(3).max(200).optional(),
    addressLine2: z.string().trim().max(200).nullable().optional(),
    city: z.string().trim().min(2).max(80).optional(),
    state: z.string().trim().min(2).max(80).optional(),
    pincode: z.string().trim().min(3).max(12).optional(),
    country: z.string().trim().min(2).max(80).optional(),
    phone: z
      .string()
      .trim()
      .min(7)
      .max(24)
      .regex(/^[0-9+() -]+$/, 'Phone can contain digits, spaces and + ( ) - only')
      .nullable()
      .optional(),
    email: z.string().trim().toLowerCase().email().max(254).nullable().optional(),
    openingHours: openingHoursListSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });

export const statusUpdateSchema = z.object({ isActive: z.boolean() }).strict();

export const objectIdParamsSchema = z.object({ id: objectIdSchema }).strict();

export const branchListQuerySchema = z
  .object({
    page: pageSchema,
    limit: limitSchema,
    search: searchSchema,
  })
  .strict();

export const branchAdminListQuerySchema = z
  .object({
    page: pageSchema,
    limit: limitSchema,
    search: searchSchema,
    isActive: activeFilterSchema.optional(),
  })
  .strict();

const branchIdsSchema = z
  .array(objectIdSchema)
  .max(50)
  .refine((ids) => new Set(ids).size === ids.length, 'branchIds must not contain duplicates')
  .optional();

const trainerFields = {
  branches: branchIdsSchema,
  bio: z.string().trim().max(2_000).optional(),
  specializations: z
    .array(z.string().trim().min(1).max(80))
    .max(20)
    .refine(uniqueArray, 'specializations must not contain duplicates')
    .optional(),
  experienceYears: z.union([z.coerce.number().int().min(0).max(80), z.null()]).optional(),
  photoUrl: z
    .string()
    .trim()
    .url()
    .max(2_048)
    .refine((value) => /^https?:\/\//i.test(value), 'photoUrl must use http or https')
    .optional(),
};

export const trainerCreateSchema = z
  .object({
    userId: objectIdSchema,
    ...trainerFields,
  })
  .strict();

export const trainerUpdateSchema = z
  .object({
    ...trainerFields,
    photoUrl: trainerFields.photoUrl.nullable(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });

export const trainerAdminListQuerySchema = z
  .object({
    page: pageSchema,
    limit: limitSchema,
    search: searchSchema,
    isActive: activeFilterSchema.optional(),
    branchId: objectIdSchema.optional(),
  })
  .strict();

export const planCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    slug: slugSchema.optional(),
    description: z.string().trim().min(10).max(2_000),
    durationDays: z.coerce.number().int().min(1).max(3_650),
    pricePaise: z.coerce.number().int().min(1).max(100_000_000),
    branchIds: branchIdsSchema,
    features: z
      .array(z.string().trim().min(1).max(120))
      .max(20)
      .refine(uniqueArray, 'features must not contain duplicates')
      .optional(),
    displayOrder: z.coerce.number().int().min(0).max(9_999).optional(),
  })
  .strict();

export const planUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    slug: slugSchema.optional(),
    description: z.string().trim().min(10).max(2_000).optional(),
    durationDays: z.coerce.number().int().min(1).max(3_650).optional(),
    pricePaise: z.coerce.number().int().min(1).max(100_000_000).optional(),
    branchIds: branchIdsSchema,
    features: z
      .array(z.string().trim().min(1).max(120))
      .max(20)
      .refine(uniqueArray, 'features must not contain duplicates')
      .optional(),
    displayOrder: z.coerce.number().int().min(0).max(9_999).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });

export const planListQuerySchema = z
  .object({
    page: pageSchema,
    limit: limitSchema,
    search: searchSchema,
    branchId: objectIdSchema.optional(),
  })
  .strict();

export const planAdminListQuerySchema = z
  .object({
    page: pageSchema,
    limit: limitSchema,
    search: searchSchema,
    isActive: activeFilterSchema.optional(),
    branchId: objectIdSchema.optional(),
  })
  .strict();

export type BranchCreateInput = z.infer<typeof branchCreateSchema>;
export type BranchUpdateInput = z.infer<typeof branchUpdateSchema>;
export type BranchListQuery = z.infer<typeof branchListQuerySchema>;
export type BranchAdminListQuery = z.infer<typeof branchAdminListQuerySchema>;
export type TrainerCreateInput = z.infer<typeof trainerCreateSchema>;
export type TrainerUpdateInput = z.infer<typeof trainerUpdateSchema>;
export type TrainerAdminListQuery = z.infer<typeof trainerAdminListQuerySchema>;
export type PlanCreateInput = z.infer<typeof planCreateSchema>;
export type PlanUpdateInput = z.infer<typeof planUpdateSchema>;
export type PlanListQuery = z.infer<typeof planListQuerySchema>;
export type PlanAdminListQuery = z.infer<typeof planAdminListQuerySchema>;
