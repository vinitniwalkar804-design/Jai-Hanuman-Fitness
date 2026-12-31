import { describe, expect, it, vi } from 'vitest';
import { AuthApi } from './auth';
import { ApiClient, ApiError, type FetchLike } from './apiClient';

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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function session(accessToken = 'access-1') {
  return { success: true, data: { accessToken, expiresIn: 900, user } };
}

function errorResponse(status: number, code: string): Response {
  return jsonResponse({ success: false, error: { code, message: code } }, status);
}

function pathOf(input: RequestInfo | URL): string {
  return new URL(String(input)).pathname;
}

function createAuth(fetchImpl: FetchLike) {
  const client = new ApiClient('http://localhost:5000/api/v1', fetchImpl);
  return new AuthApi(client);
}

describe('browser auth session', () => {
  it('keeps the access token in memory and sends it to protected endpoints', async () => {
    const fetchMock = vi.fn<FetchLike>().mockImplementation(async (input) => {
      const path = pathOf(input);

      if (path.endsWith('/auth/login')) {
        return jsonResponse(session());
      }
      if (path.endsWith('/auth/me')) {
        return jsonResponse({ success: true, data: { user } });
      }

      throw new Error(`Unexpected path ${path}`);
    });
    const auth = createAuth(fetchMock);

    await auth.login({ email: user.email, password: 'Password123' });
    expect(auth.getAccessToken()).toBe('access-1');
    expect(auth.user).toEqual(user);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);

    const me = await auth.getMe();
    expect(me).toEqual(user);

    const loginInit = fetchMock.mock.calls[0]?.[1];
    expect(loginInit?.credentials).toBe('include');

    const meInit = fetchMock.mock.calls[1]?.[1];
    expect(meInit?.credentials).toBe('include');
    expect(new Headers(meInit?.headers).get('Authorization')).toBe('Bearer access-1');
  });

  it('refreshes once for concurrent 401 responses and retries each call', async () => {
    let refreshCalls = 0;
    const fetchMock = vi.fn<FetchLike>().mockImplementation(async (input, init) => {
      const path = pathOf(input);

      if (path.endsWith('/auth/login')) {
        return jsonResponse(session('access-1'));
      }
      if (path.endsWith('/auth/refresh')) {
        refreshCalls += 1;
        return jsonResponse(session('access-2'));
      }
      if (path.endsWith('/auth/me')) {
        const authorization = new Headers(init?.headers).get('Authorization');
        return authorization === 'Bearer access-2'
          ? jsonResponse({ success: true, data: { user } })
          : errorResponse(401, 'TOKEN_EXPIRED');
      }

      throw new Error(`Unexpected path ${path}`);
    });
    const auth = createAuth(fetchMock);

    await auth.login({ email: user.email, password: 'Password123' });
    const results = await Promise.all([auth.getMe(), auth.getMe(), auth.getMe()]);

    expect(results).toEqual([user, user, user]);
    expect(refreshCalls).toBe(1);
    expect(auth.getAccessToken()).toBe('access-2');
  });

  it('clears the session when refresh fails and never retries the refresh', async () => {
    let refreshCalls = 0;
    const fetchMock = vi.fn<FetchLike>().mockImplementation(async (input) => {
      const path = pathOf(input);

      if (path.endsWith('/auth/login')) {
        return jsonResponse(session('expired'));
      }
      if (path.endsWith('/auth/refresh')) {
        refreshCalls += 1;
        return errorResponse(401, 'REFRESH_TOKEN_INVALID');
      }
      if (path.endsWith('/auth/me')) {
        return errorResponse(401, 'TOKEN_INVALID');
      }

      throw new Error(`Unexpected path ${path}`);
    });
    const auth = createAuth(fetchMock);

    await auth.login({ email: user.email, password: 'Password123' });
    await expect(auth.getMe()).rejects.toMatchObject({ status: 401 });
    expect(auth.getAccessToken()).toBeNull();
    expect(auth.user).toBeNull();
    expect(refreshCalls).toBe(1);

    await expect(auth.getMe()).rejects.toBeInstanceOf(ApiError);
    expect(refreshCalls).toBe(1);
  });

  it('notifies subscribers when a failed refresh clears the session', async () => {
    const fetchMock = vi.fn<FetchLike>().mockImplementation(async (input) => {
      const path = pathOf(input);

      if (path.endsWith('/auth/login')) {
        return jsonResponse(session());
      }
      if (path.endsWith('/auth/refresh')) {
        return errorResponse(401, 'REFRESH_TOKEN_INVALID');
      }
      if (path.endsWith('/auth/me')) {
        return errorResponse(401, 'TOKEN_INVALID');
      }

      throw new Error(`Unexpected path ${path}`);
    });
    const auth = createAuth(fetchMock);
    const onSessionEnded = vi.fn();
    const unsubscribe = auth.onSessionEnded(onSessionEnded);

    await auth.login({ email: user.email, password: 'Password123' });
    await expect(auth.getMe()).rejects.toMatchObject({ status: 401 });
    expect(onSessionEnded).toHaveBeenCalledTimes(1);

    unsubscribe();
    await expect(auth.getMe()).rejects.toBeInstanceOf(ApiError);
    expect(onSessionEnded).toHaveBeenCalledTimes(1);
  });

  it('restores a session from the HttpOnly refresh cookie after a reload', async () => {
    const fetchMock = vi.fn<FetchLike>().mockImplementation(async (input) => {
      const path = pathOf(input);

      if (path.endsWith('/auth/refresh')) {
        return jsonResponse(session('restored'));
      }
      if (path.endsWith('/auth/me')) {
        return jsonResponse({ success: true, data: { user } });
      }

      throw new Error(`Unexpected path ${path}`);
    });
    const auth = createAuth(fetchMock);

    await expect(auth.restoreSession()).resolves.toEqual(user);
    expect(auth.getAccessToken()).toBe('restored');
  });

  it('clears local state on logout even if the server call fails', async () => {
    const fetchMock = vi.fn<FetchLike>().mockImplementation(async (input) => {
      const path = pathOf(input);

      if (path.endsWith('/auth/login')) {
        return jsonResponse(session());
      }
      if (path.endsWith('/auth/logout')) {
        throw new TypeError('offline');
      }

      throw new Error(`Unexpected path ${path}`);
    });
    const auth = createAuth(fetchMock);

    await auth.login({ email: user.email, password: 'Password123' });
    await expect(auth.logout()).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    expect(auth.getAccessToken()).toBeNull();
    expect(auth.user).toBeNull();
  });
});
