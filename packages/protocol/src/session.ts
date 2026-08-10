import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema } from './common';
import { LanguageSchema, VerdictSchema } from './judge';
import { CapabilityProfileSchema, LockdownPolicySchema, PreflightCheckSchema } from './lockdown';

/** Session lifecycle and the server-authoritative timer (P2-06). */

export const SessionStateSchema = z.enum([
  'CREATED',
  'PREFLIGHT_PASSED',
  'ACTIVE',
  'FROZEN',
  'SUBMITTED',
  'EXPIRED',
  'REVOKED',
]);
export type SessionState = z.infer<typeof SessionStateSchema>;

export const ConcernLevelSchema = z.enum(['NONE', 'LOW', 'MEDIUM', 'HIGH']);
export type ConcernLevel = z.infer<typeof ConcernLevelSchema>;

export const SessionSchema = z.object({
  id: IdSchema,
  examId: IdSchema,
  studentId: IdSchema,
  state: SessionStateSchema,
  /** Written exactly once by the idempotent start endpoint. */
  startedAt: IsoDateTimeSchema.nullable(),
  /** startedAt + duration (+ any audited extension). The only deadline. */
  endsAt: IsoDateTimeSchema.nullable(),
  submittedAt: IsoDateTimeSchema.nullable(),
  extensionMinutes: z.number().int().default(0),
  currentProblemId: IdSchema.nullable(),
  warningsIssued: z.number().int().nonnegative().default(0),
  createdAt: IsoDateTimeSchema,
});
export type Session = z.infer<typeof SessionSchema>;

/**
 * The response the exam shell renders its clock from. The client shows
 * `endsAt − serverNow` and re-syncs on every `time_sync` frame; it never
 * trusts its own clock.
 */
export const SessionViewSchema = SessionSchema.extend({
  serverNow: IsoDateTimeSchema,
  remainingMs: z.number().int(),
  lockdownPolicy: LockdownPolicySchema,
  exam: z.object({
    id: IdSchema,
    title: z.string(),
    durationMinutes: z.number().int().positive(),
    allowedLanguages: z.array(LanguageSchema),
  }),
  problems: z.array(
    z.object({
      id: IdSchema,
      index: z.number().int().nonnegative(),
      title: z.string(),
      maxScore: z.number().nonnegative(),
      answered: z.boolean(),
    }),
  ),
});
export type SessionView = z.infer<typeof SessionViewSchema>;

export const StartSessionRequestSchema = z.object({
  preflight: z.object({
    checks: z.array(PreflightCheckSchema),
    capabilities: CapabilityProfileSchema,
  }),
  consent: z.object({
    accepted: z.literal(true),
    policyVersion: z.string(),
  }),
});
export type StartSessionRequest = z.infer<typeof StartSessionRequestSchema>;

export const DraftSchema = z.object({
  sessionId: IdSchema,
  problemId: IdSchema,
  language: LanguageSchema,
  source: z.string().max(65_536),
  /** Monotonic; reconciliation on mount takes the newer of local vs server. */
  version: z.number().int().nonnegative(),
  updatedAt: IsoDateTimeSchema,
});
export type Draft = z.infer<typeof DraftSchema>;

export const SaveDraftRequestSchema = DraftSchema.pick({
  language: true,
  source: true,
  version: true,
});
export type SaveDraftRequest = z.infer<typeof SaveDraftRequestSchema>;

export const SubmissionSchema = z.object({
  id: IdSchema,
  sessionId: IdSchema,
  problemId: IdSchema,
  language: LanguageSchema,
  source: z.string(),
  verdict: VerdictSchema.nullable(),
  score: z.number().nonnegative(),
  maxScore: z.number().nonnegative(),
  casesPassed: z.number().int().nonnegative(),
  casesTotal: z.number().int().nonnegative(),
  isFinal: z.boolean(),
  submittedAt: IsoDateTimeSchema,
  gradedAt: IsoDateTimeSchema.nullable(),
});
export type Submission = z.infer<typeof SubmissionSchema>;

export const CreateExecutionRequestSchema = z.object({
  sessionId: IdSchema,
  problemId: IdSchema,
  language: LanguageSchema,
  source: z.string().max(65_536),
  mode: z.enum(['run', 'submit']),
});
export type CreateExecutionRequest = z.infer<typeof CreateExecutionRequestSchema>;

export const CreateExecutionResponseSchema = z.object({
  executionId: IdSchema,
  /** Result arrives over WS; this is the poll fallback path. */
  pollUrl: z.string(),
});
export type CreateExecutionResponse = z.infer<typeof CreateExecutionResponseSchema>;

/** Compact per-session state the dashboard subscribes to (P4-01). */
export const LiveSessionStateSchema = z.object({
  sessionId: IdSchema,
  studentId: IdSchema,
  studentName: z.string(),
  state: SessionStateSchema,
  currentProblemIndex: z.number().int().nonnegative().nullable(),
  awayNow: z.boolean(),
  violationsCount: z.number().int().nonnegative(),
  warningsIssued: z.number().int().nonnegative(),
  lastSeenAt: IsoDateTimeSchema,
  remainingMs: z.number().int(),
  concern: ConcernLevelSchema,
  lastVerdict: VerdictSchema.nullable(),
});
export type LiveSessionState = z.infer<typeof LiveSessionStateSchema>;

export const InvigilatorActionRequestSchema = z.object({
  kind: z.enum(['WARN', 'FREEZE', 'UNFREEZE', 'EXTEND', 'FORCE_SUBMIT', 'REVOKE']),
  /** Mandatory. The audit trail is what protects the staff and the student. */
  reason: z.string().min(3).max(500),
  extendMinutes: z.number().int().min(1).max(180).optional(),
});
export type InvigilatorActionRequest = z.infer<typeof InvigilatorActionRequestSchema>;
