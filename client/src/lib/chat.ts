import { ApiClient, apiClient } from './apiClient';
import { AuthApi, authApi } from './auth';

export interface PaginationView {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export type ChatRole = 'member' | 'trainer';

export interface ChatUser {
  id: string;
  fullName: string | null;
}

export interface ChatBranch {
  id: string;
  name: string;
  slug: string;
  city: string;
}

export interface ConversationView {
  id: string;
  member: ChatUser;
  memberUserId: string | null;
  trainer: ChatUser & { photoUrl: string | null };
  trainerUserId: string | null;
  branch: ChatBranch | null;
  assignmentId: string;
  status: 'active' | 'archived';
  lastMessagePreview: string | null;
  lastMessageAt: string;
  lastMessageSenderRole: ChatRole | null;
  unreadCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface MessageView {
  id: string;
  conversationId: string;
  sender: {
    id: string;
    role: ChatRole;
    fullName: string | null;
  };
  body: string;
  clientMessageId: string | null;
  readByMemberAt: string | null;
  readByTrainerAt: string | null;
  createdAt: string;
}

export interface ConversationListResult {
  items: ConversationView[];
  pagination: PaginationView;
}

export interface MessageListResult {
  items: MessageView[];
  pagination: PaginationView;
}

export interface CreateConversationInput {
  trainerId?: string;
  memberId?: string;
}

export interface SendMessageInput {
  body: string;
  clientMessageId: string;
}

interface ConversationResult {
  conversation: ConversationView;
}

interface MessageResult {
  message: MessageView;
}

interface ReadResult {
  readAt: string;
}

export function getConversationPartner(
  conversation: ConversationView,
  viewerRole: ChatRole,
): ChatUser & { photoUrl?: string | null } {
  return viewerRole === 'trainer' ? conversation.member : conversation.trainer;
}

export interface ChatApi {
  listConversations(params?: { page?: number; limit?: number }): Promise<ConversationListResult>;
  createConversation(input: CreateConversationInput): Promise<ConversationView>;
  getConversation(conversationId: string): Promise<ConversationView>;
  listMessages(
    conversationId: string,
    params?: { page?: number; limit?: number },
  ): Promise<MessageListResult>;
  sendMessage(conversationId: string, input: SendMessageInput): Promise<MessageView>;
  markConversationRead(conversationId: string, messageId?: string): Promise<string>;
}

export class ChatApiClient implements ChatApi {
  private readonly auth: AuthApi;
  private readonly client: ApiClient;

  constructor(auth: AuthApi = authApi, client: ApiClient = apiClient) {
    this.auth = auth;
    this.client = client;
  }

  listConversations(
    params: { page?: number; limit?: number } = {},
  ): Promise<ConversationListResult> {
    const query = buildQuery(params);
    return this.auth.withAuth((headers) =>
      this.client.get<ConversationListResult>(`/chat/conversations${query}`, { headers }),
    );
  }

  createConversation(input: CreateConversationInput): Promise<ConversationView> {
    return this.auth
      .withAuth((headers) =>
        this.client.post<ConversationResult>('/chat/conversations', input, { headers }),
      )
      .then((result) => result.conversation);
  }

  getConversation(conversationId: string): Promise<ConversationView> {
    return this.auth
      .withAuth((headers) =>
        this.client.get<ConversationResult>(
          `/chat/conversations/${encodeURIComponent(conversationId)}`,
          {
            headers,
          },
        ),
      )
      .then((result) => result.conversation);
  }

  listMessages(
    conversationId: string,
    params: { page?: number; limit?: number } = {},
  ): Promise<MessageListResult> {
    const query = buildQuery(params);
    return this.auth.withAuth((headers) =>
      this.client.get<MessageListResult>(
        `/chat/conversations/${encodeURIComponent(conversationId)}/messages${query}`,
        { headers },
      ),
    );
  }

  sendMessage(conversationId: string, input: SendMessageInput): Promise<MessageView> {
    return this.auth
      .withAuth((headers) =>
        this.client.post<MessageResult>(
          `/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
          input,
          { headers },
        ),
      )
      .then((result) => result.message);
  }

  markConversationRead(conversationId: string, messageId?: string): Promise<string> {
    return this.auth
      .withAuth((headers) =>
        this.client.post<ReadResult>(
          `/chat/conversations/${encodeURIComponent(conversationId)}/read`,
          messageId ? { messageId } : undefined,
          { headers },
        ),
      )
      .then((result) => result.readAt);
  }
}

export const chatApi: ChatApi = new ChatApiClient();

function buildQuery(params: { page?: number; limit?: number; unreadOnly?: boolean }): string {
  const search = new URLSearchParams();
  if (params.page) search.set('page', String(params.page));
  if (params.limit) search.set('limit', String(params.limit));
  if (params.unreadOnly) search.set('unreadOnly', 'true');
  const query = search.toString();
  return query ? `?${query}` : '';
}
