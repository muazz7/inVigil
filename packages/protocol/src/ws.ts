import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema } from './common';
import { ErrorCodeSchema } from './errors';
import { EventBatchSchema } from './events';
import { ExecutionResultSchema } from './judge';
import { FreezeReasonSchema } from './events';
import { LiveSessionStateSchema } from './session';

/**
 * WebSocket frames, both directions (P3-12). One discriminated union per
 * direction so an unhandled frame is a compile error, not a silent drop.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Client → server
// ─────────────────────────────────────────────────────────────────────────────

export const ClientFrameSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hello'),
    /** One-time ticket minted by the API and redeemed here exactly once. */
    ticket: z.string(),
    sessionId: IdSchema,
    /** Last batch the client knows the server accepted, for resend-by-seq. */
    lastAckedBatchSeq: z.number().int().nonnegative().nullable(),
    recorderVersion: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('heartbeat'),
    at: IsoDateTimeSchema,
    /** Display-only; the server keeps the authoritative clock. */
    clientNow: IsoDateTimeSchema,
  }),
  z.object({
    type: z.literal('event_batch'),
    batch: EventBatchSchema,
  }),
  z.object({
    type: z.literal('ack_command'),
    commandId: z.string(),
    applied: z.boolean(),
  }),
]);
export type ClientFrame = z.infer<typeof ClientFrameSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Server → client
// ─────────────────────────────────────────────────────────────────────────────

export const ServerFrameSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hello_ack'),
    sessionId: IdSchema,
    serverNow: IsoDateTimeSchema,
    endsAt: IsoDateTimeSchema.nullable(),
    /** Where the server thinks the chain is, so the client can resume. */
    lastBatchSeq: z.number().int().nonnegative().nullable(),
    heartbeatMs: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('batch_ack'),
    batchSeq: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal('batch_reject'),
    batchSeq: z.number().int().nonnegative(),
    code: ErrorCodeSchema,
  }),
  z.object({
    /** 30-second clock re-sync (P2-06). */
    type: z.literal('time_sync'),
    serverNow: IsoDateTimeSchema,
    endsAt: IsoDateTimeSchema.nullable(),
  }),
  z.object({
    type: z.literal('execution_result'),
    result: ExecutionResultSchema,
  }),
  z.object({
    /** Server-commanded lockdown state change (P3-16). */
    type: z.literal('command'),
    commandId: z.string(),
    command: z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('freeze'),
        reason: FreezeReasonSchema,
        message: z.string(),
      }),
      z.object({ kind: z.literal('unfreeze') }),
      z.object({
        kind: z.literal('warn'),
        message: z.string(),
        warningNumber: z.number().int().positive(),
        warningsRemaining: z.number().int().nonnegative(),
      }),
      z.object({ kind: z.literal('extend'), newEndsAt: IsoDateTimeSchema }),
      z.object({ kind: z.literal('force_submit'), message: z.string() }),
      z.object({ kind: z.literal('revoke'), message: z.string() }),
    ]),
  }),
  z.object({
    type: z.literal('error'),
    code: ErrorCodeSchema,
    message: z.string(),
    /** True when the client should stop retrying and show the message. */
    fatal: z.boolean().default(false),
  }),
]);
export type ServerFrame = z.infer<typeof ServerFrameSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Dashboard channel (P4-01) — aggregate diffs only, never raw student deltas
// ─────────────────────────────────────────────────────────────────────────────

export const DashboardFrameSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('snapshot'),
    examId: IdSchema,
    serverNow: IsoDateTimeSchema,
    sessions: z.array(LiveSessionStateSchema),
  }),
  z.object({
    /** Debounced to one frame per 250 ms across the whole room. */
    type: z.literal('diff'),
    examId: IdSchema,
    serverNow: IsoDateTimeSchema,
    changed: z.array(LiveSessionStateSchema.partial().required({ sessionId: true })),
  }),
]);
export type DashboardFrame = z.infer<typeof DashboardFrameSchema>;

export const WS_TICKET_TTL_SECONDS = 30;
export const WS_MAX_OUTBOUND_BYTES = 1_048_576;
export const HEARTBEAT_INTERVAL_MS = 5_000;
export const TELEMETRY_BATCH_MS = 500;
export const DASHBOARD_DEBOUNCE_MS = 250;
