import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { chatMessageRateLimiter } from '../middleware/rateLimit.middleware.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.middleware.js';
import {
  createOrGetConversation,
  getConversation,
  listConversations,
  listMessages,
  markConversationRead,
  sendMessage,
} from '../services/chat.service.js';
import { getRequestMeta } from '../utils/request.js';
import {
  conversationCreateSchema,
  conversationIdParamsSchema,
  conversationListQuerySchema,
  messageListQuerySchema,
  messageReadSchema,
  messageSendSchema,
  type ConversationCreateInput,
  type ConversationListQuery,
  type MessageListQuery,
  type MessageReadInput,
  type MessageSendInput,
} from '../validators/chat.validator.js';

export const chatRouter = Router();

chatRouter.use(authenticate, authorize('member', 'trainer'));

chatRouter.get('/conversations', validateQuery(conversationListQuerySchema), async (req, res) => {
  const result = await listConversations(req.auth!, req.validatedQuery as ConversationListQuery);
  res.json({ success: true, data: result });
});

chatRouter.post('/conversations', validateBody(conversationCreateSchema), async (req, res) => {
  const conversation = await createOrGetConversation(
    req.body as ConversationCreateInput,
    req.auth!,
    getRequestMeta(req),
  );
  res.status(201).json({ success: true, data: { conversation } });
});

chatRouter.get(
  '/conversations/:id',
  validateParams(conversationIdParamsSchema),
  async (req, res) => {
    const conversation = await getConversation(
      (req.validatedParams as { id: string }).id,
      req.auth!,
    );
    res.json({ success: true, data: { conversation } });
  },
);

chatRouter.get(
  '/conversations/:id/messages',
  validateParams(conversationIdParamsSchema),
  validateQuery(messageListQuerySchema),
  async (req, res) => {
    const result = await listMessages(
      (req.validatedParams as { id: string }).id,
      req.auth!,
      req.validatedQuery as MessageListQuery,
    );
    res.json({ success: true, data: result });
  },
);

chatRouter.post(
  '/conversations/:id/messages',
  chatMessageRateLimiter,
  validateParams(conversationIdParamsSchema),
  validateBody(messageSendSchema),
  async (req, res) => {
    const message = await sendMessage(
      (req.validatedParams as { id: string }).id,
      req.body as MessageSendInput,
      req.auth!,
      getRequestMeta(req),
    );
    res.status(201).json({ success: true, data: { message } });
  },
);

chatRouter.post(
  '/conversations/:id/read',
  validateParams(conversationIdParamsSchema),
  validateBody(messageReadSchema),
  async (req, res) => {
    const result = await markConversationRead(
      (req.validatedParams as { id: string }).id,
      req.body as MessageReadInput,
      req.auth!,
      getRequestMeta(req),
    );
    res.json({ success: true, data: result });
  },
);

export const chatRoutes = chatRouter;
