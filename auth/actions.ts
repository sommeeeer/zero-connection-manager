import { queryOptions } from '@tanstack/react-query';
import { redirect } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { clearSession, getSession } from './session';
import { client } from './helpers';
import type { SessionData } from './session';

export type Auth = {
  user: SessionData['user'] | null;
  accessToken: string | null;
  zeroAuth: () => Promise<string | undefined>;
};

const getAuthStatus = createServerFn().handler(async () => {
  try {
    console.log('Auth function invoked, getting session...');
    const session = await getSession();
    if (!session) {
      console.log('No session found.');
      return { user: null, accessToken: null };
    }
    console.log('Session found, returning user and access token.');
    return { user: session.user, accessToken: session.accessToken };
  } catch (error) {
    console.error('Error in auth function:', error);
    return { user: null, accessToken: null };
  }
});

export const authQueryOptions = queryOptions({
  queryKey: ['auth'],
  queryFn: getAuthStatus,
  staleTime: 1000 * 60 * 5, // 5 minutes
});

export const logout = createServerFn().handler(async () => {
  await clearSession();
  throw redirect({ to: '/' });
});

export const login = createServerFn().handler(async () => {
  const authResult = await client.authorize(
    import.meta.env.VITE_CALLBACK_URL ?? '',
    'code'
  );
  return authResult.url;
});

export const zeroAuth = createServerFn().handler(async () => {
  const session = await getSession();
  return session?.accessToken;
});
