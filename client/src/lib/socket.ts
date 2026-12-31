import { io, type Socket } from 'socket.io-client';
import type { ConversationView, MessageView, SendMessageInput } from './chat';
import type { NotificationView } from './notifications';
import { authApi } from './auth';
import { env } from './env';

export type ChatSocketRole = 'member' | 'trainer';

export interface MessageReadEvent {
  conversationId: string;
  readerRole: ChatSocketRole;
  messageId?: string;
  readAt: string;
}

export interface PresenceUpdateEvent {
  conversationId: string;
  userId: string;
  isOnline: boolean;
}

export interface TypingUpdateEvent {
  conversationId: string;
  userId: string;
  isTyping: boolean;
}

export interface SocketErrorEvent {
  code: string;
  message: string;
}

export interface MarkReadSocketInput {
  conversationId: string;
  messageId?: string;
}

export interface ChatSocketEventMap {
  'message:new': MessageView;
  'message:read': MessageReadEvent;
  'conversation:updated': ConversationView;
  'conversation:unread-count': { conversationId: string; count: number };
  'notification:new': NotificationView;
  'notification:unread-count': { count: number };
  'presence:update': PresenceUpdateEvent;
  'typing:update': TypingUpdateEvent;
  'socket:error': SocketErrorEvent;
  connect: void;
  connect_error: string;
  disconnect: string;
}

export type ChatSocketEvent = keyof ChatSocketEventMap;

export interface ChatSocketEmitMap {
  'conversation:join': { conversationId: string };
  'conversation:leave': { conversationId: string };
  'message:send': SendMessageInput & { conversationId: string };
  'message:read': MarkReadSocketInput;
  'typing:start': { conversationId: string };
  'typing:stop': { conversationId: string };
}

export type ChatSocketEmitEvent = keyof ChatSocketEmitMap;

export interface ChatSocketClient {
  connect(): void;
  disconnect(): void;
  reconnect(): void;
  isConnected(): boolean;
  refreshAuth(): void;
  on<E extends ChatSocketEvent>(
    event: E,
    listener: (payload: ChatSocketEventMap[E]) => void,
  ): () => void;
  emit<E extends ChatSocketEmitEvent>(event: E, payload: ChatSocketEmitMap[E]): void;
  joinConversation(conversationId: string): void;
  leaveConversation(conversationId: string): void;
  sendMessage(input: SendMessageInput & { conversationId: string }): void;
  markRead(input: MarkReadSocketInput): void;
  startTyping(conversationId: string): void;
  stopTyping(conversationId: string): void;
}

export interface ChatSocketConfig {
  url?: string;
  path?: string;
  getToken?: () => string | null;
}

export function createChatSocket(config: ChatSocketConfig = {}): ChatSocketClient {
  const url = config.url ?? env.socketUrl;
  const path = config.path ?? env.socketPath;
  const getToken = config.getToken ?? (() => authApi.getAccessToken());

  const socket: Socket | null = url
    ? io(url, {
        path,
        auth: { token: getToken() },
        withCredentials: true,
        autoConnect: false,
      })
    : null;

  let connections = 0;

  if (socket) {
    const refreshAuth = () => {
      socket.auth = { token: getToken() };
    };

    socket.io.on('reconnect_attempt', refreshAuth);
    socket.on('connect', refreshAuth);
  }

  function connect(): void {
    if (!socket) {
      return;
    }

    connections += 1;
    socket.auth = { token: getToken() };

    if (!socket.connected) {
      socket.connect();
    }
  }

  function disconnect(): void {
    if (!socket) {
      return;
    }

    connections = Math.max(0, connections - 1);

    if (connections === 0 && socket.connected) {
      socket.disconnect();
    }
  }

  function reconnect(): void {
    if (!socket) {
      return;
    }

    socket.auth = { token: getToken() };
    if (!socket.connected) {
      socket.connect();
    }
  }

  function isConnected(): boolean {
    return socket?.connected ?? false;
  }

  function refreshAuth(): void {
    if (socket) {
      socket.auth = { token: getToken() };
    }
  }

  function on<E extends ChatSocketEvent>(
    event: E,
    listener: (payload: ChatSocketEventMap[E]) => void,
  ): () => void {
    if (!socket) {
      return () => undefined;
    }

    const wrapped = (payload: unknown) => {
      listener(payload as ChatSocketEventMap[E]);
    };

    socket.on(event as never, wrapped as never);

    return () => {
      socket.off(event as never, wrapped as never);
    };
  }

  function emit<E extends ChatSocketEmitEvent>(event: E, payload: ChatSocketEmitMap[E]): void {
    if (socket?.connected) {
      socket.emit(event, payload);
    }
  }

  return {
    connect,
    disconnect,
    reconnect,
    isConnected,
    refreshAuth,
    on,
    emit,
    joinConversation: (conversationId) => emit('conversation:join', { conversationId }),
    leaveConversation: (conversationId) => emit('conversation:leave', { conversationId }),
    sendMessage: (input) => emit('message:send', input),
    markRead: (input) => emit('message:read', input),
    startTyping: (conversationId) => emit('typing:start', { conversationId }),
    stopTyping: (conversationId) => emit('typing:stop', { conversationId }),
  };
}

let sharedSocket: ChatSocketClient | null = null;

export function getChatSocket(): ChatSocketClient {
  sharedSocket ??= createChatSocket();
  return sharedSocket;
}
