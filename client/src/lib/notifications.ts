import { ApiClient, apiClient } from './apiClient';
import { AuthApi, authApi } from './auth';

export interface NotificationView {
  id: string;
  type: string;
  category: 'chat' | 'training' | 'membership' | 'system';
  title: string;
  body: string;
  actionUrl: string | null;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown>;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationListResult {
  items: NotificationView[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

interface UnreadCountResult {
  count: number;
}

interface NotificationResult {
  notification: NotificationView;
}

interface ReadAllResult {
  modified: number;
}

export interface NotificationsApi {
  getUnreadCount(): Promise<number>;
  listNotifications(params?: {
    page?: number;
    limit?: number;
    unreadOnly?: boolean;
  }): Promise<NotificationListResult>;
  markNotificationRead(notificationId: string): Promise<NotificationView>;
  markAllRead(): Promise<number>;
  markAllNotificationsRead(): Promise<number>;
}

export class NotificationsApiClient implements NotificationsApi {
  private readonly auth: AuthApi;
  private readonly client: ApiClient;

  constructor(auth: AuthApi = authApi, client: ApiClient = apiClient) {
    this.auth = auth;
    this.client = client;
  }

  getUnreadCount(): Promise<number> {
    return this.auth
      .withAuth((headers) =>
        this.client.get<UnreadCountResult>('/notifications/unread-count', { headers }),
      )
      .then((result) => result.count);
  }

  listNotifications(
    params: { page?: number; limit?: number; unreadOnly?: boolean } = {},
  ): Promise<NotificationListResult> {
    const search = new URLSearchParams();
    if (params.page) search.set('page', String(params.page));
    if (params.limit) search.set('limit', String(params.limit));
    if (params.unreadOnly) search.set('unreadOnly', 'true');
    const query = search.toString();

    return this.auth.withAuth((headers) =>
      this.client.get<NotificationListResult>(`/notifications${query ? `?${query}` : ''}`, {
        headers,
      }),
    );
  }

  markNotificationRead(notificationId: string): Promise<NotificationView> {
    return this.auth
      .withAuth((headers) =>
        this.client.patch<NotificationResult>(
          `/notifications/${encodeURIComponent(notificationId)}/read`,
          undefined,
          { headers },
        ),
      )
      .then((result) => result.notification);
  }

  markAllRead(): Promise<number> {
    return this.auth
      .withAuth((headers) =>
        this.client.patch<ReadAllResult>('/notifications/read-all', undefined, { headers }),
      )
      .then((result) => result.modified);
  }

  markAllNotificationsRead(): Promise<number> {
    return this.markAllRead();
  }
}

export const notificationsApi: NotificationsApi = new NotificationsApiClient();
