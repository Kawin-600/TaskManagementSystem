import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { defaultAuthService, type AuthService, type RegistrationInput } from '../services/authService';
import { LoadError } from '../components/ui/Loading';
import type { User } from '../types/models';

interface AuthContextValue {
  currentUser: User | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  loginAsDemoUser: (userId: string) => Promise<void>;
  register: (input: RegistrationInput) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  authService = defaultAuthService,
  children,
}: {
  authService?: AuthService;
  children: ReactNode;
}) {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [sessionFailed, setSessionFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    const user = await authService.getSession();
    setCurrentUser(user);
  }, [authService]);

  useEffect(() => {
    let active = true;
    authService
      .getSession()
      .then((user) => {
        if (active) setCurrentUser(user);
      })
      .catch(() => {
        if (active) setSessionFailed(true);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authService, attempt]);

  const login = useCallback(
    async (email: string, password: string) => {
      const user = await authService.login(email, password);
      setCurrentUser(user);
    },
    [authService],
  );

  const loginAsDemoUser = useCallback(
    async (userId: string) => {
      if (!authService.loginAsDemoUser) {
        throw new Error('โหมดทดลองเข้าใช้งานไม่พร้อมใช้งาน');
      }
      const user = await authService.loginAsDemoUser(userId);
      setCurrentUser(user);
    },
    [authService],
  );

  const register = useCallback(
    async (input: RegistrationInput) => {
      const user = await authService.register(input);
      setCurrentUser(user);
    },
    [authService],
  );

  const logout = useCallback(async () => {
    await fetch('/api/draft-editor',{method:'POST',headers:{'Content-Type':'application/json','X-TaskFlow':'draft'},body:JSON.stringify({op:'logout'})}).catch(()=>{});
    await authService.logout();
    setCurrentUser(null);
  }, [authService]);

  if (sessionFailed) {
    return <LoadError retry={() => {
      setSessionFailed(false);
      setIsLoading(true);
      setAttempt(value => value + 1);
    }} />;
  }

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        isLoading,
        login,
        loginAsDemoUser,
        register,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
