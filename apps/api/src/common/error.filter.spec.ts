import { HttpException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ZodError, z } from 'zod';
import { AppError } from './app-error';
import { GlobalExceptionFilter } from './error.filter';

/**
 * The filter is the last thing between an exception and a student's screen.
 * Two properties matter: nothing leaks, and a client mistake is never reported
 * as a server fault (which would otherwise pollute error-rate alerting).
 */
function runFilter(exception: unknown): { status: number; body: Record<string, unknown> } {
  const logger = { error: vi.fn(), warn: vi.fn() };
  const filter = new GlobalExceptionFilter(logger as never);

  let status = 0;
  let body: Record<string, unknown> = {};
  const reply = {
    status(code: number) {
      status = code;
      return this;
    },
    send(payload: Record<string, unknown>) {
      body = payload;
      return this;
    },
  };

  filter.catch(exception, {
    switchToHttp: () => ({
      getResponse: () => reply,
      getRequest: () => ({ id: 'req-1', url: '/api/v1/thing' }),
    }),
  } as never);

  return { status, body };
}

describe('AppError', () => {
  it('keeps its status and protocol code', () => {
    const { status, body } = runFilter(new AppError('SESSION_EXPIRED'));
    expect(status).toBe(410);
    expect(body.code).toBe('SESSION_EXPIRED');
    expect(body.requestId).toBe('req-1');
  });
});

describe('ZodError', () => {
  it('becomes a 400 with per-field detail', () => {
    const schema = z.object({ email: z.string().email() });
    const parsed = schema.safeParse({ email: 'nope' });
    const { status, body } = runFilter(parsed.success ? new Error('x') : parsed.error);

    expect(status).toBe(400);
    expect(body.code).toBe('VALIDATION_FAILED');
    expect((body.details as Record<string, string>).email).toBeTruthy();
  });

  it('handles a ZodError with no issues without throwing', () => {
    const { status } = runFilter(new ZodError([]));
    expect(status).toBe(400);
  });
});

describe('Fastify errors raised before the handler', () => {
  // Regression: these used to fall through to INTERNAL, so an empty JSON body
  // — a client mistake — was logged and alerted on as a 500.
  it('maps an empty JSON body to 400, not 500', () => {
    const { status, body } = runFilter({
      code: 'FST_ERR_CTP_EMPTY_JSON_BODY',
      statusCode: 400,
      message: "Body cannot be empty when content-type is set to 'application/json'",
      name: 'FastifyError',
    });

    expect(status).toBe(400);
    expect(body.code).toBe('VALIDATION_FAILED');
  });

  it('maps an oversized body to 413', () => {
    const { status, body } = runFilter({
      code: 'FST_ERR_CTP_BODY_TOO_LARGE',
      statusCode: 413,
      message: 'Request body is too large',
      name: 'FastifyError',
    });

    expect(status).toBe(413);
    expect(body.code).toBe('EXEC_SOURCE_TOO_LARGE');
  });

  it('still treats a Fastify 5xx as a genuine server fault', () => {
    const { status, body } = runFilter({
      code: 'FST_ERR_SOMETHING_INTERNAL',
      statusCode: 500,
      message: 'internal',
      name: 'FastifyError',
    });

    expect(status).toBe(500);
    expect(body.code).toBe('INTERNAL');
  });

  it('does not mistake an ordinary object with a statusCode for a Fastify error', () => {
    const { status } = runFilter({ statusCode: 400, message: 'not fastify' });
    expect(status).toBe(500);
  });
});

describe('unknown failures', () => {
  it('become a bare INTERNAL with no stack', () => {
    const { status, body } = runFilter(new Error('database exploded: password=hunter2'));
    expect(status).toBe(500);
    expect(body.code).toBe('INTERNAL');
    expect(JSON.stringify(body)).not.toContain('hunter2');
    expect(body).not.toHaveProperty('stack');
  });

  it('maps a NestJS 404 to the protocol NOT_FOUND', () => {
    const { status, body } = runFilter(new HttpException('nope', 404));
    expect(status).toBe(404);
    expect(body.code).toBe('NOT_FOUND');
  });
});
