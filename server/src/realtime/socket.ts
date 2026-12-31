import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { allowedOrigins, env } from '../config/env.js';
import {
  consumeChatEventLimit,
  consumeChatMessageLimit,
  consumeChatTypingLimit,
} from '../middleware/rateLimit.middleware.js';
import { UserModel, type UserRole } from '../models/index.js';
import {
  onConversationUnreadCount,
  onConversationUpdated,
  onMessageRead,
  onNewMessage,
  type MessageReadPayload,
  type RoomConversationView,
} from '../realtime/chatEvents.js';
import { onNotification, onUnreadCount } from '../realtime/notificationEvents.js';
import {
  getConversationParticipantUserIds,
  markConversationRead,
  sendMessage,
} from '../services/chat.service.js';
import type { MessageView, NotificationView } from '../serializers/chat.serializer.js';
import { AccessTokenVerificationError, verifyAccessToken } from '../utils/tokens.js';
import {
  joinConversationSchema,
  socketMessageReadSchema,
  socketMessageSendSchema,
  typingSchema,
} from '../validators/chat.validator.js';

interface RealtimeAuth {
  userId: string;
  role: UserRole;
  issuedAt: number;
  expiresAt: number;
}

interface RealtimeSocketData {
  auth?: RealtimeAuth;
  conversationIds: Set<string>;
  typingTimers: Map<string, NodeJS.Timeout>;
}

interface AckResponse {
  ok: boolean;
  code?: string;
  messageId?: string;
}

interface ClientToServerEvents {
  'conversation:join': (payload: unknown, ack?: (response: AckResponse) => void) => void;
  'conversation:leave': (payload: unknown, ack?: (response: AckResponse) => void) => void;
  'message:send': (payload: unknown, ack?: (response: AckResponse) => void) => void;
  'message:read': (payload: unknown, ack?: (response: AckResponse) => void) => void;
  'typing:start': (payload: unknown, ack?: (response: AckResponse) => void) => void;
  'typing:stop': (payload: unknown, ack?: (response: AckResponse) => void) => void;
}

interface ServerToClientEvents {
  'conversation:joined': (payload: { conversationId: string }) => void;
  'conversation:updated': (conversation: RoomConversationView) => void;
  'conversation:unread-count': (payload: { conversationId: string; count: number }) => void;
  'message:new': (message: MessageView) => void;
  'message:read': (payload: MessageReadPayload) => void;
  'notification:new': (notification: NotificationView) => void;
  'notification:unread-count': (payload: { count: number }) => void;
  'presence:update': (payload: {
    conversationId: string;
    userId: string;
    isOnline: boolean;
  }) => void;
  'typing:update': (payload: { conversationId: string; userId: string; isTyping: boolean }) => void;
  'socket:error': (payload: { code: string; message: string }) => void;
}

type InterServerEvents = Record<string, never>;

type AppSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  RealtimeSocketData
>;

function userRoom(userId: string): string {
  return `user:${userId}`;
}

function conversationRoom(conversationId: string): string {
  return `conversation:${conversationId}`;
}

function errorDetails(error: unknown): { code: string; message: string } {
  if (typeof error === 'object' && error !== null) {
    const code = (error as { code?: unknown }).code;
    const message = (error as { message?: unknown }).message;
    return {
      code: typeof code === 'string' ? code : 'SOCKET_ERROR',
      message: typeof message === 'string' ? message : 'The request could not be completed.',
    };
  }
  return { code: 'SOCKET_ERROR', message: 'The request could not be completed.' };
}

function extractToken(socket: AppSocket): string | undefined {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim().length > 0) {
    return authToken.trim();
  }
  const header = socket.handshake.headers.authorization;
  return /^Bearer\s+(.+)$/i.exec(header ?? '')?.[1]?.trim() || undefined;
}

async function authenticateSocket(socket: AppSocket, next: (error?: Error) => void) {
  try {
    const token = extractToken(socket);
    if (!token) {
      next(new Error('AUTH_REQUIRED'));
      return;
    }
    const payload = verifyAccessToken(token);
    const user = await UserModel.findById(payload.sub);
    if (!user || !user.isActive) {
      next(new Error('TOKEN_INVALID'));
      return;
    }
    if (user.passwordChangedAt && payload.iat * 1_000 + 1_000 < user.passwordChangedAt.getTime()) {
      next(new Error('TOKEN_INVALID'));
      return;
    }
    socket.data.auth = {
      userId: user._id.toString(),
      role: user.role,
      issuedAt: payload.iat,
      expiresAt: payload.exp * 1_000,
    };
    next();
  } catch (error) {
    next(
      error instanceof AccessTokenVerificationError
        ? new Error(error.code)
        : new Error('TOKEN_INVALID'),
    );
  }
}

/**
 * Revalidates the cached handshake identity before every sensitive operation.
 *
 * Socket.IO authenticates once at handshake, so a long-lived connection would otherwise keep
 * working after its token expires, its account is disabled, or its role changes.
 */
