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
import { adminAuthApi as defaultAdminAuthApi, type AdminAuthApi, type AuthUser } from './auth';

export type AdminAuthStatus = 'restoring' | 'authenticated' | 'anonymous';

export interface AdminAuthContextValue {
  api: AdminAuthApi;
  user: AuthUser | null;
  status: AdminAuthStatus;
  login: (input: { email: string; password: string }) => Promise<AuthUser>;
  logout: () => Promise<void>;
}

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

interface AdminAuthProviderProps {
  children: ReactNode;
  api?: AdminAuthApi;
  restoreOnMount?: boolean;
}

export function AdminAuthProvider({
  children,
  api = defaultAdminAuthApi,
  restoreOnMount = true,
}: AdminAuthProviderProps) {
  const [user, setUser] = useState<AuthUser | null>(api.user);
  const [status, setStatus] = useState<AdminAuthStatus>(() => {
    if (api.user) {
      return 'authenticated';
    }
    return restoreOnMount ? 'restoring' : 'anonymous';
  });
  const restoreStarted = useRef<AdminAuthApi | null>(null);

  useEffect(() => {
    if (!restoreOnMount || restoreStarted.current === api) {
      return;
    }

    restoreStarted.current = api;

    if (api.user) {
      return;
    }

    void api.restoreSession().then((restored) => {
      setUser(restored);
      setStatus(restored ? 'authenticated' : 'anonymous');
    });
  }, [api, restoreOnMount]);

  useEffect(() => {
    return api.onSessionEnded(() => {
      setUser(null);
      setStatus('anonymous');
    });
  }, [api]);

  const login = useCallback(
    async (input: { email: string; password: string }) => {
      try {
        const session = await api.login(input);
        setUser(session.user);
        setStatus('authenticated');
        return session.user;
      } catch (error) {
        setUser(null);
        setStatus('anonymous');
        throw error;
      }
    },
    [api],
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
      setStatus('anonymous');
    }
  }, [api]);

  const value = useMemo<AdminAuthContextValue>(
    () => ({ api, user, status, login, logout }),
    [api, user, status, login, logout],
  );

  return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>;
}

export function useAdminAuth(): AdminAuthContextValue {
  const value = useContext(AdminAuthContext);

  if (!value) {
    throw new Error('useAdminAuth must be used inside AdminAuthProvider');
  }

  return value;
}
