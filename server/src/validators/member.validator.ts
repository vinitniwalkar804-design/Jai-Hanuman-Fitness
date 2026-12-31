import { z } from 'zod';
import { MEMBER_GENDERS, MEMBER_GOALS, MEMBER_STATUSES } from '../models/member.model.js';

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

const objectIdSchema = z.string().trim().regex(OBJECT_ID_PATTERN, 'Invalid identifier');

const pageSchema = z.coerce.number().int().min(1).default(1);
const limitSchema = z.coerce.number().int().min(1).max(100).default(20);
const searchSchema = z.string().trim().min(1).max(100).optional();

const memberCodeSchema = z
  .string()
  .trim()
  .min(3)
  .max(32)
  .regex(/^[a-z0-9-]+$/i, 'memberCode can contain letters, numbers and hyphens only')
  .transform((value) => value.toUpperCase());

const dateOfBirthSchema = z.coerce
  .date()
  .refine((value) => value.getTime() <= Date.now(), 'dateOfBirth cannot be in the future');

const nullableDateOfBirthSchema = z.union([z.null(), dateOfBirthSchema]);

const heightSchema = z.coerce
  .number()
  .min(30, 'heightCm must be at least 30')
  .max(300, 'heightCm must be at most 300');

const weightSchema = z.coerce
  .number()
  .min(20, 'weightKg must be at least 20')
  .max(500, 'weightKg must be at most 500');

const nullableHeightSchema = z.union([z.null(), heightSchema]);
const nullableWeightSchema = z.union([z.null(), weightSchema]);

const emergencyContactSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    relationship: z.string().trim().min(1).max(60).optional(),
    phone: z.string().trim().min(3).max(24).optional(),
  })
  .strict();

const memberProfileFields = {
  memberCode: memberCodeSchema.optional(),
  branchId: objectIdSchema,
  joiningDate: z.coerce.date().optional(),
  dateOfBirth: dateOfBirthSchema.optional(),
  gender: z.enum(MEMBER_GENDERS).optional(),
  heightCm: heightSchema.optional(),
  weightKg: weightSchema.optional(),
  goal: z.enum(MEMBER_GOALS).optional(),
  bloodGroup: z.string().trim().min(1).max(8).optional(),
  emergencyContact: emergencyContactSchema.optional(),
  medicalNotes: z.string().trim().max(2_000).optional(),
};

export const memberCreateSchema = z
  .object({
    userId: objectIdSchema,
    status: z.enum(MEMBER_STATUSES).optional(),
    ...memberProfileFields,
  })
  .strict();

export const memberUpdateSchema = z
  .object({
    memberCode: memberCodeSchema.optional(),
    branchId: objectIdSchema.optional(),
    joiningDate: z.coerce.date().optional(),
    dateOfBirth: nullableDateOfBirthSchema.optional(),
    gender: z.enum(MEMBER_GENDERS).nullable().optional(),
    heightCm: nullableHeightSchema.optional(),
    weightKg: nullableWeightSchema.optional(),
    goal: z.enum(MEMBER_GOALS).nullable().optional(),
    bloodGroup: z.string().trim().min(1).max(8).nullable().optional(),
    emergencyContact: emergencyContactSchema.nullable().optional(),
    medicalNotes: z.string().trim().max(2_000).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });

export const memberStatusUpdateSchema = z.object({ status: z.enum(MEMBER_STATUSES) }).strict();

export const memberAdminListQuerySchema = z
  .object({
    page: pageSchema,
    limit: limitSchema,
    search: searchSchema,
    status: z.enum(MEMBER_STATUSES).optional(),
    branchId: objectIdSchema.optional(),
  })
  .strict();

export type MemberCreateInput = z.infer<typeof memberCreateSchema>;
export type MemberUpdateInput = z.infer<typeof memberUpdateSchema>;
export type MemberAdminListQuery = z.infer<typeof memberAdminListQuerySchema>;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];
