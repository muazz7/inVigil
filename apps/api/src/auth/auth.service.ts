import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  ErrorCode,
  type AuthTokens,
  type JwtClaims,
  type LoginResponse,
  type PublicUser,
} from '@invigil/protocol';
import type { Redis } from 'ioredis';
import { AppError } from '../common/app-error';
import { durationToSeconds, loadEnv } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { LocalAuthProvider } from './local.provider';
import { toPublicUser } from './user.mapper';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class AuthService {
  private readonly env = loadEnv();

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly provider: LocalAuthProvider,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /**
   * Per-IP login throttle. Sliding-window would be nicer; a fixed window is
   * enough to stop credential stuffing on a lab network and has no failure mode
   * that locks a room out mid-exam.
   */
  async assertNotRateLimited(ip: string): Promise<void> {
    const key = `auth:login:${ip}`;
    const attempts = await this.redis.incr(key);
    if (attempts === 1) {
      await this.redis.expire(key, this.env.AUTH_LOGIN_RATE_WINDOW_S);
    }
    if (attempts > this.env.AUTH_LOGIN_RATE_LIMIT) {
      throw new AppError(ErrorCode.AUTH_RATE_LIMITED, {
        retryAfterSeconds: this.env.AUTH_LOGIN_RATE_WINDOW_S,
      });
    }
  }

  async login(
    email: string,
    password: string,
    context: { ip?: string; userAgent?: string },
  ): Promise<LoginResponse> {
    const user = await this.provider.verifyCredentials(email, password);
    if (!user) throw new AppError(ErrorCode.AUTH_INVALID_CREDENTIALS);
    if (user.disabled) throw new AppError(ErrorCode.AUTH_ACCOUNT_DISABLED);

    const tokens = await this.issueTokens(user, randomUUID(), context);
    return { ...tokens, user };
  }

  /**
   * Refresh rotation with reuse detection: presenting a token that has already
   * been revoked means the token leaked, so the whole family is revoked and the
   * holder must sign in again.
   */
  async refresh(
    refreshToken: string,
    context: { ip?: string; userAgent?: string },
  ): Promise<AuthTokens> {
    const tokenHash = sha256(refreshToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!stored) throw new AppError(ErrorCode.AUTH_TOKEN_INVALID);

    if (stored.revokedAt) {
      await this.prisma.refreshToken.updateMany({
        where: { family: stored.family, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new AppError(ErrorCode.AUTH_REFRESH_REUSED);
    }

    if (stored.expiresAt.getTime() < Date.now()) {
      throw new AppError(ErrorCode.AUTH_TOKEN_EXPIRED);
    }
    if (stored.user.disabled) throw new AppError(ErrorCode.AUTH_ACCOUNT_DISABLED);

    await this.prisma.refreshToken.update({
      where: { tokenHash },
      data: { revokedAt: new Date() },
    });

    return this.issueTokens(toPublicUser(stored.user), stored.family, context);
  }

  async logout(refreshToken: string): Promise<void> {
    const tokenHash = sha256(refreshToken);
    const stored = await this.prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (!stored) return;
    await this.prisma.refreshToken.updateMany({
      where: { family: stored.family, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async me(userId: string): Promise<PublicUser> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError(ErrorCode.NOT_FOUND);
    return toPublicUser(user);
  }

  async verifyAccessToken(token: string): Promise<JwtClaims> {
    try {
      return await this.jwt.verifyAsync<JwtClaims>(token, { secret: this.env.JWT_SECRET });
    } catch (err) {
      const expired = err instanceof Error && err.name === 'TokenExpiredError';
      throw new AppError(expired ? ErrorCode.AUTH_TOKEN_EXPIRED : ErrorCode.AUTH_TOKEN_INVALID);
    }
  }

  private async issueTokens(
    user: PublicUser,
    family: string,
    context: { ip?: string; userAgent?: string },
  ): Promise<AuthTokens> {
    const accessTtl = durationToSeconds(this.env.JWT_ACCESS_TTL);
    const refreshTtl = durationToSeconds(this.env.JWT_REFRESH_TTL);

    const accessToken = await this.jwt.signAsync(
      { sub: user.id, email: user.email, role: user.role, name: user.name, fam: family },
      { secret: this.env.JWT_SECRET, expiresIn: accessTtl },
    );

    // The refresh token is opaque random bytes; only its SHA-256 is stored, so
    // a database leak does not hand out sessions.
    const refreshToken = randomBytes(48).toString('base64url');
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(refreshToken),
        family,
        expiresAt: new Date(Date.now() + refreshTtl * 1000),
        ip: context.ip ?? null,
        userAgent: context.userAgent ?? null,
      },
    });

    return { accessToken, refreshToken, expiresIn: accessTtl };
  }
}
