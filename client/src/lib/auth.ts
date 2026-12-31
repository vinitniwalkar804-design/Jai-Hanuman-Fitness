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

export interface RegisterInput {
  fullName: string;
  email: string;
  password: string;
  phone?: string;
}

export interface RegisterResult {
  user: AuthUser;
  emailVerificationSent: boolean;
  message: string;
  devCode?: string;
}

export interface MessageResult {
  message: string;
}

export interface AdminStatus {
  userId: string;
  role: UserRole;
  authorized: true;
}

export type AuthHeaders = Record<string, string>;

/**
 * Browser-side auth session.
 *
 * The access token lives only in memory. The refresh token is an HttpOnly cookie that JavaScript
 * cannot read, so no credential is ever written to localStorage or sessionStorage. A 401 from a
 * protected call triggers at most one shared refresh, then one retry. The refresh call itself is
 * never retried, which prevents refresh loops.
 */
export class AuthApi {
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

  register(input: RegisterInput): Promise<RegisterResult> {
    return this.client.post<RegisterResult>('/auth/register', input);
  }

  async login(input: { email: string; password: string }): Promise<AuthSession> {
    const session = await this.client.post<AuthSession>('/auth/login', input);
    this.setSession(session);
    return session;
  }

  verifyEmail(input: { email: string; code: string }): Promise<AuthUser> {
    return this.client
      .post<{ user: AuthUser; message: string }>('/auth/verify-email', input)
      .then((result) => result.user);
  }

  resendVerification(input: { email: string }): Promise<MessageResult> {
    return this.client.post<MessageResult>('/auth/resend-verification', input);
  }

  requestPasswordReset(input: { email: string }): Promise<MessageResult> {
    return this.client.post<MessageResult>('/auth/forgot-password', input);
  }

  resetPassword(input: { token: string; password: string }): Promise<MessageResult> {
    return this.client.post<MessageResult>('/auth/reset-password', input);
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
    return result.user;
  }

  async updateProfile(input: { fullName?: string; phone?: string | null }): Promise<AuthUser> {
    const result = await this.withAuth((headers) =>
      this.client.patch<{ user: AuthUser }>('/auth/me', input, { headers }),
    );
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

  async logoutAll(): Promise<void> {
    try {
      await this.withAuth((headers) =>
        this.client.post('/auth/logout-all', undefined, { headers }),
      );
    } finally {
      this.clearSession();
    }
  }

  /** Runs a normal API call with the bearer token, refreshing once on a 401. */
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

export const authApi = new AuthApi();
