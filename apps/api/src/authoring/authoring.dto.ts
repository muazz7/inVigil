import type { Difficulty, ExamState, Language, ResultVisibility } from '@invigil/protocol';

/**
 * Response shapes for the authoring endpoints.
 *
 * These exist so no Prisma row type ever reaches the wire. That keeps the HTTP
 * contract stable across schema changes, keeps `Decimal` out of JSON, and
 * avoids leaking columns (like a password hash on a related user) by accident.
 */

export interface CourseDto {
  id: string;
  code: string;
  title: string;
  term: string;
  createdAt: string;
}

export interface ExamSummaryDto {
  id: string;
  courseId: string;
  title: string;
  state: ExamState;
  opensAt: string;
  closesAt: string;
  durationMinutes: number;
  allowedLanguages: Language[];
  resultVisibility: ResultVisibility;
  publishedAt: string | null;
  problemCount: number;
  sessionCount: number;
}

export interface ProblemSummaryDto {
  id: string;
  examId: string;
  index: number;
  title: string;
  difficulty: Difficulty;
  maxScore: number;
  comparison: string;
  epsilon: number;
  testsetVersion: number;
  testCaseCount: number;
  referenceSolutions: { language: Language; lastVerdict: string | null }[];
}

export interface ProblemDetailDto extends ProblemSummaryDto {
  statementMarkdown: string;
  limits: Record<string, unknown>;
  starterCode: Record<string, string>;
}

export interface ExamDetailDto extends ExamSummaryDto {
  problems: ProblemSummaryDto[];
}

export interface TestCaseSummaryDto {
  id: string;
  index: number;
  isSample: boolean;
  points: number;
  inputBytes: number;
  expectedOutputBytes: number;
}
