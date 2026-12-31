import { z } from 'zod';

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

const objectIdSchema = z.string().trim().regex(OBJECT_ID_PATTERN, 'Invalid identifier');
const pageSchema = z.coerce.number().int().min(1).default(1);
const limitSchema = z.coerce.number().int().min(1).max(100).default(20);

export const notificationIdParamsSchema = z.object({ id: objectIdSchema }).strict();

export const notificationListQuerySchema = z
  .object({
    page: pageSchema,
    limit: limitSchema,
    unreadOnly: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
  })
  .strict();

export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;
