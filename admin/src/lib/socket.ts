import { io, type Socket } from 'socket.io-client';
import { adminAuthApi } from './auth';
import { env } from './env';
import type { NotificationView } from './notifications';

export interface SocketErrorMessage {
  code: string;
  message: string;
}

export interface AdminNotificationSocketEvents {
  'notification:new': (notification: NotificationView) => void;
  'notification:unread-count': (payload: { count: number }) => void;
  'socket:error': (payload: SocketErrorMessage) => void;
}

export type AdminNotificationSocket = Socket<AdminNotificationSocketEvents>;

export function createAdminNotificationSocket(): AdminNotificationSocket | null {
  const token = adminAuthApi.getAccessToken();

  if (!env.socketUrl || !token) {
    return null;
  }

  const socket = io(env.socketUrl, {
    path: env.socketPath,
    auth: { token },
    withCredentials: true,
  }) as AdminNotificationSocket;

  const refreshAuthToken = () => {
    socket.auth = { token: adminAuthApi.getAccessToken() ?? '' };
  };

  socket.on('connect', refreshAuthToken);
  socket.io.on('reconnect_attempt', refreshAuthToken);

  return socket;
}
