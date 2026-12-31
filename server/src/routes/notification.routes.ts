import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { validateParams, validateQuery } from '../middleware/validate.middleware.js';
import {
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notification.service.js';
import {
  notificationIdParamsSchema,
  notificationListQuerySchema,
  type NotificationListQuery,
} from '../validators/notification.validator.js';

export const notificationRouter = Router();

notificationRouter.use(authenticate);

notificationRouter.get('/unread-count', async (req, res) => {
  const count = await getUnreadNotificationCount(req.auth!);
  res.json({ success: true, data: { count } });
});

notificationRouter.get('/', validateQuery(notificationListQuerySchema), async (req, res) => {
  const result = await listNotifications(req.auth!, req.validatedQuery as NotificationListQuery);
  res.json({ success: true, data: result });
});

notificationRouter.patch('/read-all', async (req, res) => {
  const modified = await markAllNotificationsRead(req.auth!);
  res.json({ success: true, data: { modified } });
});

notificationRouter.patch(
  '/:id/read',
  validateParams(notificationIdParamsSchema),
  async (req, res) => {
    const notification = await markNotificationRead(
      (req.validatedParams as { id: string }).id,
      req.auth!,
    );
    res.json({ success: true, data: { notification } });
  },
);

export const notificationRoutes = notificationRouter;
