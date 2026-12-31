import { describe, expect, it, vi } from 'vitest';
import { ApiClient, type FetchLike } from './apiClient';
import { AuthApi } from './auth';
import { ChatApiClient, getConversationPartner, type ConversationView } from './chat';
import { NotificationsApiClient } from './notifications';

const user = {
  id: 'user-1',
  fullName: 'Asha Verma',
  email: 'asha@example.com',
  phone: null,
  role: 'member' as const,
  isActive: true,
  isEmailVerified: true,
  lastLoginAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const conversation: ConversationView = {
  id: 'conv-1',
  member: { id: 'member-1', fullName: 'Asha Verma' },
  memberUserId: 'user-member-1',
  trainer: { id: 'trainer-1', fullName: 'Ravi Kumar', photoUrl: null },
  trainerUserId: 'user-trainer-1',
  branch: { id: 'branch-1', name: 'City', slug: 'city', city: 'Pune' },
  assignmentId: 'assignment-1',
  status: 'active',
  lastMessagePreview: null,
  lastMessageAt: '2026-01-01T00:00:00.000Z',
  lastMessageSenderRole: null,
  unreadCount: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function jsonResponse(data: unknown): Response {
  return new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function clientsWithFetch(handler: FetchLike): Promise<{ auth: AuthApi; client: ApiClient }> {
  const fetchImpl: FetchLike = (input, init) => {
    if (String(input).endsWith('/auth/login')) {
      return Promise.resolve(jsonResponse({ accessToken: 'token-1', expiresIn: 900, user }));
    }
    return handler(input, init);
  };
  const client = new ApiClient('http://localhost:5000/api/v1', fetchImpl);
  const auth = new AuthApi(client);
  await auth.login({ email: user.email, password: 'Password123' });
  return { auth, client };
}

describe('chat API client', () => {
  it('sends authenticated messages and unwraps saved messages', async () => {
    const saved = {
      id: 'message-1',
      conversationId: 'conv-1',
      sender: { id: 'user-1', role: 'member', fullName: 'Asha Verma' },
      body: 'Hello coach',
      clientMessageId: 'client-1',
      readByMemberAt: null,
      readByTrainerAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const fetchMock = vi.fn<FetchLike>().mockResolvedValue(jsonResponse({ message: saved }));
    const { auth, client } = await clientsWithFetch(fetchMock);
    const api = new ChatApiClient(auth, client);

    const result = await api.sendMessage('conv-1', {
      body: 'Hello coach',
      clientMessageId: 'client-1',
    });

    expect(result).toEqual(saved);
    const init = fetchMock.mock.calls[0]?.[1];
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer token-1');
    expect(JSON.parse(String(init?.body))).toEqual({
      body: 'Hello coach',
      clientMessageId: 'client-1',
    });
  });

  it('returns the read timestamp and resolves the conversation partner', async () => {
    const fetchMock = vi
      .fn<FetchLike>()
      .mockResolvedValue(jsonResponse({ readAt: '2026-01-02T00:00:00.000Z' }));
    const { auth, client } = await clientsWithFetch(fetchMock);
    const api = new ChatApiClient(auth, client);

    await expect(api.markConversationRead('conv-1')).resolves.toBe('2026-01-02T00:00:00.000Z');
    expect(getConversationPartner(conversation, 'member').fullName).toBe('Ravi Kumar');
    expect(getConversationPartner(conversation, 'trainer').fullName).toBe('Asha Verma');
  });
});

describe('notification API client', () => {
  it('requests unread notifications and unwraps mark-all results', async () => {
    const fetchMock = vi.fn<FetchLike>().mockImplementation(async (input) => {
      if (String(input).includes('unread-count')) {
        return jsonResponse({ count: 3 });
      }
      return jsonResponse({ modified: 2 });
    });
    const { auth, client } = await clientsWithFetch(fetchMock);
    const api = new NotificationsApiClient(auth, client);

    await expect(api.getUnreadCount()).resolves.toBe(3);
    await expect(api.markAllRead()).resolves.toBe(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/notifications/unread-count');
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/notifications/read-all');
  });
});
