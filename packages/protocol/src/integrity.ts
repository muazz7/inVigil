import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema, Sha256Schema } from './common';

/**
 * The output side of the Activity Monitoring Charter: the §2.1-C work-product
 * metrics, the integrity index, and the shape of the Session Activity Report
 * (§2.2). Defined in Phase 0 so P4-05/06/07 have a target that the report UI
 * and the feature extractor cannot drift apart from.
 *
 * The rule that never bends: no field in here changes a grade by itself.
 */

// ─────────────────────────────────────────────────────────────────────────────
// §2.1-C work-product metrics
// ─────────────────────────────────────────────────────────────────────────────

export const WorkProductMetricsSchema = z.object({
  /** Inserted chars whose delta had ≥1 correlated keydown within 250 ms. */
  manualChars: z.number().int().nonnegative(),
  /** Inserted chars with no correlated keystroke. Reported, not accused. */
  syntheticChars: z.number().int().nonnegative(),
  /** The subset of synthetic attributable to a Monaco suggestion accept. */
  autocompleteChars: z.number().int().nonnegative(),
  /** Characters that came from the teacher's starter code. */
  starterChars: z.number().int().nonnegative(),
  deletedChars: z.number().int().nonnegative(),
  finalChars: z.number().int().nonnegative(),

  /** manualChars / (finalChars − starterChars). The headline number. */
  manualRatio: z.number().min(0).max(1),
  /** deletedChars / manualChars. High is normal development, not suspicion. */
  churnRatio: z.number().nonnegative(),
  backspaceRatio: z.number().min(0).max(1),
  /** Characters per minute over the active (non-idle) time. */
  typingRate: z.number().nonnegative(),
  /** Largest uninterrupted insert run and when it happened. */
  longestBurst: z.object({
    chars: z.number().int().nonnegative(),
    atMs: z.number().int().nonnegative(),
    durationMs: z.number().int().nonnegative(),
  }),
  /** Fraction of deltas whose offset ≥ the previous delta's offset. */
  linearityIndex: z.number().min(0).max(1),
});
export type WorkProductMetrics = z.infer<typeof WorkProductMetricsSchema>;

export const PerProblemMetricsSchema = WorkProductMetricsSchema.extend({
  problemId: IdSchema,
  problemTitle: z.string(),
  language: z.string().nullable(),
  activeMs: z.number().int().nonnegative(),
  runs: z.number().int().nonnegative(),
  runVerdicts: z.record(z.number().int().nonnegative()),
  submissions: z.number().int().nonnegative(),
  finalVerdict: z.string().nullable(),
  finalScore: z.number().nonnegative(),
  maxScore: z.number().nonnegative(),
});
export type PerProblemMetrics = z.infer<typeof PerProblemMetricsSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// §2.2 report sections
// ─────────────────────────────────────────────────────────────────────────────

/** Section 2 — the six at-a-glance tiles. */
export const AtAGlanceSchema = z.object({
  manualRatio: z.number().min(0).max(1),
  pasteAttempts: z.number().int().nonnegative(),
  windowExits: z.number().int().nonnegative(),
  totalAwayMs: z.number().int().nonnegative(),
  escapeAttempts: z.number().int().nonnegative(),
  runs: z.number().int().nonnegative(),
  submits: z.number().int().nonnegative(),
});
export type AtAGlance = z.infer<typeof AtAGlanceSchema>;

/** Sections 4 and 5 — every row timestamped to the second, linking to replay. */
export const ReportLogRowSchema = z.object({
  atMs: z.number().int().nonnegative(),
  at: IsoDateTimeSchema,
  /** Plain English, already formatted for the teacher. */
  what: z.string(),
  outcome: z.string(),
  eventSeq: z.number().int().nonnegative(),
  eventType: z.string(),
});
export type ReportLogRow = z.infer<typeof ReportLogRowSchema>;

/** Section 3 — the timeline strip. */
export const TimelineSchema = z.object({
  bucketMs: z.number().int().positive(),
  /** Chars typed per bucket — the sparkline. */
  typingRate: z.array(z.number().int().nonnegative()),
  awayPeriods: z.array(
    z.object({ fromMs: z.number().int(), toMs: z.number().int(), kind: z.string() }),
  ),
  markers: z.array(
    z.object({
      atMs: z.number().int().nonnegative(),
      kind: z.enum(['paste', 'fullscreen_exit', 'run', 'submit', 'escape', 'flag']),
      label: z.string(),
      eventSeq: z.number().int().nonnegative(),
    }),
  ),
});
export type Timeline = z.infer<typeof TimelineSchema>;

/**
 * Section 7 — flags in plain English (P4-07). A flag always carries the numbers
 * and the baseline it is compared against, and always links to a replay offset.
 * Never emit a flag a teacher cannot verify in the replay in under 30 seconds.
 */
