import { z } from 'zod';

const objectId = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{24}$/, 'must be a valid ObjectId');

const idempotencyKey = z.string().trim().min(8).max(128);

export const createSubscriptionSchema = z.object({
  planId: objectId,
  branchId: objectId,
  idempotencyKey: idempotencyKey.optional(),
});

export const renewSubscriptionSchema = z.object({
  idempotencyKey: idempotencyKey.optional(),
});

export const cancelSubscriptionSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const adminUpdateSubscriptionSchema = z.object({
  status: z
    .enum(['pending_payment', 'active', 'expired', 'cancelled', 'paused', 'refunded'])
    .optional(),
  notes: z.string().trim().max(2000).optional(),
  autoRenew: z.boolean().optional(),
});

export const subscriptionIdParamSchema = z.object({
  id: objectId,
});
