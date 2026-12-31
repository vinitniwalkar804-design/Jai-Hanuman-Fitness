import type { NotificationView } from '../serializers/chat.serializer.js';

type NotificationListener = (payload: { userId: string; notification: NotificationView }) => void;
type UnreadCountListener = (payload: { userId: string; count: number }) => void;

const listeners = new Set<NotificationListener>();
const unreadCountListeners = new Set<UnreadCountListener>();

export function onNotification(listener: NotificationListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function publishNotification(payload: Parameters<NotificationListener>[0]): void {
  for (const listener of listeners) {
    try {
      listener(payload);
    } catch (error) {
      console.error(
        '[realtime] notification listener failed',
        error instanceof Error ? error.message : error,
      );
    }
  }
}

export function onUnreadCount(listener: UnreadCountListener): () => void {
  unreadCountListeners.add(listener);
  return () => unreadCountListeners.delete(listener);
}

export function publishUnreadCount(payload: { userId: string; count: number }): void {
  for (const listener of unreadCountListeners) {
    try {
      listener(payload);
    } catch (error) {
      console.error(
        '[realtime] unread-count listener failed',
        error instanceof Error ? error.message : error,
      );
    }
  }
}
