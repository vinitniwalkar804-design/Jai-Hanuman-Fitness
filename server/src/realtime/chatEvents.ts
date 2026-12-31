import type { MessageView, ConversationView } from '../serializers/chat.serializer.js';

export interface MessageReadPayload {
  conversationId: string;
  readerRole: 'member' | 'trainer';
  messageId?: string;
  readAt: string;
}

export interface ConversationUnreadPayload {
  userId: string;
  conversationId: string;
  count: number;
}

export type RoomConversationView = Omit<ConversationView, 'unreadCount'>;

type MessageListener = (message: MessageView) => void;
type ReadListener = (payload: MessageReadPayload) => void;
type ConversationListener = (conversation: RoomConversationView) => void;
type UnreadListener = (payload: ConversationUnreadPayload) => void;

const messageListeners = new Set<MessageListener>();
const readListeners = new Set<ReadListener>();
const conversationListeners = new Set<ConversationListener>();
const unreadListeners = new Set<UnreadListener>();

export function onNewMessage(listener: MessageListener): () => void {
  messageListeners.add(listener);
  return () => messageListeners.delete(listener);
}

export function onMessageRead(listener: ReadListener): () => void {
  readListeners.add(listener);
  return () => readListeners.delete(listener);
}

export function onConversationUpdated(listener: ConversationListener): () => void {
  conversationListeners.add(listener);
  return () => conversationListeners.delete(listener);
}

export function onConversationUnreadCount(listener: UnreadListener): () => void {
  unreadListeners.add(listener);
  return () => unreadListeners.delete(listener);
}

export function publishNewMessage(message: MessageView): void {
  for (const listener of messageListeners) {
    try {
      listener(message);
    } catch (error) {
      console.error(
        '[realtime] message listener failed',
        error instanceof Error ? error.message : error,
      );
    }
  }
}

export function publishMessageRead(payload: MessageReadPayload): void {
  for (const listener of readListeners) {
    try {
      listener(payload);
    } catch (error) {
      console.error(
        '[realtime] read listener failed',
        error instanceof Error ? error.message : error,
      );
    }
  }
}

export function publishConversationUpdated(conversation: RoomConversationView): void {
  for (const listener of conversationListeners) {
    try {
      listener(conversation);
    } catch (error) {
      console.error(
        '[realtime] conversation listener failed',
        error instanceof Error ? error.message : error,
      );
    }
  }
}

export function publishConversationUnreadCount(payload: ConversationUnreadPayload): void {
  for (const listener of unreadListeners) {
    try {
      listener(payload);
    } catch (error) {
      console.error(
        '[realtime] unread listener failed',
        error instanceof Error ? error.message : error,
      );
    }
  }
}
