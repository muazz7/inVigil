import { z } from 'zod';
import { ExecutionRequestSchema } from './judge';

/**
 * Queue contracts (P1-06). The API is the only producer and the judge worker
 * the only consumer, but both need the same names and the same job shape, so
 * they live here rather than in either app.
 */

/**
 * The development plan (P1-06) calls these `exec:run` and `exec:submit`, but
 * BullMQ rejects a colon in a queue name — it uses `:` as its own Redis key
 * separator, so the name would collide with its internal key structure. The
 * hyphenated form is the same two queues with the same semantics.
 */
export const QUEUE_RUN = 'exec-run';
export const QUEUE_SUBMIT = 'exec-submit';

export type QueueName = typeof QUEUE_RUN | typeof QUEUE_SUBMIT;

export const ExecutionJobSchema = z.object({
  request: ExecutionRequestSchema,
  /** Correlation id carried through the logs from API to worker and back. */
  requestId: z.string().optional(),
  enqueuedAt: z.string(),
});
export type ExecutionJob = z.infer<typeof ExecutionJobSchema>;

/**
 * Per-queue policy from P1-06.
 *
 * `run` is interactive: a stale result is useless, so it expires quickly and is
 * never retried. `submit` is the record: it retries once, keeps its result for
 * long enough to survive a worker restart, and dead-letters rather than
 * vanishing.
 */
export const QUEUE_OPTIONS = {
  [QUEUE_RUN]: {
    priority: 1,
    ttlMs: 30_000,
    attempts: 1,
    removeOnCompleteSeconds: 300,
  },
  [QUEUE_SUBMIT]: {
    priority: 5,
    ttlMs: 300_000,
    attempts: 2,
    removeOnCompleteSeconds: 86_400,
  },
} as const;

/** Interactive-run guard rails (P1-11). */
export const EXEC_MAX_IN_FLIGHT_PER_STUDENT = 1;
export const EXEC_COOLDOWN_MS = 3_000;

/** Redis key for the P1-10 result cache. */
export function executionCacheKey(
  sourceSha256: string,
  language: string,
  testsetVersion: number,
): string {
  return `exec:${language}:${testsetVersion}:${sourceSha256}`;
}

export const EXECUTION_CACHE_TTL_SECONDS = 3_600;
