import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  chatApi,
  type ChatApi,
  type ChatRole,
  type ConversationView,
  type CreateConversationInput,
  type MessageView,
} from './chat';
import { useAuth } from './AuthContext';
import { getErrorMessage } from './errors';
import { getChatSocket, type ChatSocketClient } from './socket';

export type ChatConnectionState = 'connecting' | 'connected' | 'disconnected' | 'offline';

export interface ChatContextValue {
  enabled: boolean;
  conversations: ConversationView[];
  conversationsLoading: boolean;
  conversationsError: string | null;
  conversationsPage: number;
  conversationsTotalPages: number;
  hasMoreConversations: boolean;
  reloadConversations: () => void;
  loadMoreConversations: () => void;
  createConversation: (input: CreateConversationInput) => Promise<ConversationView>;
  activeConversationId: string | null;
  setActiveConversationId: (id: string | null) => void;
  messages: MessageView[];
  messagesLoading: boolean;
  messagesError: string | null;
  messagesPage: number;
  messagesTotalPages: number;
  hasMoreMessages: boolean;
  loadOlderMessages: () => void;
  sendError: string | null;
  clearSendError: () => void;
  sendMessage: (conversationId: string, body: string) => Promise<void>;
  markRead: (conversationId: string, messageId?: string) => Promise<void>;
  startTyping: (conversationId: string) => void;
  stopTyping: (conversationId: string) => void;
  typingByConversation: Record<string, Record<string, boolean>>;
  presenceByConversation: Record<string, Record<string, boolean>>;
  connectionState: ChatConnectionState;
  socketNotice: string | null;
  clearSocketNotice: () => void;
  reconnect: () => void;
}

const ChatContext = createContext<ChatContextValue | null>(null);

interface ChatProviderProps {
  children: ReactNode;
  api?: ChatApi;
  socketClient?: ChatSocketClient;
}

function messageKey(message: MessageView): string {
  return message.clientMessageId ? `client:${message.clientMessageId}` : `id:${message.id}`;
}

function mergeMessages(existing: MessageView[], incoming: MessageView[]): MessageView[] {
  const merged = new Map<string, MessageView>();

  for (const message of existing) {
    merged.set(messageKey(message), message);
  }

  for (const message of incoming) {
    merged.set(messageKey(message), message);
  }

  return [...merged.values()].sort((left, right) => {
    const byTime = new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
    return byTime || left.id.localeCompare(right.id);
  });
}

function mergeConversations(
  existing: ConversationView[],
  incoming: ConversationView[],
): ConversationView[] {
  const merged = new Map<string, ConversationView>();

  for (const conversation of existing) {
    merged.set(conversation.id, conversation);
  }

  for (const conversation of incoming) {
    merged.set(conversation.id, conversation);
  }

  return [...merged.values()];
}

function createClientMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  return `msg-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function ChatProvider({
  children,
  api = chatApi,
  socketClient = getChatSocket(),
}: ChatProviderProps) {
  const { user, status } = useAuth();
  const enabled =
    status === 'authenticated' && (user?.role === 'member' || user?.role === 'trainer');

  const [conversations, setConversations] = useState<ConversationView[]>([]);
  const [conversationsLoading, setConversationsLoading] = useState(false);
  const [conversationsError, setConversationsError] = useState<string | null>(null);
  const [conversationsPage, setConversationsPage] = useState(1);
  const [conversationsTotalPages, setConversationsTotalPages] = useState(1);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);

  const [messages, setMessages] = useState<MessageView[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [messagesPage, setMessagesPage] = useState(1);
  const [messagesTotalPages, setMessagesTotalPages] = useState(1);
  const [sendError, setSendError] = useState<string | null>(null);

  const [typingByConversation, setTypingByConversation] = useState<
    Record<string, Record<string, boolean>>
  >({});
  const [presenceByConversation, setPresenceByConversation] = useState<
    Record<string, Record<string, boolean>>
  >({});
  const [socketConnected, setSocketConnected] = useState(false);
  const [socketFailed, setSocketFailed] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const [socketNotice, setSocketNotice] = useState<string | null>(null);

  const activeConversationIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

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

  const applyRead = useCallback(
    (conversationId: string, readAt: string, role?: ChatRole, messageId?: string) => {
      setConversations((previous) =>
        previous.map((conversation) =>
          conversation.id === conversationId && !messageId
            ? { ...conversation, unreadCount: 0 }
            : conversation,
        ),
      );

      if (role) {
        const field = role === 'member' ? 'readByMemberAt' : 'readByTrainerAt';
        setMessages((previous) =>
          previous.map((message) =>
            message.conversationId === conversationId && (!messageId || message.id === messageId)
              ? { ...message, [field]: readAt }
              : message,
          ),
        );
      }
    },
    [],
  );

  const loadConversations = useCallback(
    async (page = 1) => {
      setConversationsLoading(true);
      setConversationsError(null);

      try {
        const result = await api.listConversations({ page, limit: 20 });
        setConversations((previous) =>
          page > 1
            ? mergeConversations(previous, result.items)
            : mergeConversations([], result.items),
        );
        setConversationsPage(result.pagination.page ?? page);
        setConversationsTotalPages(result.pagination.totalPages ?? 1);
      } catch (caught) {
        setConversationsError(getErrorMessage(caught, 'Your conversations could not be loaded.'));
      } finally {
        setConversationsLoading(false);
      }
    },
    [api],
  );

  const loadMessages = useCallback(
    async (conversationId: string, page = 1) => {
      setMessagesLoading(true);
      setMessagesError(null);

      try {
        const result = await api.listMessages(conversationId, { page, limit: 30 });
        setMessages((previous) =>
          page > 1 ? mergeMessages(previous, result.items) : mergeMessages([], result.items),
        );
        setMessagesPage(result.pagination.page ?? page);
        setMessagesTotalPages(result.pagination.totalPages ?? 1);
      } catch (caught) {
        setMessagesError(getErrorMessage(caught, 'This conversation could not be loaded.'));
      } finally {
        setMessagesLoading(false);
      }
    },
    [api],
  );

  useEffect(() => {
    if (!enabled) {
      return;
    }

    queueMicrotask(() => {
      void loadConversations(1);
    });
  }, [enabled, loadConversations]);

  useEffect(() => {
    if (!activeConversationId && conversations.length > 0) {
      queueMicrotask(() => {
        setActiveConversationId(conversations[0].id);
      });
    }
  }, [activeConversationId, conversations]);

  useEffect(() => {
    if (!activeConversationId) {
      return;
    }

    queueMicrotask(() => {
      setMessages([]);
      void loadMessages(activeConversationId, 1);
    });
  }, [activeConversationId, loadMessages]);

  const markRead = useCallback(
    async (conversationId: string, messageId?: string) => {
      try {
        const readAt = await api.markConversationRead(conversationId, messageId);
        socketClient.markRead({ conversationId, messageId });
        applyRead(
          conversationId,
          readAt,
          user?.role === 'trainer' ? 'trainer' : 'member',
          messageId,
        );
      } catch {
        return;
      }
    },
    [api, applyRead, socketClient, user],
  );

  useEffect(() => {
    if (!enabled || !activeConversationId) {
      return;
    }

    queueMicrotask(() => {
      void markRead(activeConversationId);
    });
  }, [activeConversationId, enabled, markRead]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const unsubscribers = [
      socketClient.on('connect', () => {
        socketClient.refreshAuth();
        setSocketFailed(false);
        setSocketConnected(true);
        const activeId = activeConversationIdRef.current;
        if (activeId) {
          socketClient.joinConversation(activeId);
        }
      }),
      socketClient.on('connect_error', () => {
        setSocketConnected(false);
        setSocketFailed(true);
        setSocketNotice(
          'Live updates could not be connected. You can retry from the page controls.',
        );
      }),
      socketClient.on('disconnect', () => setSocketConnected(false)),
      socketClient.on('message:new', (message) => {
        if (message.conversationId === activeConversationIdRef.current) {
          setMessages((previous) => mergeMessages(previous, [message]));
          if (message.sender.role !== user?.role) {
            void markRead(message.conversationId, message.id);
          }
          return;
        }

        setConversations((previous) =>
          previous.map((conversation) =>
            conversation.id === message.conversationId
              ? {
                  ...conversation,
                  unreadCount: conversation.unreadCount + 1,
                  lastMessagePreview: message.body,
                  lastMessageAt: message.createdAt,
                  lastMessageSenderRole: message.sender.role,
                }
              : conversation,
          ),
        );
      }),
      socketClient.on('message:read', (event) => {
        applyRead(event.conversationId, event.readAt, event.readerRole, event.messageId);
      }),
      socketClient.on('conversation:updated', (conversation) => {
        setConversations((previous) =>
          previous.map((item) =>
            item.id === conversation.id
              ? { ...item, ...conversation, unreadCount: item.unreadCount }
              : item,
          ),
        );
      }),
      socketClient.on('conversation:unread-count', (event) => {
        setConversations((previous) =>
          previous.map((conversation) =>
            conversation.id === event.conversationId
              ? { ...conversation, unreadCount: event.count }
              : conversation,
          ),
        );
      }),
      socketClient.on('presence:update', (event) => {
        setPresenceByConversation((previous) => ({
          ...previous,
          [event.conversationId]: {
            ...previous[event.conversationId],
            [event.userId]: event.isOnline,
          },
        }));
      }),
      socketClient.on('typing:update', (event) => {
        setTypingByConversation((previous) => ({
          ...previous,
          [event.conversationId]: {
            ...previous[event.conversationId],
            [event.userId]: event.isTyping,
          },
        }));
      }),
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
  }, [applyRead, enabled, markRead, socketClient, user?.role]);

  useEffect(() => {
    if (!enabled || !activeConversationId) {
      return;
    }

    socketClient.joinConversation(activeConversationId);

    return () => {
      socketClient.leaveConversation(activeConversationId);
    };
  }, [activeConversationId, enabled, socketClient]);

  const createConversation = useCallback(
    async (input: CreateConversationInput) => {
      const conversation = await api.createConversation(input);
      setConversations((previous) => mergeConversations(previous, [conversation]));
      return conversation;
    },
    [api],
  );

  const reloadConversations = useCallback(() => {
    void loadConversations(1);
  }, [loadConversations]);

  const loadMoreConversations = useCallback(() => {
    if (!conversationsLoading && conversationsPage < conversationsTotalPages) {
      void loadConversations(conversationsPage + 1);
    }
  }, [conversationsLoading, conversationsPage, conversationsTotalPages, loadConversations]);

  const loadOlderMessages = useCallback(() => {
    if (!messagesLoading && activeConversationId && messagesPage < messagesTotalPages) {
      void loadMessages(activeConversationId, messagesPage + 1);
    }
  }, [activeConversationId, loadMessages, messagesLoading, messagesPage, messagesTotalPages]);

  const sendMessage = useCallback(
    async (conversationId: string, body: string) => {
      const text = body.trim();

      if (!text) {
        return;
      }

      const clientMessageId = createClientMessageId();
      const optimistic: MessageView = {
        id: `optimistic:${clientMessageId}`,
        conversationId,
        sender: {
          id: user?.id ?? '',
          role: user?.role === 'trainer' ? 'trainer' : 'member',
          fullName: user?.fullName ?? 'You',
        },
        body: text,
        clientMessageId,
        readByMemberAt: null,
        readByTrainerAt: null,
        createdAt: new Date().toISOString(),
      };

      setMessages((previous) => mergeMessages(previous, [optimistic]));
      setSendError(null);
      socketClient.sendMessage({ conversationId, body: text, clientMessageId });
      socketClient.stopTyping(conversationId);

      try {
        const saved = await api.sendMessage(conversationId, { body: text, clientMessageId });
        setMessages((previous) =>
          mergeMessages(
            previous.filter((message) => message.clientMessageId !== clientMessageId),
            [saved],
          ),
        );
        setConversations((previous) =>
          previous.map((conversation) =>
            conversation.id === conversationId
              ? {
                  ...conversation,
                  lastMessagePreview: saved.body,
                  lastMessageAt: saved.createdAt,
                  lastMessageSenderRole: saved.sender.role,
                }
              : conversation,
          ),
        );
      } catch (caught) {
        setMessages((previous) =>
          previous.filter((message) => message.clientMessageId !== clientMessageId),
        );
        setSendError(getErrorMessage(caught, 'Your message could not be sent. Please try again.'));
      }
    },
    [api, socketClient, user],
  );

  const startTyping = useCallback(
    (conversationId: string) => socketClient.startTyping(conversationId),
    [socketClient],
  );

  const stopTyping = useCallback(
    (conversationId: string) => socketClient.stopTyping(conversationId),
    [socketClient],
  );

  const clearSocketNotice = useCallback(() => setSocketNotice(null), []);
  const clearSendError = useCallback(() => setSendError(null), []);
  const reconnect = useCallback(() => {
    setSocketFailed(false);
    socketClient.reconnect();
  }, [socketClient]);

  const connectionState: ChatConnectionState = !online
    ? 'offline'
    : socketFailed
      ? 'disconnected'
      : socketConnected
        ? 'connected'
        : 'connecting';

  const value = useMemo<ChatContextValue>(
    () => ({
      enabled,
      conversations,
      conversationsLoading,
      conversationsError,
      conversationsPage,
      conversationsTotalPages,
      hasMoreConversations: conversationsPage < conversationsTotalPages,
      reloadConversations,
      loadMoreConversations,
      createConversation,
      activeConversationId,
      setActiveConversationId,
      messages,
      messagesLoading,
      messagesError,
      messagesPage,
      messagesTotalPages,
      hasMoreMessages: messagesPage < messagesTotalPages,
      loadOlderMessages,
      sendError,
      clearSendError,
      sendMessage,
      markRead,
      startTyping,
      stopTyping,
      typingByConversation,
      presenceByConversation,
      connectionState,
      socketNotice,
      clearSocketNotice,
      reconnect,
    }),
    [
      enabled,
      conversations,
      conversationsLoading,
      conversationsError,
      conversationsPage,
      conversationsTotalPages,
      reloadConversations,
      loadMoreConversations,
      createConversation,
      activeConversationId,
      messages,
      messagesLoading,
      messagesError,
      messagesPage,
      messagesTotalPages,
      loadOlderMessages,
      sendError,
      clearSendError,
      sendMessage,
      markRead,
      startTyping,
      stopTyping,
      typingByConversation,
      presenceByConversation,
      connectionState,
      socketNotice,
      clearSocketNotice,
      reconnect,
    ],
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat(): ChatContextValue {
  const value = useContext(ChatContext);

  if (!value) {
    throw new Error('useChat must be used inside ChatProvider');
  }

  return value;
}
