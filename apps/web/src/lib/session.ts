import 'server-only';
import { cookies } from 'next/headers';
import { type PublicUser, PublicUserSchema } from '@invigil/protocol';

/**
 * Server-side session storage.
 *
 * Tokens live in httpOnly cookies, not in localStorage: the Phase 3 exam page
 * runs with untrusted code in the same origin as the editor, and a token a
 * script can read is a token a script can exfiltrate.
 */

export const ACCESS_COOKIE = 'invigil_at';
export const REFRESH_COOKIE = 'invigil_rt';
export const USER_COOKIE = 'invigil_user';

export interface SessionCookieOptions {
  accessToken: string;
  refreshToken: string;
  user: PublicUser;
  accessMaxAge: number;
}

const BASE_COOKIE = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
} as const;

export async function writeSessionCookies(options: SessionCookieOptions): Promise<void> {
  const jar = await cookies();
  jar.set(ACCESS_COOKIE, options.accessToken, {
    ...BASE_COOKIE,
    maxAge: options.accessMaxAge,
  });
  jar.set(REFRESH_COOKIE, options.refreshToken, {
    ...BASE_COOKIE,
    maxAge: 7 * 24 * 3600,
  });
  // Readable by the client so the shell can render a name without a round
  // trip. Contains no secret — the tokens stay httpOnly.
  jar.set(USER_COOKIE, JSON.stringify(options.user), {
    ...BASE_COOKIE,
    httpOnly: false,
    maxAge: 7 * 24 * 3600,
  });
}

export async function clearSessionCookies(): Promise<void> {
  const jar = await cookies();
  for (const name of [ACCESS_COOKIE, REFRESH_COOKIE, USER_COOKIE]) {
    jar.delete(name);
  }
}

export async function getAccessToken(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(ACCESS_COOKIE)?.value ?? null;
}

export async function getRefreshToken(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(REFRESH_COOKIE)?.value ?? null;
}

export async function getCurrentUser(): Promise<PublicUser | null> {
  const jar = await cookies();
  const raw = jar.get(USER_COOKIE)?.value;
  if (!raw) return null;
  const parsed = PublicUserSchema.safeParse(JSON.parse(raw));
  return parsed.success ? parsed.data : null;
}
