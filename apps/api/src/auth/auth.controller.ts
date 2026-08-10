import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import {
  type AuthTokens,
  type JwtClaims,
  LoginRequestSchema,
  type LoginResponse,
  type PublicUser,
  RefreshRequestSchema,
} from '@invigil/protocol';
import type { FastifyRequest } from 'fastify';
import { AuthService } from './auth.service';
import { CurrentUser } from './current-user.decorator';
import { Public } from './public.decorator';
import { zodPipe } from '../common/zod.pipe';

@Controller('api/v1/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(zodPipe(LoginRequestSchema)) body: { email: string; password: string },
    @Req() request: FastifyRequest,
  ): Promise<LoginResponse> {
    await this.auth.assertNotRateLimited(request.ip);
    return this.auth.login(body.email, body.password, {
      ip: request.ip,
      userAgent: request.headers['user-agent'],
    });
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Body(zodPipe(RefreshRequestSchema)) body: { refreshToken: string },
    @Req() request: FastifyRequest,
  ): Promise<AuthTokens> {
    return this.auth.refresh(body.refreshToken, {
      ip: request.ip,
      userAgent: request.headers['user-agent'],
    });
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Body(zodPipe(RefreshRequestSchema)) body: { refreshToken: string }): Promise<void> {
    await this.auth.logout(body.refreshToken);
  }

  @Get('me')
  async me(@CurrentUser() user: JwtClaims): Promise<PublicUser> {
    return this.auth.me(user.sub);
  }
}
