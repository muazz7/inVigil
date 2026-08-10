import { z } from 'zod';

/**
 * Typed error codes (§4). The UI never shows a raw stack; it shows a message
 * chosen from the code. Adding a code is additive; changing the meaning of an
 * existing one is a breaking change — see CHANGELOG.md.
 */
export const ErrorCode = {
  // ── auth / access ─────────────────────────────────────────────────────────
  AUTH_INVALID_CREDENTIALS: 'AUTH_INVALID_CREDENTIALS',
  AUTH_TOKEN_EXPIRED: 'AUTH_TOKEN_EXPIRED',
  AUTH_TOKEN_INVALID: 'AUTH_TOKEN_INVALID',
  AUTH_REFRESH_REUSED: 'AUTH_REFRESH_REUSED',
  AUTH_RATE_LIMITED: 'AUTH_RATE_LIMITED',
  AUTH_ACCOUNT_DISABLED: 'AUTH_ACCOUNT_DISABLED',
  FORBIDDEN_ROLE: 'FORBIDDEN_ROLE',
  FORBIDDEN_NOT_ENROLLED: 'FORBIDDEN_NOT_ENROLLED',

  // ── generic ───────────────────────────────────────────────────────────────
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL: 'INTERNAL',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',

  // ── exam authoring ────────────────────────────────────────────────────────
  EXAM_NOT_PUBLISHABLE: 'EXAM_NOT_PUBLISHABLE',
  EXAM_WRONG_STATE: 'EXAM_WRONG_STATE',
  TESTCASE_PARSE_FAILED: 'TESTCASE_PARSE_FAILED',
  TESTCASE_REFERENCE_FAILED: 'TESTCASE_REFERENCE_FAILED',

  // ── session / timer ───────────────────────────────────────────────────────
  SESSION_NOT_STARTED: 'SESSION_NOT_STARTED',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  SESSION_ALREADY_SUBMITTED: 'SESSION_ALREADY_SUBMITTED',
  SESSION_FROZEN: 'SESSION_FROZEN',
  SESSION_REVOKED: 'SESSION_REVOKED',
  EXAM_WINDOW_CLOSED: 'EXAM_WINDOW_CLOSED',
  PREFLIGHT_REQUIRED: 'PREFLIGHT_REQUIRED',

  // ── execution ─────────────────────────────────────────────────────────────
  EXEC_SOURCE_TOO_LARGE: 'EXEC_SOURCE_TOO_LARGE',
  EXEC_LANGUAGE_NOT_ALLOWED: 'EXEC_LANGUAGE_NOT_ALLOWED',
  EXEC_IN_FLIGHT: 'EXEC_IN_FLIGHT',
  EXEC_COOLDOWN: 'EXEC_COOLDOWN',
  EXEC_QUEUE_FULL: 'EXEC_QUEUE_FULL',
  EXEC_INTERNAL: 'EXEC_INTERNAL',

  // ── realtime / provenance ─────────────────────────────────────────────────
  WS_TICKET_INVALID: 'WS_TICKET_INVALID',
  WS_TICKET_ALREADY_REDEEMED: 'WS_TICKET_ALREADY_REDEEMED',
  WS_BACKPRESSURE: 'WS_BACKPRESSURE',
  BATCH_CHAIN_BROKEN: 'BATCH_CHAIN_BROKEN',
  BATCH_OUT_OF_ORDER: 'BATCH_OUT_OF_ORDER',
  BATCH_TOO_LARGE: 'BATCH_TOO_LARGE',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export const ErrorCodeSchema = z.enum(Object.values(ErrorCode) as [ErrorCode, ...ErrorCode[]]);

/** The one error body every endpoint returns. No stacks, ever. */
export const ApiErrorSchema = z.object({
  code: ErrorCodeSchema,
  message: z.string(),
  /** Field-level detail for VALIDATION_FAILED, or context for the rest. */
  details: z.record(z.unknown()).optional(),
  requestId: z.string().optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

/** Default HTTP status per code — the exception filter uses this table. */
export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  AUTH_INVALID_CREDENTIALS: 401,
  AUTH_TOKEN_EXPIRED: 401,
  AUTH_TOKEN_INVALID: 401,
  AUTH_REFRESH_REUSED: 401,
  AUTH_RATE_LIMITED: 429,
  AUTH_ACCOUNT_DISABLED: 403,
  FORBIDDEN_ROLE: 403,
  FORBIDDEN_NOT_ENROLLED: 403,

  VALIDATION_FAILED: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  SERVICE_UNAVAILABLE: 503,

  EXAM_NOT_PUBLISHABLE: 422,
  EXAM_WRONG_STATE: 409,
  TESTCASE_PARSE_FAILED: 422,
  TESTCASE_REFERENCE_FAILED: 422,

  SESSION_NOT_STARTED: 409,
  SESSION_EXPIRED: 410,
  SESSION_ALREADY_SUBMITTED: 409,
  SESSION_FROZEN: 423,
  SESSION_REVOKED: 403,
  EXAM_WINDOW_CLOSED: 409,
  PREFLIGHT_REQUIRED: 428,

  EXEC_SOURCE_TOO_LARGE: 413,
  EXEC_LANGUAGE_NOT_ALLOWED: 400,
  EXEC_IN_FLIGHT: 429,
  EXEC_COOLDOWN: 429,
  EXEC_QUEUE_FULL: 503,
  EXEC_INTERNAL: 500,

  WS_TICKET_INVALID: 401,
  WS_TICKET_ALREADY_REDEEMED: 401,
  WS_BACKPRESSURE: 429,
  BATCH_CHAIN_BROKEN: 422,
  BATCH_OUT_OF_ORDER: 409,
  BATCH_TOO_LARGE: 413,
};

/** Student-safe default copy. Never blames the student for infrastructure. */
export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  AUTH_INVALID_CREDENTIALS: 'Incorrect email or password.',
  AUTH_TOKEN_EXPIRED: 'Your session timed out. Please sign in again.',
  AUTH_TOKEN_INVALID: 'Please sign in again.',
  AUTH_REFRESH_REUSED: 'Please sign in again.',
  AUTH_RATE_LIMITED: 'Too many attempts. Try again shortly.',
  AUTH_ACCOUNT_DISABLED: 'This account is disabled. Contact your administrator.',
  FORBIDDEN_ROLE: 'You do not have access to this area.',
  FORBIDDEN_NOT_ENROLLED: 'You are not enrolled in this course.',

  VALIDATION_FAILED: 'Some fields need attention.',
  NOT_FOUND: 'Not found.',
  CONFLICT: 'That conflicts with the current state.',
  RATE_LIMITED: 'Slow down a moment.',
  INTERNAL: 'Something went wrong on our side.',
  SERVICE_UNAVAILABLE: 'A service is temporarily unavailable.',

  EXAM_NOT_PUBLISHABLE: 'This exam does not yet meet the publish checklist.',
  EXAM_WRONG_STATE: 'This action is not allowed in the exam’s current state.',
  TESTCASE_PARSE_FAILED: 'The test-case archive could not be read.',
  TESTCASE_REFERENCE_FAILED: 'The reference solution does not pass these cases.',

  SESSION_NOT_STARTED: 'This exam session has not been started.',
  SESSION_EXPIRED: 'The exam time has ended.',
  SESSION_ALREADY_SUBMITTED: 'This session has already been submitted.',
  SESSION_FROZEN: 'The workspace is paused. Follow the on-screen instructions.',
  SESSION_REVOKED: 'This session was ended by an invigilator.',
  EXAM_WINDOW_CLOSED: 'The exam window is closed.',
  PREFLIGHT_REQUIRED: 'Please complete the system check first.',

  EXEC_SOURCE_TOO_LARGE: 'Your program is too large to submit.',
  EXEC_LANGUAGE_NOT_ALLOWED: 'That language is not allowed for this exam.',
  EXEC_IN_FLIGHT: 'A run is already in progress.',
  EXEC_COOLDOWN: 'Please wait a moment before running again.',
  EXEC_QUEUE_FULL: 'Runs are queued right now — your work is safe.',
  EXEC_INTERNAL: 'The run could not be completed. Your work is safe.',

  WS_TICKET_INVALID: 'Reconnecting…',
  WS_TICKET_ALREADY_REDEEMED: 'Reconnecting…',
  WS_BACKPRESSURE: 'Reconnecting…',
  BATCH_CHAIN_BROKEN: 'Recording error — reported to the invigilator.',
  BATCH_OUT_OF_ORDER: 'Recording error — reported to the invigilator.',
  BATCH_TOO_LARGE: 'Recording error — reported to the invigilator.',
};

export function apiError(
  code: ErrorCode,
  details?: Record<string, unknown>,
  message?: string,
): ApiError {
  const base: ApiError = { code, message: message ?? ERROR_MESSAGES[code] };
  return details ? { ...base, details } : base;
}
