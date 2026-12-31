import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useAdminAuth } from './AdminAuthContext';
import { getErrorMessage } from './errors';
import {
  getUnreadNotificationCount,
  isAdminNotification,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationPagination,
  type NotificationView,
} from './notifications';
import { createAdminNotificationSocket, type SocketErrorMessage } from './socket';

export type NotificationConnectionState = 'connecting' | 'connected' | 'disconnected';

export interface NotificationQuery {
  page: number;
  limit: number;
  unreadOnly: boolean;
}

export interface NotificationContextValue {
  items: NotificationView[];
  pagination: NotificationPagination;
  unreadCount: number;
  loading: boolean;
  error: string | null;
  connectionState: NotificationConnectionState;
  socketError: string | null;
  query: NotificationQuery;
  setQuery: (query: NotificationQuery) => void;
  refresh: () => void;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<number>;
}

const defaultQuery: NotificationQuery = { page: 1, limit: 20, unreadOnly: false };
const emptyPagination: NotificationPagination = {
  page: 1,
  limit: 20,
  total: 0,
  totalPages: 0,
};

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { status } = useAdminAuth();
  const [query, setQueryState] = useState<NotificationQuery>(defaultQuery);
  const [items, setItems] = useState<NotificationView[]>([]);
  const [pagination, setPagination] = useState<NotificationPagination>(emptyPagination);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [connectionState, setConnectionState] =
    useState<NotificationConnectionState>('disconnected');
  const [socketError, setSocketError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setReloadKey((key) => key + 1);
  }, []);

  const setQuery = useCallback((next: NotificationQuery) => {
    setQueryState((current) =>
      current.page === next.page &&
      current.limit === next.limit &&
      current.unreadOnly === next.unreadOnly
        ? current
        : next,
    );
  }, []);

  useEffect(() => {
    if (status !== 'authenticated') {
      queueMicrotask(() => {
        setUnreadCount(0);
      });
      return;
    }

    let active = true;

    getUnreadNotificationCount()
      .then((result) => {
        if (active) {
          setUnreadCount(result.count);
        }
      })
      .catch(() => {
        if (active) {
          setUnreadCount(0);
        }
      });

    return () => {
      active = false;
    };
  }, [status, reloadKey]);

  useEffect(() => {
    if (status !== 'authenticated') {
      queueMicrotask(() => {
        setItems([]);
        setLoading(false);
        setError(null);
      });
      return;
    }

    let active = true;
    queueMicrotask(() => {
      setLoading(true);
      setError(null);
    });

    listNotifications(query)
      .then((result) => {
        if (!active) {
          return;
        }

        setItems(result.items);
        setPagination(result.pagination);
      })
      .catch((loadError) => {
        if (!active) {
          return;
        }

        setError(getErrorMessage(loadError, 'Notifications could not be loaded.'));
        setItems([]);
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [status, query, reloadKey]);

  useEffect(() => {
    if (status !== 'authenticated') {
      queueMicrotask(() => {
        setConnectionState('disconnected');
        setSocketError(null);
      });
      return;
    }

    const socket = createAdminNotificationSocket();

    if (!socket) {
      queueMicrotask(() => {
        setConnectionState('disconnected');
        setSocketError('Live notifications are unavailable until the socket is configured.');
      });
      return;
    }

    queueMicrotask(() => {
      setConnectionState('connecting');
      setSocketError(null);
    });

    const handleConnect = () => {
      setConnectionState('connected');
      setSocketError(null);
    };

    const handleDisconnect = () => {
      setConnectionState('disconnected');
    };

    const handleNotification = (notification: NotificationView) => {
      if (!isAdminNotification(notification)) {
        return;
      }

      setReloadKey((key) => key + 1);
    };

    const handleUnreadCount = (payload: { count: number }) => {
      setUnreadCount(payload.count);
    };

    const handleSocketError = (payload: SocketErrorMessage) => {
      setSocketError(payload.message);
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('notification:new', handleNotification);
    socket.on('notification:unread-count', handleUnreadCount);
    socket.on('socket:error', handleSocketError);

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('notification:new', handleNotification);
      socket.off('notification:unread-count', handleUnreadCount);
      socket.off('socket:error', handleSocketError);
      socket.disconnect();
      setConnectionState('disconnected');
    };
  }, [status]);

  const markRead = useCallback(
    async (id: string) => {
      const { notification } = await markNotificationRead(id);

      if (!isAdminNotification(notification)) {
        return;
      }

      setItems((current) =>
        current.map((item) => (item.id === notification.id ? notification : item)),
      );

      if (notification.isRead) {
        setUnreadCount((count) => Math.max(0, count - 1));
      }

      if (query.unreadOnly && notification.isRead) {
        setItems((current) => current.filter((item) => item.id !== notification.id));
      }

      setReloadKey((key) => key + 1);
    },
    [query.unreadOnly],
  );

  const markAllRead = useCallback(async () => {
    const result = await markAllNotificationsRead();

    setUnreadCount(0);

    if (query.unreadOnly) {
      setItems([]);
    } else {
      setItems((current) =>
        current.map((item) => ({
          ...item,
          isRead: true,
          readAt: item.readAt ?? new Date().toISOString(),
        })),
      );
    }

    setReloadKey((key) => key + 1);
    return result.modified;
  }, [query.unreadOnly]);

  const value = useMemo<NotificationContextValue>(
    () => ({
      items,
      pagination,
      unreadCount,
      loading,
      error,
      connectionState,
      socketError,
      query,
      setQuery,
      refresh,
      markRead,
      markAllRead,
    }),
    [
      items,
      pagination,
      unreadCount,
      loading,
      error,
      connectionState,
      socketError,
      query,
      setQuery,
      refresh,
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
