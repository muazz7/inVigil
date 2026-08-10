import type { Difficulty, ExamState, Language, ResultVisibility } from '@invigil/protocol';
import type {
  ExamDetailDto,
  ExamSummaryDto,
  ProblemDetailDto,
  ProblemSummaryDto,
} from './authoring.dto';

/**
 * Prisma rows in, DTOs out. Structural parameter types keep this file free of
 * Prisma's generated type names, which are not portable across the workspace's
 * isolated `node_modules` layout.
 */

interface ExamRow {
  id: string;
  courseId: string;
  title: string;
  state: string;
  opensAt: Date;
  closesAt: Date;
  durationMinutes: number;
  allowedLanguages: string[];
  resultVisibility: string;
  publishedAt: Date | null;
}

interface ProblemRow {
  id: string;
  examId: string;
  index: number;
  title: string;
  statementMarkdown?: string;
  difficulty: string;
  maxScore: unknown;
  comparison: string;
  epsilon: number;
  testsetVersion: number;
  limits?: unknown;
  starterCode?: unknown;
  _count?: { testCases: number };
  referenceSolutions?: { language: string; lastVerdict: string | null }[];
}

export function toExamSummary(
  row: ExamRow & { _count?: { problems: number; sessions: number } },
): ExamSummaryDto {
  return {
    id: row.id,
    courseId: row.courseId,
    title: row.title,
    state: row.state as ExamState,
    opensAt: row.opensAt.toISOString(),
    closesAt: row.closesAt.toISOString(),
    durationMinutes: row.durationMinutes,
    allowedLanguages: row.allowedLanguages as Language[],
    resultVisibility: row.resultVisibility as ResultVisibility,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    problemCount: row._count?.problems ?? 0,
    sessionCount: row._count?.sessions ?? 0,
  };
}

export function toProblemSummary(row: ProblemRow): ProblemSummaryDto {
  return {
    id: row.id,
    examId: row.examId,
    index: row.index,
    title: row.title,
    difficulty: row.difficulty as Difficulty,
    maxScore: Number(row.maxScore),
    comparison: row.comparison,
    epsilon: row.epsilon,
    testsetVersion: row.testsetVersion,
    testCaseCount: row._count?.testCases ?? 0,
    referenceSolutions: (row.referenceSolutions ?? []).map((r) => ({
      language: r.language as Language,
      lastVerdict: r.lastVerdict,
    })),
  };
}

export function toProblemDetail(row: ProblemRow): ProblemDetailDto {
  return {
    ...toProblemSummary(row),
    statementMarkdown: row.statementMarkdown ?? '',
    limits: (row.limits ?? {}) as Record<string, unknown>,
    starterCode: (row.starterCode ?? {}) as Record<string, string>,
  };
}

export function toExamDetail(row: ExamRow & { problems: ProblemRow[] }): ExamDetailDto {
  return {
    ...toExamSummary(row),
    problemCount: row.problems.length,
    problems: row.problems.map(toProblemSummary),
  };
}
