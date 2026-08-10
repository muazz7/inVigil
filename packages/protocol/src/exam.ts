import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema } from './common';
import { ComparisonModeSchema, LanguageSchema, ResourceLimitsSchema } from './judge';
import { LockdownPolicySchema } from './lockdown';

/** Course, exam, problem and test-case contracts (Phase 2 authoring). */

export const CourseSchema = z.object({
  id: IdSchema,
  code: z.string().min(2).max(32),
  title: z.string().min(2).max(200),
  term: z.string().max(32),
  ownerId: IdSchema,
  createdAt: IsoDateTimeSchema,
});
export type Course = z.infer<typeof CourseSchema>;

export const CreateCourseRequestSchema = CourseSchema.pick({
  code: true,
  title: true,
  term: true,
});
export type CreateCourseRequest = z.infer<typeof CreateCourseRequestSchema>;

export const EnrolmentRowSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1),
  rollNumber: z.string().min(1).max(32),
});
export type EnrolmentRow = z.infer<typeof EnrolmentRowSchema>;

/** draft → published → running → closed. Transitions are one-way. */
export const ExamStateSchema = z.enum(['DRAFT', 'PUBLISHED', 'RUNNING', 'CLOSED']);
export type ExamState = z.infer<typeof ExamStateSchema>;

export const EXAM_STATE_TRANSITIONS: Record<ExamState, ExamState[]> = {
  DRAFT: ['PUBLISHED'],
  PUBLISHED: ['RUNNING', 'DRAFT'],
  RUNNING: ['CLOSED'],
  CLOSED: [],
};

export const ResultVisibilitySchema = z.enum([
  'HIDDEN', // nothing until the teacher releases
  'SCORE_ONLY',
  'SAMPLE_CASES',
  'FULL', // every case, including hidden ones
]);
export type ResultVisibility = z.infer<typeof ResultVisibilitySchema>;

export const ExamSchema = z.object({
  id: IdSchema,
  courseId: IdSchema,
  title: z.string().min(2).max(200),
  state: ExamStateSchema,
  /** The window in which sessions may be *started*. */
  opensAt: IsoDateTimeSchema,
  closesAt: IsoDateTimeSchema,
  /** Per-student allowance, independent of the window. */
  durationMinutes: z.number().int().positive().max(600),
  allowedLanguages: z.array(LanguageSchema).min(1),
  resultVisibility: ResultVisibilitySchema.default('HIDDEN'),
  lockdownPolicy: LockdownPolicySchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Exam = z.infer<typeof ExamSchema>;

export const CreateExamRequestSchema = ExamSchema.pick({
  courseId: true,
  title: true,
  opensAt: true,
  closesAt: true,
  durationMinutes: true,
  allowedLanguages: true,
}).extend({
  resultVisibility: ResultVisibilitySchema.optional(),
  lockdownPolicy: LockdownPolicySchema.partial().optional(),
});
export type CreateExamRequest = z.infer<typeof CreateExamRequestSchema>;

export const DifficultySchema = z.enum(['EASY', 'MEDIUM', 'HARD']);
export type Difficulty = z.infer<typeof DifficultySchema>;

export const ProblemSchema = z.object({
  id: IdSchema,
  examId: IdSchema,
  index: z.number().int().nonnegative(),
  title: z.string().min(2).max(200),
  /** Markdown, rendered with a sanitiser + KaTeX. Never raw HTML. */
  statementMarkdown: z.string(),
  difficulty: DifficultySchema,
  maxScore: z.number().nonnegative(),
  comparison: ComparisonModeSchema,
  epsilon: z.number().positive().default(1e-6),
  limits: z.record(LanguageSchema, ResourceLimitsSchema),
  /** Per-language starter code shown in the editor at session start. */
  starterCode: z.record(LanguageSchema, z.string()),
  createdAt: IsoDateTimeSchema,
});
export type Problem = z.infer<typeof ProblemSchema>;

export const CreateProblemRequestSchema = ProblemSchema.pick({
  title: true,
  statementMarkdown: true,
  difficulty: true,
  maxScore: true,
}).extend({
  comparison: ComparisonModeSchema.optional(),
  epsilon: z.number().positive().optional(),
  limits: z.record(LanguageSchema, ResourceLimitsSchema).optional(),
  starterCode: z.record(LanguageSchema, z.string()).optional(),
});
export type CreateProblemRequest = z.infer<typeof CreateProblemRequestSchema>;

export const TestCaseSchema = z.object({
  id: IdSchema,
  problemId: IdSchema,
  index: z.number().int().nonnegative(),
  isSample: z.boolean(),
  points: z.number().nonnegative(),
  /** MinIO object keys — contents are not carried in list responses. */
  inputKey: z.string(),
  expectedOutputKey: z.string(),
  inputBytes: z.number().int().nonnegative(),
  expectedOutputBytes: z.number().int().nonnegative(),
});
export type TestCase = z.infer<typeof TestCaseSchema>;

/** P2-05 publish gate — the checklist the UI renders and the API enforces. */
export const PublishCheckIdSchema = z.enum([
  'has_problems',
  'each_problem_has_sample',
  'each_problem_has_hidden_cases',
  'reference_solution_passes',
  'limits_set',
  'window_in_future',
  'lockdown_policy_attached',
  'languages_selected',
]);
export type PublishCheckId = z.infer<typeof PublishCheckIdSchema>;

export const PublishCheckSchema = z.object({
  id: PublishCheckIdSchema,
  label: z.string(),
  passed: z.boolean(),
  detail: z.string().optional(),
});
export type PublishCheck = z.infer<typeof PublishCheckSchema>;

export const PublishGateResultSchema = z.object({
  canPublish: z.boolean(),
  checks: z.array(PublishCheckSchema),
});
export type PublishGateResult = z.infer<typeof PublishGateResultSchema>;

export const MIN_HIDDEN_CASES = 3;
export const MIN_SAMPLE_CASES = 1;
