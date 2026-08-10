import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import {
  CreateExecutionRequestSchema,
  ErrorCode,
  type CreateExecutionRequest,
  type ExecutionResult,
  type JwtClaims,
} from '@invigil/protocol';
import type { FastifyRequest } from 'fastify';
import { AppError } from '../common/app-error';
import { CurrentUser } from '../auth/current-user.decorator';
import { zodPipe } from '../common/zod.pipe';
import { ExecutionsService } from './executions.service';
import { SessionsService } from '../sessions/sessions.service';

@Controller('api/v1/executions')
export class ExecutionsController {
  constructor(
    private readonly executions: ExecutionsService,
    private readonly sessions: SessionsService,
  ) {}

  /**
   * P1-11: accept the work, return the id. Never block the request on the
   * judge — a lab full of students all pressing Run must not hold connections.
   */
  @Post()
  @HttpCode(202)
  async create(
    @Body(zodPipe(CreateExecutionRequestSchema)) body: CreateExecutionRequest,
    @CurrentUser() user: JwtClaims,
    @Req() request: FastifyRequest,
  ): Promise<{ executionId: string; pollUrl: string; cached: boolean }> {
    // The session gate is what enforces the timer: an execution after
    // `ends_at + grace` is rejected, whatever the client believes the time is.
    await this.sessions.assertCanExecute(body.sessionId, user.sub);

    const { executionId, cached } = await this.executions.enqueue(
      body,
      user.sub,
      request.id as string,
    );

    return { executionId, pollUrl: `/api/v1/executions/${executionId}`, cached };
  }

  /** `200` with the result, or `204` while it is still queued or running. */
  @Get(':id')
  async get(
    @Param('id') id: string,
    @CurrentUser() user: JwtClaims,
  ): Promise<ExecutionResult | { pending: true }> {
    const studentId = user.role === 'STUDENT' ? user.sub : null;
    const result = await this.executions.getResult(id, studentId);
    return result ?? { pending: true };
  }
}

/** Kept for the poll-fallback contract; thrown when an id is not a uuid. */
export function assertUuid(value: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new AppError(ErrorCode.VALIDATION_FAILED, { id: 'expected a uuid' });
  }
}
