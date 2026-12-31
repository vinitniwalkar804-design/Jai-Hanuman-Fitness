import { HttpError } from '../middleware/errorHandler.js';
import {
  NotificationModel,
  UserModel,
  type NotificationCategory,
  type NotificationDocument,
  type NotificationType,
} from '../models/index.js';
import { publishNotification, publishUnreadCount } from '../realtime/notificationEvents.js';
import {
  paginationView,
  serializeNotification,
  type NotificationView,
} from '../serializers/chat.serializer.js';
import { getMailService } from './mail/index.js';
import type { TrainingActor } from './trainingAccess.service.js';
import type { NotificationListQuery } from '../validators/notification.validator.js';

export interface NotifyUsersInput {
  userIds: string[];
  type: NotificationType;
  category: NotificationCategory;
  title: string;
  body: string;
  dedupeKey: string;
  entityType: string;
  entityId?: string;
  actionUrl?: string;
  metadata?: Record<string, unknown>;
  emailSubject?: string;
  emailText?: string;
}

function clip(value: string, length: number): string {
  return value.length > length ? value.slice(0, length) : value;
}

export async function notifyUsers(input: NotifyUsersInput): Promise<void> {
  const uniqueUserIds = [...new Set(input.userIds.filter((id) => id.length > 0))];

  for (const userId of uniqueUserIds) {
    try {
      const user = await UserModel.findById(userId).select('email fullName isActive');
      if (!user || !user.isActive) {
        continue;
      }

      const result = await NotificationModel.updateOne(
        { user: userId, dedupeKey: input.dedupeKey },
        {
          $setOnInsert: {
            user: userId,
            type: input.type,
            category: input.category,
            title: clip(input.title, 160),
            body: clip(input.body, 500),
            dedupeKey: input.dedupeKey,
            entityType: input.entityType,
            entityId: input.entityId ?? '',
            actionUrl: input.actionUrl ?? '',
            metadata: input.metadata ?? {},
            emailSent: false,
          },
        },
        { upsert: true },
      );

      if (result.upsertedCount === 0) {
        continue;
      }

      const notification = await NotificationModel.findOne({
        user: userId,
        dedupeKey: input.dedupeKey,
      });
      if (!notification) {
        continue;
      }

      const view = serializeNotification(notification);
      publishNotification({ userId, notification: view });
      await publishUnreadSnapshot(userId);

      if (user.email && input.emailSubject && input.emailText) {
        try {
          const receipt = await getMailService().send({
            to: user.email,
            subject: clip(input.emailSubject, 160),
            text: input.emailText,
          });
          if (receipt.accepted) {
            await NotificationModel.updateOne(
              { _id: notification._id },
              { emailSent: true, emailSentAt: new Date() },
            );
          }
        } catch (error) {
          console.error(
            '[notification] email delivery failed',
            error instanceof Error ? error.name : 'UnknownError',
          );
        }
      }
    } catch (error) {
      console.error(
        '[notification] dispatch failed',
        error instanceof Error ? error.name : 'UnknownError',
      );
    }
  }
}

async function getOwnedNotification(
  id: string,
  actor: TrainingActor,
): Promise<NotificationDocument> {
  const notification = await NotificationModel.findOne({ _id: id, user: actor.userId });
  if (!notification) {
    throw new HttpError(404, 'Notification not found.', 'NOTIFICATION_NOT_FOUND');
  }
  return notification;
}

export async function listNotifications(actor: TrainingActor, query: NotificationListQuery) {
  const filter: Record<string, unknown> = { user: actor.userId };
  if (query.unreadOnly) {
    filter.readAt = { $exists: false };
  }

  const [notifications, total] = await Promise.all([
    NotificationModel.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    NotificationModel.countDocuments(filter),
  ]);

  return {
    items: notifications.map((notification) => serializeNotification(notification)),
    pagination: paginationView(query.page, query.limit, total),
  };
}

export async function getUnreadNotificationCount(actor: TrainingActor): Promise<number> {
  return NotificationModel.countDocuments({ user: actor.userId, readAt: { $exists: false } });
}

export async function markNotificationRead(
  id: string,
  actor: TrainingActor,
): Promise<NotificationView> {
  const notification = await getOwnedNotification(id, actor);
  if (!notification.readAt) {
    notification.readAt = new Date();
    await notification.save();
  }
  const view = serializeNotification(notification);
  publishNotification({ userId: actor.userId, notification: view });
  await publishUnreadSnapshot(actor.userId);
  return view;
}

export async function markAllNotificationsRead(actor: TrainingActor): Promise<number> {
  const result = await NotificationModel.updateMany(
    { user: actor.userId, readAt: { $exists: false } },
    { $set: { readAt: new Date() } },
  );
  await publishUnreadSnapshot(actor.userId);
  return result.modifiedCount;
}

async function publishUnreadSnapshot(userId: string): Promise<void> {
  const count = await getUnreadNotificationCount({ userId, role: 'member' });
  publishUnreadCount({ userId, count });
}
