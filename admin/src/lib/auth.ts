import { ApiClient, ApiError, apiClient } from './apiClient';

export type UserRole = 'admin' | 'trainer' | 'member';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: UserRole;
  isActive: boolean;
  isEmailVerified: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSession {
  accessToken: string;
  expiresIn: number;
  user: AuthUser;
}

export interface AdminStatus {
  userId: string;
  role: UserRole;
  authorized: true;
}

export type AuthHeaders = Record<string, string>;

/**
 * Admin-console session.
 *
 * Mirrors the public client contract but only accepts users whose server-issued role is `admin`.
 * The access token stays in memory; the refresh token is an HttpOnly cookie, never localStorage.
 * A rejected refresh clears the local session and is never retried.
 */
export class AdminAuthApi {
  private readonly client: ApiClient;
  private accessToken: string | null = null;
  private currentUser: AuthUser | null = null;
  private refreshPromise: Promise<AuthSession> | null = null;
  private readonly sessionEndedListeners = new Set<() => void>();

  constructor(client: ApiClient = apiClient) {
    this.client = client;
  }

  get user(): AuthUser | null {
    return this.currentUser;
  }

  get isAuthenticated(): boolean {
    return this.accessToken !== null;
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  onSessionEnded(listener: () => void): () => void {
    this.sessionEndedListeners.add(listener);
    return () => {
      this.sessionEndedListeners.delete(listener);
    };
  }

  async login(input: { email: string; password: string }): Promise<AuthSession> {
    const session = await this.client.post<AuthSession>('/auth/login', input);

    if (session.user.role !== 'admin') {
      try {
        await this.client.post('/auth/logout');
      } catch {
        // The cookie is cleared by the server when possible; local state is cleared regardless.
      }
      throw new ApiError('This account is not allowed to use the admin console.', {
        status: 403,
        code: 'ADMIN_ACCESS_REQUIRED',
      });
    }

    this.setSession(session);
    return session;
  }

  refresh(): Promise<AuthSession> {
    return this.runRefresh();
  }

  async restoreSession(): Promise<AuthUser | null> {
    try {
      await this.runRefresh();
      return await this.getMe();
    } catch {
      this.clearSession();
      return null;
    }
  }

  async getMe(): Promise<AuthUser> {
    const result = await this.withAuth((headers) =>
      this.client.get<{ user: AuthUser }>('/auth/me', { headers }),
    );

    if (result.user.role !== 'admin') {
      this.clearSession();
      throw new ApiError('This account is not allowed to use the admin console.', {
        status: 403,
        code: 'ADMIN_ACCESS_REQUIRED',
      });
    }

    this.currentUser = result.user;
    return result.user;
  }

  getAdminStatus(): Promise<AdminStatus> {
    return this.withAuth((headers) =>
      this.client.get<AdminStatus>('/auth/admin/status', { headers }),
    );
  }

  async logout(): Promise<void> {
    try {
      await this.client.post('/auth/logout');
    } finally {
      this.clearSession();
    }
  }

  /** Runs a normal admin API call with the bearer token, refreshing once on a 401. */
  async withAuth<T>(operation: (headers: AuthHeaders) => Promise<T>): Promise<T> {
    try {
      return await operation(this.authHeaders());
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401 || !this.accessToken) {
        throw error;
      }

      await this.runRefresh();
      return operation(this.authHeaders());
    }
  }

  private authHeaders(): AuthHeaders {
    return this.accessToken ? { Authorization: `Bearer ${this.accessToken}` } : {};
  }

  private runRefresh(): Promise<AuthSession> {
    if (!this.refreshPromise) {
      this.refreshPromise = (async () => {
        try {
          const session = await this.client.post<AuthSession>('/auth/refresh');

          if (session.user.role !== 'admin') {
            throw new ApiError('This account is not allowed to use the admin console.', {
              status: 403,
              code: 'ADMIN_ACCESS_REQUIRED',
            });
          }

          this.setSession(session);
          return session;
        } catch (error) {
          this.clearSession();
          throw error;
        } finally {
          this.refreshPromise = null;
        }
      })();
    }

    return this.refreshPromise;
  }

  private setSession(session: AuthSession): void {
    this.accessToken = session.accessToken;
    this.currentUser = session.user;
  }

  private clearSession(): void {
    const hadSession = this.accessToken !== null || this.currentUser !== null;
    this.accessToken = null;
    this.currentUser = null;

    if (hadSession) {
      for (const listener of [...this.sessionEndedListeners]) {
        listener();
      }
    }
  }
}

export const adminAuthApi = new AdminAuthApi();
