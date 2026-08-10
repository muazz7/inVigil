'use server';

import { redirect } from 'next/navigation';
import { LoginRequestSchema } from '@invigil/protocol';
import { ApiClientError, login as loginRequest, logout as logoutRequest } from '@/lib/api-client';
import { clearSessionCookies, getRefreshToken, writeSessionCookies } from '@/lib/session';

export interface LoginFormState {
  error: string | null;
  fieldErrors: Record<string, string>;
}

export async function loginAction(
  _prev: LoginFormState,
  formData: FormData,
): Promise<LoginFormState> {
  const parsed = LoginRequestSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  });

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      fieldErrors[String(issue.path[0] ?? 'form')] = issue.message;
    }
    return { error: null, fieldErrors };
  }

  let next = '/dashboard';
  try {
    const result = await loginRequest(parsed.data.email, parsed.data.password);
    await writeSessionCookies({
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      user: result.user,
      accessMaxAge: result.expiresIn,
    });
    const requested = formData.get('next');
    if (typeof requested === 'string' && requested.startsWith('/')) next = requested;
  } catch (err) {
    if (err instanceof ApiClientError) {
      return { error: err.error.message, fieldErrors: {} };
    }
    throw err;
  }

  // redirect() throws, so it must sit outside the try block.
  redirect(next);
}

export async function logoutAction(): Promise<void> {
  const refreshToken = await getRefreshToken();
  if (refreshToken) {
    await logoutRequest(refreshToken).catch(() => {
      // Signing out locally must succeed even when the API is unreachable.
    });
  }
  await clearSessionCookies();
  redirect('/login');
}
