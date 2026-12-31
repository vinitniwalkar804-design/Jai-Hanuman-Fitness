import { describe, expect, it, vi } from 'vitest';
import { AdminAuthApi, type AuthUser } from './auth';
import { ApiClient, ApiError, type FetchLike } from './apiClient';

const adminUser = {
  id: 'admin-1',
  fullName: 'Admin User',
  email: 'admin@example.com',
  phone: null,
  role: 'admin' as const,
  isActive: true,
  isEmailVerified: true,
  lastLoginAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const memberUser = { ...adminUser, id: 'member-1', role: 'member' as const };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function session(user: AuthUser = adminUser, accessToken = 'admin-access') {
  return { success: true, data: { accessToken, expiresIn: 900, user } };
}

function errorResponse(status: number, code: string): Response {
  return jsonResponse({ success: false, error: { code, message: code } }, status);
}

function pathOf(input: RequestInfo | URL): string {
  return new URL(String(input)).pathname;
}

function createAuth(fetchImpl: FetchLike) {
  return new AdminAuthApi(new ApiClient('http://localhost:5000/api/v1', fetchImpl));
}

describe('admin auth session', () => {
  it('accepts admin accounts and authorizes protected admin calls', async () => {
    const fetchMock = vi.fn<FetchLike>().mockImplementation(async (input) => {
      const path = pathOf(input);

      if (path.endsWith('/auth/login')) {
        return jsonResponse(session());
      }
      if (path.endsWith('/auth/admin/status')) {
        return jsonResponse({
          success: true,
          data: { userId: adminUser.id, role: 'admin', authorized: true },
        });
      }

      throw new Error(`Unexpected path ${path}`);
    });
    const auth = createAuth(fetchMock);

    await auth.login({ email: adminUser.email, password: 'Password123' });
    expect(auth.user).toEqual(adminUser);

    await expect(auth.getAdminStatus()).resolves.toMatchObject({ role: 'admin' });
    const statusInit = fetchMock.mock.calls[1]?.[1];
    expect(new Headers(statusInit?.headers).get('Authorization')).toBe('Bearer admin-access');
  });

  it('rejects non-admin accounts and clears the server refresh cookie', async () => {
    const fetchMock = vi.fn<FetchLike>().mockImplementation(async (input) => {
      const path = pathOf(input);

      if (path.endsWith('/auth/login')) {
        return jsonResponse(session(memberUser));
      }
      if (path.endsWith('/auth/logout')) {
        return jsonResponse({ success: true, data: { loggedOut: true } });
      }

      throw new Error(`Unexpected path ${path}`);
    });
    const auth = createAuth(fetchMock);

    await expect(
      auth.login({ email: memberUser.email, password: 'Password123' }),
    ).rejects.toMatchObject({ status: 403, code: 'ADMIN_ACCESS_REQUIRED' });
    expect(auth.user).toBeNull();
    expect(fetchMock.mock.calls.some(([input]) => pathOf(input).endsWith('/auth/logout'))).toBe(
      true,
    );
  });

  it('notifies subscribers when a failed refresh clears the admin session', async () => {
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

    await auth.login({ email: adminUser.email, password: 'Password123' });
    await expect(auth.getMe()).rejects.toMatchObject({ status: 401 });
    expect(onSessionEnded).toHaveBeenCalledTimes(1);

    unsubscribe();
    await expect(auth.getMe()).rejects.toBeInstanceOf(ApiError);
    expect(onSessionEnded).toHaveBeenCalledTimes(1);
  });

  it('rejects a refresh that resolves to a non-admin account', async () => {
    const fetchMock = vi.fn<FetchLike>().mockImplementation(async (input) => {
      const path = pathOf(input);

      if (path.endsWith('/auth/refresh')) {
        return jsonResponse(session(memberUser));
      }

      throw new Error(`Unexpected path ${path}`);
    });
    const auth = createAuth(fetchMock);

    await expect(auth.restoreSession()).resolves.toBeNull();
    expect(auth.user).toBeNull();
  });
});