export const IntegrityFlagSchema = z.object({
  id: z.string(),
  /** Template id, so wording can improve without losing comparability. */
  template: z.string(),
  severity: z.enum(['info', 'notice', 'concern']),
  atMs: z.number().int().nonnegative(),
  sentence: z.string(),
  /** The numbers used in `sentence`, for the CSV and for re-rendering. */
  evidence: z.record(z.union([z.string(), z.number(), z.boolean()])),
  replayAtMs: z.number().int().nonnegative(),
  problemId: IdSchema.nullable(),
});
export type IntegrityFlag = z.infer<typeof IntegrityFlagSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Section 8 — the integrity index
// ─────────────────────────────────────────────────────────────────────────────

export const IntegrityBandSchema = z.enum(['CLEAR', 'OBSERVE', 'REVIEW', 'ESCALATE']);
export type IntegrityBand = z.infer<typeof IntegrityBandSchema>;

export const INTEGRITY_BAND_THRESHOLDS: Record<IntegrityBand, number> = {
  CLEAR: 0,
  OBSERVE: 20,
  REVIEW: 35,
  ESCALATE: 65,
};

export function bandFor(index: number): IntegrityBand {
  if (index >= INTEGRITY_BAND_THRESHOLDS.ESCALATE) return 'ESCALATE';
  if (index >= INTEGRITY_BAND_THRESHOLDS.REVIEW) return 'REVIEW';
  if (index >= INTEGRITY_BAND_THRESHOLDS.OBSERVE) return 'OBSERVE';
  return 'CLEAR';
}

/**
 * Weights are versioned and stored with every report, so a report generated in
 * March is still explainable in September after the weights changed.
 */
export const IntegrityWeightsSchema = z.object({
  version: z.string().default('v1'),
  lowManualRatio: z.number().default(28),
  pasteAttempt: z.number().default(6),
  syntheticInsertBurst: z.number().default(10),
  awayThenBurst: z.number().default(14),
  escapeAttempt: z.number().default(2),
  fullscreenExit: z.number().default(5),
  devtoolsSuspected: z.number().default(8),
  telemetryGapUnexplained: z.number().default(18),
  screensChanged: z.number().default(6),
  highLinearity: z.number().default(8),
  /** Caps so no single signal can max the index on its own. */
  perSignalCap: z.number().default(30),
  maxIndex: z.number().default(100),
});
export type IntegrityWeights = z.infer<typeof IntegrityWeightsSchema>;

export const DEFAULT_INTEGRITY_WEIGHTS: IntegrityWeights = IntegrityWeightsSchema.parse({});

export const INTEGRITY_DISCLAIMER =
  'This is an evidence summary, not a finding of misconduct. No section of this report changes a grade by itself.';

// ─────────────────────────────────────────────────────────────────────────────
// The whole report
// ─────────────────────────────────────────────────────────────────────────────

export const SessionActivityReportSchema = z.object({
  /** Bumped when the extractor changes, so old sessions can be re-analysed. */
  analysisVersion: z.number().int().positive(),
  weightsVersion: z.string(),
  generatedAt: IsoDateTimeSchema,

  // 1. header
  header: z.object({
    sessionId: IdSchema,
    studentName: z.string(),
    studentRoll: z.string().nullable(),
    examTitle: z.string(),
    startedAt: IsoDateTimeSchema.nullable(),
    endedAt: IsoDateTimeSchema.nullable(),
    usedMs: z.number().int().nonnegative(),
    allowedMs: z.number().int().nonnegative(),
    browser: z.string(),
    os: z.string(),
    fullscreenHeld: z.boolean(),
    keyboardLockHeld: z.boolean(),
    screensAtStart: z.number().int().min(1),
    seb: z.boolean(),
    accommodations: z.boolean(),
  }),

  // 2–8
  atAGlance: AtAGlanceSchema,
  timeline: TimelineSchema,
  escapeLog: z.array(ReportLogRowSchema),
  inputIntegrityLog: z.array(ReportLogRowSchema),
  perProblem: z.array(PerProblemMetricsSchema),
  overall: WorkProductMetricsSchema,
  flags: z.array(IntegrityFlagSchema),

  integrityIndex: z.number().min(0).max(100),
  band: IntegrityBandSchema,
  chainVerified: z.boolean(),
  headHash: Sha256Schema.nullable(),
  disclaimer: z.literal(INTEGRITY_DISCLAIMER).default(INTEGRITY_DISCLAIMER),

  reviewedBy: z.string().nullable().default(null),
  reviewedAt: IsoDateTimeSchema.nullable().default(null),
});
export type SessionActivityReport = z.infer<typeof SessionActivityReportSchema>;

export const ANALYSIS_VERSION = 1;
