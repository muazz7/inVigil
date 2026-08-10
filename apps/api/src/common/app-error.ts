import { ERROR_HTTP_STATUS, ERROR_MESSAGES, type ErrorCode } from '@invigil/protocol';

/**
 * The only error type the application throws on purpose. The global filter
 * turns it into the protocol's `ApiError` body; nothing else ever reaches a
 * client (§4: the UI never shows a raw stack).
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: ErrorCode, details?: Record<string, unknown>, message?: string) {
    super(message ?? ERROR_MESSAGES[code]);
    this.name = 'AppError';
    this.code = code;
    this.status = ERROR_HTTP_STATUS[code];
    this.details = details;
  }
}
