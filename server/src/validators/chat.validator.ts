import { z } from 'zod';

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const CLIENT_MESSAGE_ID_PATTERN = /^[A-Za-z0-9._:-]{1,100}$/;

const objectIdSchema = z.string().trim().regex(OBJECT_ID_PATTERN, 'Invalid identifier');
const pageSchema = z.coerce.number().int().min(1).default(1);
const limitSchema = z.coerce.number().int().min(1).max(100).default(20);

export const conversationIdParamsSchema = z.object({ id: objectIdSchema }).strict();

export const conversationCreateSchema = z
  .object({
    trainerId: objectIdSchema.optional(),
    memberId: objectIdSchema.optional(),
  })
  .strict()
  .refine((value) => Boolean(value.trainerId) !== Boolean(value.memberId), {
    message: 'Provide exactly one of trainerId or memberId',
    path: ['trainerId'],
  });

export const conversationListQuerySchema = z
  .object({
    page: pageSchema,
    limit: limitSchema,
    status: z.enum(['active', 'archived', 'all']).default('active'),
  })
  .strict();

export const messageListQuerySchema = z
  .object({
    page: pageSchema,
    limit: limitSchema,
  })
  .strict();

export const messageSendSchema = z
  .object({
    body: z.string().trim().min(1, 'Message cannot be empty').max(2_000, 'Message is too long'),
    clientMessageId: z
      .string()
      .trim()
      .regex(CLIENT_MESSAGE_ID_PATTERN, 'clientMessageId contains unsupported characters')
      .optional(),
  })
  .strict();

export const messageReadSchema = z
  .object({
    messageId: objectIdSchema.optional(),
  })
  .strict();

export const typingSchema = z.object({ conversationId: objectIdSchema }).strict();
export const joinConversationSchema = z.object({ conversationId: objectIdSchema }).strict();
export const socketMessageSendSchema = messageSendSchema
  .extend({ conversationId: objectIdSchema })
  .strict();
export const socketMessageReadSchema = messageReadSchema
  .extend({ conversationId: objectIdSchema })
  .strict();

export type ConversationCreateInput = z.infer<typeof conversationCreateSchema>;
export type ConversationListQuery = z.infer<typeof conversationListQuerySchema>;
export type MessageListQuery = z.infer<typeof messageListQuerySchema>;
export type MessageSendInput = z.infer<typeof messageSendSchema>;
export type MessageReadInput = z.infer<typeof messageReadSchema>;
