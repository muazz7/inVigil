import { z } from 'zod';
import { IdSchema, Sha256Schema } from './common';

/**
 * Judge contracts (P1-02). Everything downstream depends only on these types
 * and on the `Runner` interface, so `LocalRunner` → `Judge0Runner` →
 * `SandboxRunner` is a config change, not a refactor.
 */

export const LanguageSchema = z.enum(['c', 'cpp', 'python', 'java']);
export type Language = z.infer<typeof LanguageSchema>;

export const LANGUAGES = LanguageSchema.options;

export const LANGUAGE_LABELS: Record<Language, string> = {
  c: 'C (GCC 13)',
  cpp: 'C++17 (GCC 13)',
  python: 'Python 3.12',
  java: 'Java 21',
};

/** Monaco language ids, so the editor and the judge never disagree. */
export const LANGUAGE_MONACO_ID: Record<Language, string> = {
  c: 'c',
  cpp: 'cpp',
  python: 'python',
  java: 'java',
};

export const LANGUAGE_FILE_EXTENSION: Record<Language, string> = {
  c: 'c',
  cpp: 'cpp',
  python: 'py',
  java: 'java',
};

export const VerdictSchema = z.enum([
  'AC', // accepted
  'WA', // wrong answer
  'TLE', // time limit exceeded
  'MLE', // memory limit exceeded
  'RE', // runtime error
  'CE', // compile error
  'OLE', // output limit exceeded
  'IE', // internal error — never the student's fault
]);
export type Verdict = z.infer<typeof VerdictSchema>;

export const VERDICT_LABELS: Record<Verdict, string> = {
  AC: 'Accepted',
  WA: 'Wrong Answer',
  TLE: 'Time Limit Exceeded',
  MLE: 'Memory Limit Exceeded',
  RE: 'Runtime Error',
  CE: 'Compile Error',
  OLE: 'Output Limit Exceeded',
  IE: 'Internal Error',
};

/** P1-08 output comparison modes. */
export const ComparisonModeSchema = z.enum(['exact', 'trim_trailing', 'token', 'float_epsilon']);
export type ComparisonMode = z.infer<typeof ComparisonModeSchema>;

export const ExecutionModeSchema = z.enum(['run', 'submit']);
export type ExecutionMode = z.infer<typeof ExecutionModeSchema>;

export const ResourceLimitsSchema = z.object({
  /** CPU seconds. Wall clock is enforced at 2× this by `isolate`. */
  cpuSeconds: z.number().positive().max(30),
  memoryKb: z.number().int().positive().max(1_048_576),
  /** Output cap; beyond this the verdict is OLE and output is truncated. */
  outputBytes: z.number().int().positive().default(65_536),
  processes: z.number().int().positive().default(64),
});
export type ResourceLimits = z.infer<typeof ResourceLimitsSchema>;

export const DEFAULT_LIMITS: Record<Language, ResourceLimits> = {
  c: { cpuSeconds: 1, memoryKb: 262_144, outputBytes: 65_536, processes: 64 },
  cpp: { cpuSeconds: 1, memoryKb: 262_144, outputBytes: 65_536, processes: 64 },
  python: { cpuSeconds: 3, memoryKb: 262_144, outputBytes: 65_536, processes: 64 },
  java: { cpuSeconds: 3, memoryKb: 524_288, outputBytes: 65_536, processes: 64 },
};

export const TestCaseInputSchema = z.object({
  id: IdSchema,
  index: z.number().int().nonnegative(),
  isSample: z.boolean(),
  input: z.string(),
  expectedOutput: z.string(),
  points: z.number().nonnegative().default(0),
});
export type TestCaseInput = z.infer<typeof TestCaseInputSchema>;

export const ExecutionRequestSchema = z.object({
  executionId: IdSchema,
  mode: ExecutionModeSchema,
  language: LanguageSchema,
  source: z.string().max(65_536),
  limits: ResourceLimitsSchema,
  comparison: ComparisonModeSchema.default('trim_trailing'),
  /** Only meaningful for float_epsilon. */
  epsilon: z.number().positive().default(1e-6),
  cases: z.array(TestCaseInputSchema).min(1),
  /** Stop at the first non-AC case. True for submit, false for run. */
  stopOnFirstFailure: z.boolean().default(false),
  /** Correlation only — the judge never reads the session. */
  sessionId: IdSchema.optional(),
  problemId: IdSchema.optional(),
});
export type ExecutionRequest = z.infer<typeof ExecutionRequestSchema>;

export const CaseResultSchema = z.object({
  caseId: IdSchema,
  index: z.number().int().nonnegative(),
  verdict: VerdictSchema,
  /** Wall-clock milliseconds as measured by `isolate`. */
  wallMs: z.number().int().nonnegative(),
  cpuMs: z.number().int().nonnegative(),
  peakMemoryKb: z.number().int().nonnegative(),
  exitCode: z.number().int().nullable(),
  /** `isolate` kill reason: TO | SG | RE | XX, when it killed the box. */
  killReason: z.enum(['TO', 'SG', 'RE', 'XX']).nullable(),
  signal: z.number().int().nullable(),
  /** Truncated to the output cap, and only ever shown for sample cases. */
  stdout: z.string().optional(),
  stderr: z.string().optional(),
  truncated: z.boolean().default(false),
  pointsAwarded: z.number().nonnegative().default(0),
});
export type CaseResult = z.infer<typeof CaseResultSchema>;

export const ExecutionResultSchema = z.object({
  executionId: IdSchema,
  verdict: VerdictSchema,
  /** Path-scrubbed (`/box/main.cpp` → `main.cpp`) before it reaches a student. */
  compileOutput: z.string().nullable(),
  compileMs: z.number().int().nonnegative(),
  cases: z.array(CaseResultSchema),
  casesPassed: z.number().int().nonnegative(),
  casesTotal: z.number().int().nonnegative(),
  score: z.number().nonnegative(),
  maxScore: z.number().nonnegative(),
  totalWallMs: z.number().int().nonnegative(),
  maxPeakMemoryKb: z.number().int().nonnegative(),
  /** True when the result came from the P1-10 Redis cache. */
  cached: z.boolean().default(false),
  runnerName: z.string(),
  finishedAt: z.string(),
});
export type ExecutionResult = z.infer<typeof ExecutionResultSchema>;

/** Cache key input (P1-10): `exec:{sha256(source|lang|testsetVersion)}`. */
export const ExecutionCacheKeySchema = z.object({
  sourceSha256: Sha256Schema,
  language: LanguageSchema,
  testsetVersion: z.number().int().nonnegative(),
});

export interface RunnerHealth {
  pool: Record<Language, number>;
  runnerName: string;
  ready: boolean;
}

/**
 * The one seam between the platform and however code actually gets run.
 * Implementations: LocalRunner (dev only, enforced at boot), Judge0Runner
 * (schedule hedge), SandboxRunner (gVisor + isolate, production).
 */
export interface Runner {
  readonly name: string;
  execute(req: ExecutionRequest): Promise<ExecutionResult>;
  warmup(lang: Language, n: number): Promise<void>;
  health(): Promise<RunnerHealth>;
}
