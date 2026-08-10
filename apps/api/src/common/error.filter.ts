import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Injectable,
} from '@nestjs/common';
import { type ApiError, ErrorCode, ERROR_MESSAGES } from '@invigil/protocol';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Logger } from 'nestjs-pino';
import { ZodError } from 'zod';
import { AppError } from './app-error';

/**
 * Global exception filter: every failure leaves the process as a protocol
 * `ApiError` with a request id, and nothing else. Unexpected errors are logged
 * in full and returned as a bare INTERNAL.
 */
@Catch()
@Injectable()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();
    const request = ctx.getRequest<FastifyRequest>();
    const requestId = request.id as string | undefined;

    const { status, body } = this.toApiError(exception, requestId);

    if (status >= 500) {
      this.logger.error(
        { err: exception, requestId, path: request.url },
        'unhandled error serving request',
      );
    } else {
      this.logger.warn({ code: body.code, requestId, path: request.url, status }, 'request failed');
    }

    void reply.status(status).send(body);
  }

  private toApiError(
    exception: unknown,
    requestId: string | undefined,
  ): { status: number; body: ApiError } {
    if (exception instanceof AppError) {
      return {
        status: exception.status,
        body: {
          code: exception.code,
          message: exception.message,
          ...(exception.details ? { details: exception.details } : {}),
          ...(requestId ? { requestId } : {}),
        },
      };
    }

    if (exception instanceof ZodError) {
      const details: Record<string, string> = {};
      for (const issue of exception.issues) {
        details[issue.path.join('.') || '(root)'] = issue.message;
      }
      return {
        status: 400,
        body: {
          code: ErrorCode.VALIDATION_FAILED,
          message: ERROR_MESSAGES.VALIDATION_FAILED,
          details,
          ...(requestId ? { requestId } : {}),
        },
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code =
        status === 404
          ? ErrorCode.NOT_FOUND
          : status === 403
            ? ErrorCode.FORBIDDEN_ROLE
            : status === 401
              ? ErrorCode.AUTH_TOKEN_INVALID
              : status < 500
                ? ErrorCode.VALIDATION_FAILED
                : ErrorCode.INTERNAL;
      return {
        status,
        body: {
          code,
          message: ERROR_MESSAGES[code],
          ...(requestId ? { requestId } : {}),
        },
      };
    }

    return {
      status: 500,
      body: {
        code: ErrorCode.INTERNAL,
        message: ERROR_MESSAGES.INTERNAL,
        ...(requestId ? { requestId } : {}),
      },
    };
  }
}
