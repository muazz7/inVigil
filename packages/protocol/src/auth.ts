import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema, RoleSchema } from './common';

/** Auth DTOs (P0-06). Argon2id hashing, 10-minute access, 7-day refresh. */

export const LoginRequestSchema = z.object({
  email: z.string().email().max(200).toLowerCase().trim(),
  password: z.string().min(8).max(200),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const PublicUserSchema = z.object({
  id: IdSchema,
  email: z.string().email(),
  name: z.string(),
  role: RoleSchema,
  rollNumber: z.string().nullable(),
  disabled: z.boolean(),
  createdAt: IsoDateTimeSchema,
});
export type PublicUser = z.infer<typeof PublicUserSchema>;

export const AuthTokensSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  /** Seconds until the access token expires — the client refreshes early. */
  expiresIn: z.number().int().positive(),
});
export type AuthTokens = z.infer<typeof AuthTokensSchema>;

export const LoginResponseSchema = AuthTokensSchema.extend({
  user: PublicUserSchema,
});
export type LoginResponse = z.infer<typeof LoginResponseSchema>;

export const RefreshRequestSchema = z.object({
  refreshToken: z.string().min(10),
});
export type RefreshRequest = z.infer<typeof RefreshRequestSchema>;

/** Access-token claims. Kept small — it travels on every request. */
export const JwtClaimsSchema = z.object({
  sub: IdSchema,
  email: z.string().email(),
  role: RoleSchema,
  name: z.string(),
  /** Token family, so a refresh-reuse detection can revoke the whole chain. */
  fam: z.string().optional(),
  iat: z.number().int(),
  exp: z.number().int(),
});
export type JwtClaims = z.infer<typeof JwtClaimsSchema>;

/**
 * The seam that keeps OIDC out of Phase 0 without a later refactor (P0-06).
 * `LocalProvider` implements it now; an `OidcProvider` drops in later.
 */
export interface AuthProvider {
  readonly name: string;
  verifyCredentials(email: string, password: string): Promise<PublicUser | null>;
  supportsPasswordChange(): boolean;
}

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(8).max(200),
  newPassword: z.string().min(10).max(200),
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;
