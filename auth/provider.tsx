import { useQuery } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import type { Auth } from '@/auth/actions';
import { authQueryOptions, zeroAuth } from '@/auth/actions';
import { loginFunc, logoutFunc } from './login';

interface SessionContextType {
  session: Auth;
  isLoading: boolean;
  login: () => Promise<void>;
  logout: () => Promise<void>;
}

const SessionContext = createContext<SessionContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, isLoading } = useQuery(authQueryOptions);

  if (typeof window === 'undefined') {
    return (
      <SessionContext.Provider
        value={{
          session: {
            user: null,
            accessToken: null,
            zeroAuth: async () => undefined,
          },
          isLoading: false,
          login: async () => {
            /* noop on server */
          },
          logout: async () => {
            /* noop on server */
          },
        }}
      >
        {children}
      </SessionContext.Provider>
    );
  }

  return (
    <SessionContext.Provider
      value={{
        session: {
          user: data?.user ?? null,
          accessToken: data?.accessToken ?? null,
          ...data,
          zeroAuth: () => zeroAuth(),
        },
        isLoading,
        login: loginFunc,
        logout: logoutFunc,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) {
    throw new Error('useSession must be used within an AuthProvider');
  }
  return context;
}