async function requireLiveParticipant(socket: AppSocket): Promise<RealtimeAuth> {
  const auth = socket.data.auth;
  if (!auth) {
    throw { code: 'AUTH_REQUIRED', message: 'Authentication is required.' };
  }
  if (Date.now() >= auth.expiresAt) {
    throw { code: 'TOKEN_EXPIRED', message: 'Your session has expired. Please sign in again.' };
  }

  const user = await UserModel.findById(auth.userId).select('role isActive passwordChangedAt');
  if (!user || !user.isActive) {
    throw { code: 'ACCOUNT_DISABLED', message: 'This account is no longer active.' };
  }
  if (user.passwordChangedAt && auth.issuedAt * 1_000 + 1_000 < user.passwordChangedAt.getTime()) {
    throw { code: 'TOKEN_INVALID', message: 'Your session is no longer valid.' };
  }
  if (user.role !== auth.role || (user.role !== 'member' && user.role !== 'trainer')) {
    throw { code: 'FORBIDDEN', message: 'Only members and trainers may use chat.' };
  }

  return { ...auth, role: user.role };
}

function reportError(
  socket: AppSocket,
  error: unknown,
  ack?: (response: AckResponse) => void,
  disconnect = false,
) {
  const details = errorDetails(error);
  socket.emit('socket:error', details);
  ack?.({ ok: false, code: details.code });
  if (disconnect) {
    socket.disconnect(true);
  }
}

function isSessionError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    ['AUTH_REQUIRED', 'TOKEN_EXPIRED', 'TOKEN_INVALID', 'ACCOUNT_DISABLED', 'FORBIDDEN'].includes(
      String((error as { code?: unknown }).code),
    )
  );
}

