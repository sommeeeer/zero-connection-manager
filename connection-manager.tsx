import { useConnectionState, useZero } from '@rocicorp/zero/react';
import * as Sentry from '@sentry/tanstackstart-react';
import { useEffect, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { authQueryOptions } from '@/auth/actions';
import { useSession } from '@/auth/provider';
import { ConnectionStateMachine } from './connection-state-machine';

export function ConnectionManager() {
  const zero = useZero();
  const state = useConnectionState();
  const { session, logout } = useSession();
  const queryClient = useQueryClient();
  const machineRef = useRef<ConnectionStateMachine | null>(null);

  const zeroAuth = session?.zeroAuth;

  const deps = useMemo(() => {
    return {
      connect: async () => {
        await zero.connection.connect();
      },
      refreshAuth: async () => {
        try {
          // Ask server for a fresh token and then fetch fresh auth state
          await zeroAuth?.();
          const data = await queryClient.fetchQuery(authQueryOptions);
          return data.accessToken ?? undefined;
        } catch (e) {
          Sentry.captureException(e);
          return undefined;
        }
      },
      logout: async () => {
        await logout();
      },
      now: () => Date.now(),
      setTimeout: (fn: () => void, ms: number) => window.setTimeout(fn, ms),
      clearTimeout: (id: number) => window.clearTimeout(id),
      logBreadcrumb: (from: string | null, to: string, reason?: string) => {
        Sentry.addBreadcrumb({
          category: 'zero.connection',
          message: `transition ${from ?? '<start>'} -> ${to}`,
          level: 'info',
          data: reason ? { reason } : undefined,
        });
      },
      logError: (error: unknown) => {
        Sentry.captureException(error);
      },
      maxRetryWindowMs: 1000 * 60 * 4,
      backoffBaseMs: 1000,
      backoffCapMs: 30_000,
      jitter: true,
    } satisfies ConnectionStateMachine['deps'];
  }, [zero.connection, zeroAuth, queryClient, logout]);

  // Initialize state machine (recreated if deps change)
  useEffect(() => {
    const machine = new ConnectionStateMachine(deps);
    machineRef.current = machine;

    return () => {
      machine.dispose();
      if (machineRef.current === machine) {
        machineRef.current = null;
      }
    };
  }, [deps]);

  // React to connection state changes
  useEffect(() => {
    machineRef.current?.onStateChange({
      name: state.name,
      reason:
        'reason' in state && typeof state.reason === 'string'
          ? state.reason
          : undefined,
    });
  }, [state]);

  // Reconnect on browser going online
  useEffect(() => {
    const onOnline = () => machineRef.current?.onOnline();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  return null;
}
