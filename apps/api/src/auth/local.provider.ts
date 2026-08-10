import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import type { AuthProvider, PublicUser } from '@invigil/protocol';
import { PrismaService } from '../prisma/prisma.service';
import { toPublicUser } from './user.mapper';

/**
 * Argon2id at m=64MB, t=3, p=1 (P0-06).
 *
 * `@node-rs/argon2` is used instead of the `argon2` package because it ships
 * prebuilt binaries — no native toolchain needed on a Windows dev machine or
 * in a slim CI image. Same algorithm, same parameters.
 */
export const ARGON2_OPTIONS = {
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 1,
} as const;

export async function hashPassword(plaintext: string): Promise<string> {
  return hash(plaintext, ARGON2_OPTIONS);
}

/**
 * The `LocalProvider` implementation of the `AuthProvider` seam. An
 * `OidcProvider` can be added later without touching AuthService.
 */
@Injectable()
export class LocalAuthProvider implements AuthProvider {
  readonly name = 'local';

  constructor(private readonly prisma: PrismaService) {}

  async verifyCredentials(email: string, password: string): Promise<PublicUser | null> {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });

    // Always run a verify, even when the user does not exist, so that response
    // time does not reveal which emails are registered.
    const storedHash = user?.passwordHash ?? DUMMY_HASH;
    let matches = false;
    try {
      matches = await verify(storedHash, password);
    } catch {
      matches = false;
    }

    if (!user || !matches) return null;
    return toPublicUser(user);
  }

  supportsPasswordChange(): boolean {
    return true;
  }
}

/**
 * A real Argon2id hash of a value nobody can log in with, used to keep the
 * timing of "unknown email" and "wrong password" indistinguishable.
 */
const DUMMY_HASH =
  '$argon2id$v=19$m=65536,t=3,p=1$c2FsdHlzYWx0eXNhbHR5$MvJ4rC3YHW1BhVpLTmXoJZmzqXnGxYqkPPHtQmVw8Xo';
