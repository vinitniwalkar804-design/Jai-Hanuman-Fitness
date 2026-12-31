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
  authApi as defaultAuthApi,
  type AuthApi,
  type AuthUser,
  type RegisterInput,
  type RegisterResult,
} from './auth';

export type AuthStatus = 'restoring' | 'authenticated' | 'anonymous';

export interface AuthContextValue {
  api: AuthApi;
  user: AuthUser | null;
  status: AuthStatus;
  login: (input: { email: string; password: string }) => Promise<AuthUser>;
  register: (input: RegisterInput) => Promise<RegisterResult>;
  updateProfile: (input: { fullName?: string; phone?: string | null }) => Promise<AuthUser>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface AuthProviderProps {
  children: ReactNode;
  api?: AuthApi;
  restoreOnMount?: boolean;
}

export function AuthProvider({
  children,
  api = defaultAuthApi,
  restoreOnMount = true,
}: AuthProviderProps) {
  const [user, setUser] = useState<AuthUser | null>(api.user);
  const [status, setStatus] = useState<AuthStatus>(() => {
    if (api.user) {
      return 'authenticated';
    }
    return restoreOnMount ? 'restoring' : 'anonymous';
  });
  const restoreStarted = useRef<AuthApi | null>(null);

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

  const register = useCallback((input: RegisterInput) => api.register(input), [api]);

  const updateProfile = useCallback(
    async (input: { fullName?: string; phone?: string | null }) => {
      const updated = await api.updateProfile(input);
      setUser(updated);
      return updated;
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

  const logoutAll = useCallback(async () => {
    try {
      await api.logoutAll();
    } finally {
      setUser(null);
      setStatus('anonymous');
    }
  }, [api]);

  const value = useMemo<AuthContextValue>(
    () => ({ api, user, status, login, register, updateProfile, logout, logoutAll }),
    [api, user, status, login, register, updateProfile, logout, logoutAll],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);

  if (!value) {
    throw new Error('useAuth must be used inside AuthProvider');
  }

  return value;
}