export function createRealtimeServer(httpServer: HttpServer) {
  const io = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    RealtimeSocketData
  >(httpServer, {
    path: env.SOCKET_PATH,
    cors: {
      origin: allowedOrigins,
      credentials: true,
    },
  });

  io.use(authenticateSocket);

  const onlineUsers = new Map<string, Set<string>>();

  function isOnline(userId: string): boolean {
    return (onlineUsers.get(userId)?.size ?? 0) > 0;
  }

  function emitConversationPresence(conversationId: string, userId: string, online: boolean): void {
    io.to(conversationRoom(conversationId)).emit('presence:update', {
      conversationId,
      userId,
      isOnline: online,
    });
  }

  function clearTypingTimer(socket: AppSocket, conversationId: string): void {
    const timer = socket.data.typingTimers.get(conversationId);
    if (timer) {
      clearTimeout(timer);
      socket.data.typingTimers.delete(conversationId);
    }
  }

  const unsubscribers = [
    onNewMessage((message) => {
      io.to(conversationRoom(message.conversationId)).emit('message:new', message);
    }),
    onMessageRead((payload) => {
      io.to(conversationRoom(payload.conversationId)).emit('message:read', payload);
    }),
    onConversationUpdated((conversation) => {
      io.to(conversationRoom(conversation.id)).emit('conversation:updated', conversation);
    }),
    onConversationUnreadCount(({ userId, conversationId, count }) => {
      io.to(userRoom(userId)).emit('conversation:unread-count', { conversationId, count });
    }),
    onNotification(({ userId, notification }) => {
      io.to(userRoom(userId)).emit('notification:new', notification);
    }),
    onUnreadCount(({ userId, count }) => {
      io.to(userRoom(userId)).emit('notification:unread-count', { count });
    }),
  ];

  io.on('connection', (socket) => {
    const auth = socket.data.auth!;
    socket.data.conversationIds = new Set();
    socket.data.typingTimers = new Map();
    socket.join(userRoom(auth.userId));

    const sockets = onlineUsers.get(auth.userId) ?? new Set<string>();
    sockets.add(socket.id);
    onlineUsers.set(auth.userId, sockets);

    function emitTyping(conversationId: string, userId: string, isTyping: boolean): void {
      socket.to(conversationRoom(conversationId)).emit('typing:update', {
        conversationId,
        userId,
        isTyping,
      });
    }

    socket.on('conversation:join', async (payload, ack) => {
      try {
        const liveAuth = await requireLiveParticipant(socket);
        if (!consumeChatEventLimit(liveAuth.userId, 'join')) {
          throw { code: 'RATE_LIMITED', message: 'Too many room requests. Please wait.' };
        }
        const parsed = joinConversationSchema.parse(payload);
        const participants = await getConversationParticipantUserIds(
          parsed.conversationId,
          liveAuth,
        );
        await socket.join(conversationRoom(parsed.conversationId));
        socket.data.conversationIds.add(parsed.conversationId);
        socket.emit('conversation:joined', { conversationId: parsed.conversationId });
        emitConversationPresence(
          parsed.conversationId,
          participants.selfUserId,
          isOnline(participants.selfUserId),
        );
        emitConversationPresence(
          parsed.conversationId,
          participants.counterpartUserId,
          isOnline(participants.counterpartUserId),
        );
        ack?.({ ok: true });
      } catch (error) {
        reportError(socket, error, ack, isSessionError(error));
      }
    });

    socket.on('conversation:leave', async (payload, ack) => {
      try {
        const liveAuth = await requireLiveParticipant(socket);
        if (!consumeChatEventLimit(liveAuth.userId, 'join')) {
          throw { code: 'RATE_LIMITED', message: 'Too many room requests. Please wait.' };
        }
        const parsed = joinConversationSchema.parse(payload);
        await getConversationParticipantUserIds(parsed.conversationId, liveAuth);
        clearTypingTimer(socket, parsed.conversationId);
        socket.leave(conversationRoom(parsed.conversationId));
        socket.data.conversationIds.delete(parsed.conversationId);
        emitTyping(parsed.conversationId, liveAuth.userId, false);
        ack?.({ ok: true });
      } catch (error) {
        reportError(socket, error, ack, isSessionError(error));
      }
    });

    socket.on('message:send', async (payload, ack) => {
      try {
        const liveAuth = await requireLiveParticipant(socket);
        const parsed = socketMessageSendSchema.parse(payload);
        if (!consumeChatMessageLimit(liveAuth.userId)) {
          throw { code: 'RATE_LIMITED', message: 'Too many messages. Please wait and try again.' };
        }
        const message = await sendMessage(
          parsed.conversationId,
          { body: parsed.body, clientMessageId: parsed.clientMessageId },
          liveAuth,
          { requestId: socket.id },
        );
        ack?.({ ok: true, messageId: message.id });
      } catch (error) {
        reportError(socket, error, ack, isSessionError(error));
      }
    });

    socket.on('message:read', async (payload, ack) => {
      try {
        const liveAuth = await requireLiveParticipant(socket);
        if (!consumeChatEventLimit(liveAuth.userId, 'read')) {
          throw { code: 'RATE_LIMITED', message: 'Too many read requests. Please wait.' };
        }
        const parsed = socketMessageReadSchema.parse(payload);
        await markConversationRead(
          parsed.conversationId,
          { messageId: parsed.messageId },
          liveAuth,
          {
            requestId: socket.id,
          },
        );
        ack?.({ ok: true });
      } catch (error) {
        reportError(socket, error, ack, isSessionError(error));
      }
    });

    socket.on('typing:start', async (payload, ack) => {
      try {
        const liveAuth = await requireLiveParticipant(socket);
        const parsed = typingSchema.parse(payload);
        if (!consumeChatTypingLimit(liveAuth.userId)) {
          throw { code: 'RATE_LIMITED', message: 'Too many typing events. Please wait.' };
        }
        await getConversationParticipantUserIds(parsed.conversationId, liveAuth, {
          requireActive: true,
        });
        clearTypingTimer(socket, parsed.conversationId);
        emitTyping(parsed.conversationId, liveAuth.userId, true);
        const timer = setTimeout(() => {
          emitTyping(parsed.conversationId, liveAuth.userId, false);
          socket.data.typingTimers.delete(parsed.conversationId);
        }, 5_000);
        socket.data.typingTimers.set(parsed.conversationId, timer);
        ack?.({ ok: true });
      } catch (error) {
        reportError(socket, error, ack, isSessionError(error));
      }
    });

    socket.on('typing:stop', async (payload, ack) => {
      try {
        const liveAuth = await requireLiveParticipant(socket);
        const parsed = typingSchema.parse(payload);
        if (!consumeChatTypingLimit(liveAuth.userId)) {
          throw { code: 'RATE_LIMITED', message: 'Too many typing events. Please wait.' };
        }
        await getConversationParticipantUserIds(parsed.conversationId, liveAuth, {
          requireActive: true,
        });
        clearTypingTimer(socket, parsed.conversationId);
        emitTyping(parsed.conversationId, liveAuth.userId, false);
        ack?.({ ok: true });
      } catch (error) {
        reportError(socket, error, ack, isSessionError(error));
      }
    });

    socket.on('disconnect', () => {
      const sockets = onlineUsers.get(auth.userId);
      sockets?.delete(socket.id);
      if (sockets?.size === 0) {
        onlineUsers.delete(auth.userId);
      }

      for (const conversationId of socket.data.conversationIds) {
        clearTypingTimer(socket, conversationId);
        emitTyping(conversationId, auth.userId, false);
        emitConversationPresence(conversationId, auth.userId, isOnline(auth.userId));
      }
    });
  });

  return {
    io,
    close(callback?: (error?: Error) => void): void {
      for (const unsubscribe of unsubscribers) {
        unsubscribe();
      }
      io.close(callback);
    },
  };
}
