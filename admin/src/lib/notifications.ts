import { apiClient } from './apiClient';
import { adminAuthApi } from './auth';

export type NotificationCategory = string;
export type NotificationType = string;

export interface NotificationView {
  id: string;
  type: NotificationType;
  category: NotificationCategory;
  title: string;
  body: string;
  actionUrl: string | null;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface NotificationListResult {
  items: NotificationView[];
  pagination: NotificationPagination;
}

export interface NotificationListParams {
  page?: number;
  limit?: number;
  unreadOnly?: boolean;
}

export interface UnreadNotificationCount {
  count: number;
}

export interface MarkAllReadResult {
  modified: number;
}

const CHAT_ROUTE_PATTERN = /(^|\/)(chat|chats|messages|conversations|inbox)(\/|$)/i;
const CHAT_ENTITIES = new Set(['conversation', 'conversationmessage', 'message', 'messages']);

export function isAdminNotification(notification: NotificationView): boolean {
  if (notification.category === 'chat' || notification.type.startsWith('chat.')) {
    return false;
  }

  if (CHAT_ENTITIES.has(notification.entityType.toLowerCase())) {
    return false;
  }

  return !notification.actionUrl || !CHAT_ROUTE_PATTERN.test(notification.actionUrl);
}

function queryString(params: NotificationListParams): string {
  const search = new URLSearchParams();

  if (params.page !== undefined) {
    search.set('page', String(params.page));
  }

  if (params.limit !== undefined) {
    search.set('limit', String(params.limit));
  }

  if (params.unreadOnly) {
    search.set('unreadOnly', 'true');
  }

  const value = search.toString();
  return value ? `?${value}` : '';
}

export function getUnreadNotificationCount(): Promise<UnreadNotificationCount> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.get<UnreadNotificationCount>('/notifications/unread-count', { headers }),
  );
}

export async function listNotifications(
  params: NotificationListParams = {},
): Promise<NotificationListResult> {
  const result = await adminAuthApi.withAuth((headers) =>
    apiClient.get<NotificationListResult>(`/notifications${queryString(params)}`, { headers }),
  );

  return { ...result, items: result.items.filter(isAdminNotification) };
}

export function markNotificationRead(id: string): Promise<{ notification: NotificationView }> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.patch<{ notification: NotificationView }>(`/notifications/${id}/read`, undefined, {
      headers,
    }),
  );
}

export function markAllNotificationsRead(): Promise<MarkAllReadResult> {
  return adminAuthApi.withAuth((headers) =>
    apiClient.patch<MarkAllReadResult>('/notifications/read-all', undefined, { headers }),
  );
}
