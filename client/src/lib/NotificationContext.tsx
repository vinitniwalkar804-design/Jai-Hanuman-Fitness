import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from './AuthContext';
import { getErrorMessage } from './errors';
import {
  notificationsApi,
  type NotificationListResult,
  type NotificationsApi,
  type NotificationView,
} from './notifications';
import { getChatSocket, type ChatSocketClient } from './socket';

export type NotificationConnectionState = 'connecting' | 'connected' | 'disconnected' | 'offline';

export interface NotificationContextValue {
  enabled: boolean;
  notifications: NotificationView[];
  unreadCount: number;
  loading: boolean;
  error: string | null;
  page: number;
  totalPages: number;
  hasMore: boolean;
  unreadOnly: boolean;
  connectionState: NotificationConnectionState;
  socketNotice: string | null;
  clearSocketNotice: () => void;
  reconnect: () => void;
  setUnreadOnly: (value: boolean) => void;
  reload: () => void;
  loadMore: () => void;
  refreshUnreadCount: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

interface NotificationProviderProps {
  children: ReactNode;
  api?: NotificationsApi;
  socketClient?: ChatSocketClient;
}

export function NotificationProvider({
  children,
  api = notificationsApi,
  socketClient = getChatSocket(),
}: NotificationProviderProps) {
  const { user, status } = useAuth();
  const enabled =
    status === 'authenticated' && (user?.role === 'member' || user?.role === 'trainer');

  const [notifications, setNotifications] = useState<NotificationView[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [unreadOnly, setUnreadOnlyState] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [socketFailed, setSocketFailed] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const [socketNotice, setSocketNotice] = useState<string | null>(null);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);

    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);

    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  const applyResult = useCallback((result: NotificationListResult, targetPage: number) => {
    setNotifications((previous) => {
      if (targetPage > 1) {
        const ids = new Set(result.items.map((item) => item.id));
        return [...previous.filter((item) => !ids.has(item.id)), ...result.items];
      }

      return result.items;
    });
    setPage(result.pagination.page ?? targetPage);
    setTotalPages(result.pagination.totalPages ?? 1);
  }, []);

  const loadNotifications = useCallback(
    async (targetPage = 1, onlyUnread = false) => {
      setLoading(true);
      setError(null);

      try {
        const result = await api.listNotifications({
          page: targetPage,
          limit: 20,
          unreadOnly: onlyUnread,
        });
        applyResult(result, targetPage);
      } catch (caught) {
        setError(getErrorMessage(caught, 'Your notifications could not be loaded.'));
      } finally {
        setLoading(false);
      }
    },
    [api, applyResult],
  );

  const refreshUnreadCount = useCallback(async () => {
    try {
      setUnreadCount(await api.getUnreadCount());
    } catch {
      return;
    }
  }, [api]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    queueMicrotask(() => {
      void loadNotifications(1, false);
      void refreshUnreadCount();
    });
  }, [enabled, loadNotifications, refreshUnreadCount]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const unsubscribers = [
      socketClient.on('connect', () => {
        socketClient.refreshAuth();
        setSocketFailed(false);
        setSocketConnected(true);
      }),
      socketClient.on('connect_error', () => {
        setSocketConnected(false);
        setSocketFailed(true);
        setSocketNotice(
          'Live notifications could not be connected. You can retry from the page controls.',
        );
      }),
      socketClient.on('disconnect', () => setSocketConnected(false)),
      socketClient.on('notification:new', (notification) => {
        setNotifications((previous) =>
          previous.some((item) => item.id === notification.id)
            ? previous
            : [notification, ...previous],
        );
      }),
      socketClient.on('notification:unread-count', (event) => setUnreadCount(event.count)),
      socketClient.on('socket:error', (event) => setSocketNotice(event.message)),
    ];

    socketClient.connect();
    if (socketClient.isConnected()) {
      queueMicrotask(() => {
        setSocketConnected(true);
      });
    }

    return () => {
      for (const unsubscribe of unsubscribers) {
        unsubscribe();
      }

      socketClient.disconnect();
      setSocketConnected(false);
    };
  }, [enabled, socketClient]);

  const setUnreadOnly = useCallback(
    (value: boolean) => {
      setUnreadOnlyState(value);
      void loadNotifications(1, value);
    },
    [loadNotifications],
  );

  const reload = useCallback(() => {
    void loadNotifications(1, unreadOnly);
    void refreshUnreadCount();
  }, [loadNotifications, refreshUnreadCount, unreadOnly]);

  const loadMore = useCallback(() => {
    if (!loading && page < totalPages) {
      void loadNotifications(page + 1, unreadOnly);
    }
  }, [loading, loadNotifications, page, totalPages, unreadOnly]);

  const markRead = useCallback(
    async (id: string) => {
      try {
        const updated = await api.markNotificationRead(id);
        setNotifications((previous) => previous.map((item) => (item.id === id ? updated : item)));
        setUnreadCount((previous) => Math.max(0, previous - 1));
      } catch {
        return;
      }
    },
    [api],
  );

  const markAllRead = useCallback(async () => {
    try {
      await api.markAllNotificationsRead();
      setNotifications((previous) =>
        previous.map((item) => ({
          ...item,
          isRead: true,
          readAt: item.readAt ?? new Date().toISOString(),
        })),
      );
      setUnreadCount(0);
    } catch {
      return;
    }
  }, [api]);

  const clearSocketNotice = useCallback(() => setSocketNotice(null), []);
  const reconnect = useCallback(() => {
    setSocketFailed(false);
    socketClient.reconnect();
  }, [socketClient]);

  const connectionState: NotificationConnectionState = !online
    ? 'offline'
    : socketFailed
      ? 'disconnected'
      : socketConnected
        ? 'connected'
        : 'connecting';

  const value = useMemo<NotificationContextValue>(
    () => ({
      enabled,
      notifications,
      unreadCount,
      loading,
      error,
      page,
      totalPages,
      hasMore: page < totalPages,
      unreadOnly,
      connectionState,
      socketNotice,
      clearSocketNotice,
      reconnect,
      setUnreadOnly,
      reload,
      loadMore,
      refreshUnreadCount,
      markRead,
      markAllRead,
    }),
    [
      enabled,
      notifications,
      unreadCount,
      loading,
      error,
      page,
      totalPages,
      unreadOnly,
      connectionState,
      socketNotice,
      clearSocketNotice,
      reconnect,
      setUnreadOnly,
      reload,
      loadMore,
      refreshUnreadCount,
      markRead,
      markAllRead,
    ],
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

export function useNotifications(): NotificationContextValue {
  const value = useContext(NotificationContext);

  if (!value) {
    throw new Error('useNotifications must be used inside NotificationProvider');
  }

  return value;
}
