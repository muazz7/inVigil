import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { JwtClaims } from '@invigil/protocol';
import type { FastifyRequest } from 'fastify';

/** `@CurrentUser() user: JwtClaims` — populated by JwtAuthGuard. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): JwtClaims => {
    const request = ctx.switchToHttp().getRequest<FastifyRequest & { user?: JwtClaims }>();
    if (!request.user) {
      throw new Error('CurrentUser used on a route that is not behind JwtAuthGuard');
    }
    return request.user;
  },
);
