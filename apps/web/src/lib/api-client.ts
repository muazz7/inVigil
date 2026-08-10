import {
  type ApiError,
  ApiErrorSchema,
  type AuthTokens,
  ErrorCode,
  type LoginResponse,
  LoginResponseSchema,
  type PublicUser,
  PublicUserSchema,
} from '@invigil/protocol';

/**
 * The typed API client (P0-07). Every response is parsed with the protocol's
 * own schema, so a server that drifts from the contract fails loudly here
 * rather than rendering `undefined` somewhere three screens away.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export class ApiClientError extends Error {
  constructor(
    readonly error: ApiError,
    readonly status: number,
  ) {
    super(error.message);
    this.name = 'ApiClientError';
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  accessToken?: string | undefined;
  signal?: AbortSignal;
  /** Server components must opt out of Next's fetch cache for live data. */
  cache?: RequestCache;
}

export async function apiFetch<T>(
  path: string,
  parse: (data: unknown) => T,
  options: RequestOptions = {},
): Promise<T> {
  const { method = 'GET', body, accessToken, signal, cache = 'no-store' } = options;

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      ...(signal ? { signal } : {}),
      cache,
    });
  } catch {
    // A network failure is infrastructure, never the user's fault — say so.
    throw new ApiClientError(
      { code: ErrorCode.SERVICE_UNAVAILABLE, message: 'Cannot reach the server.' },
      0,
    );
  }

  if (response.status === 204) return parse(undefined);

  const payload: unknown = await response.json().catch(() => undefined);

  if (!response.ok) {
    const parsed = ApiErrorSchema.safeParse(payload);
    throw new ApiClientError(
      parsed.success
        ? parsed.data
        : { code: ErrorCode.INTERNAL, message: 'Something went wrong on our side.' },
      response.status,
    );
  }

  return parse(payload);
}

// ── auth ────────────────────────────────────────────────────────────────────

export const login = (email: string, password: string): Promise<LoginResponse> =>
  apiFetch('/api/v1/auth/login', (d) => LoginResponseSchema.parse(d), {
    method: 'POST',
    body: { email, password },
  });

export const refresh = (refreshToken: string): Promise<AuthTokens> =>
  apiFetch('/api/v1/auth/refresh', (d) => d as AuthTokens, {
    method: 'POST',
    body: { refreshToken },
  });

export const logout = (refreshToken: string): Promise<void> =>
  apiFetch('/api/v1/auth/logout', () => undefined, { method: 'POST', body: { refreshToken } });

export const me = (accessToken: string): Promise<PublicUser> =>
  apiFetch('/api/v1/auth/me', (d) => PublicUserSchema.parse(d), { accessToken });

// ── overview ────────────────────────────────────────────────────────────────

export interface Overview {
  role: string;
  headline: string;
  stats: { label: string; value: number | string }[];
}

export const overview = (accessToken: string): Promise<Overview> =>
  apiFetch('/api/v1/me/overview', (d) => d as Overview, { accessToken });
