import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode, type JwtClaims, type Role } from '@invigil/protocol';
import type { FastifyRequest } from 'fastify';
import { AppError } from '../common/app-error';
import { AuthService } from './auth.service';
import { IS_PUBLIC_KEY, ROLES_KEY } from './public.decorator';

/** Anything not marked `@Public()` needs a valid access token. */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<FastifyRequest & { user?: JwtClaims }>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new AppError(ErrorCode.AUTH_TOKEN_INVALID);
    }

    request.user = await this.auth.verifyAccessToken(header.slice('Bearer '.length));
    return true;
  }
}

/** `@Roles('TEACHER','ADMIN')`. Runs after JwtAuthGuard has set `request.user`. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const request = context.switchToHttp().getRequest<FastifyRequest & { user?: JwtClaims }>();
    const role = request.user?.role;
    if (!role || !required.includes(role)) {
      throw new AppError(ErrorCode.FORBIDDEN_ROLE, { required, actual: role ?? null });
    }
    return true;
  }
}
