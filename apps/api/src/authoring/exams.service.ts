import { Injectable } from '@nestjs/common';
import {
  DEFAULT_LIMITS,
  DEFAULT_LOCKDOWN_POLICY,
  EXAM_STATE_TRANSITIONS,
  ErrorCode,
  LockdownPolicySchema,
  MIN_HIDDEN_CASES,
  MIN_SAMPLE_CASES,
  type CreateExamRequest,
  type CreateProblemRequest,
  type ExamState,
  type PublishCheck,
  type PublishGateResult,
} from '@invigil/protocol';
import { AppError } from '../common/app-error';
import { PrismaService } from '../prisma/prisma.service';
import type { ExamSummaryDto, ProblemSummaryDto } from './authoring.dto';
import { toExamSummary, toProblemSummary } from './authoring.mapper';

/**
 * Exam and problem authoring (P2-02, P2-03) and the publish gate (P2-05).
 *
 * The gate is the single most valuable thing in this file: nearly every
 * exam-day disaster is an exam that should never have been publishable.
 */
@Injectable()
export class ExamsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateExamRequest, ownerId: string): Promise<ExamSummaryDto> {
    const course = await this.prisma.course.findUnique({ where: { id: input.courseId } });
    if (!course) throw new AppError(ErrorCode.NOT_FOUND);
    if (course.ownerId !== ownerId) throw new AppError(ErrorCode.FORBIDDEN_ROLE);

    if (new Date(input.closesAt) <= new Date(input.opensAt)) {
      throw new AppError(ErrorCode.VALIDATION_FAILED, {
        closesAt: 'must be after opensAt',
      });
    }

    const exam = await this.prisma.exam.create({
      data: {
        courseId: input.courseId,
        title: input.title,
        opensAt: new Date(input.opensAt),
        closesAt: new Date(input.closesAt),
        durationMinutes: input.durationMinutes,
        allowedLanguages: input.allowedLanguages,
        resultVisibility: input.resultVisibility ?? 'HIDDEN',
        lockdownPolicy: LockdownPolicySchema.parse(
          input.lockdownPolicy ?? DEFAULT_LOCKDOWN_POLICY,
        ) as object,
      },
    });
    return toExamSummary(exam);
  }

  async addProblem(examId: string, input: CreateProblemRequest): Promise<ProblemSummaryDto> {
    const exam = await this.prisma.exam.findUnique({
      where: { id: examId },
      include: { problems: { select: { index: true } } },
    });
    if (!exam) throw new AppError(ErrorCode.NOT_FOUND);
    if (exam.state !== 'DRAFT') {
      throw new AppError(ErrorCode.EXAM_WRONG_STATE, {
        state: exam.state,
        reason: 'problems can only be added while the exam is a draft',
      });
    }

    const nextIndex = exam.problems.reduce((max, p) => Math.max(max, p.index + 1), 0);
    const limits =
      input.limits ??
      Object.fromEntries(exam.allowedLanguages.map((l) => [l, DEFAULT_LIMITS[l]]));

    const problem = await this.prisma.problem.create({
      data: {
        examId,
        index: nextIndex,
        title: input.title,
        statementMarkdown: input.statementMarkdown,
        difficulty: input.difficulty,
        maxScore: input.maxScore,
        comparison: input.comparison ?? 'trim_trailing',
        epsilon: input.epsilon ?? 1e-6,
        limits: limits as object,
        starterCode: (input.starterCode ?? {}) as object,
      },
    });
  }

  /**
   * P2-05. Every check is reported, not just the first failure — a teacher
   * fixing an exam wants the whole list, not a game of whack-a-mole.
   */
  async publishGate(examId: string): Promise<PublishGateResult> {
    const exam = await this.prisma.exam.findUnique({
      where: { id: examId },
      include: {
        problems: {
          include: {
            testCases: { select: { isSample: true } },
            referenceSolutions: { select: { language: true, lastVerdict: true } },
          },
        },
      },
    });
    if (!exam) throw new AppError(ErrorCode.NOT_FOUND);

    const checks: PublishCheck[] = [];
    const add = (id: PublishCheck['id'], label: string, passed: boolean, detail?: string) =>
      checks.push({ id, label, passed, ...(detail ? { detail } : {}) });

    add('has_problems', 'The exam has at least one problem', exam.problems.length > 0);

    const withoutSample = exam.problems.filter(
      (p) => p.testCases.filter((c) => c.isSample).length < MIN_SAMPLE_CASES,
    );
    add(
      'each_problem_has_sample',
      `Every problem has at least ${MIN_SAMPLE_CASES} sample case`,
      exam.problems.length > 0 && withoutSample.length === 0,
      withoutSample.length ? `Missing on: ${withoutSample.map((p) => p.title).join(', ')}` : undefined,
    );

    const withoutHidden = exam.problems.filter(
      (p) => p.testCases.filter((c) => !c.isSample).length < MIN_HIDDEN_CASES,
    );
    add(
      'each_problem_has_hidden_cases',
      `Every problem has at least ${MIN_HIDDEN_CASES} hidden cases`,
      exam.problems.length > 0 && withoutHidden.length === 0,
      withoutHidden.length
        ? `Too few on: ${withoutHidden.map((p) => p.title).join(', ')}`
        : undefined,
    );

    const unverified = exam.problems.filter(
      (p) => !p.referenceSolutions.some((r) => r.lastVerdict === 'AC'),
    );
    add(
      'reference_solution_passes',
      'A reference solution passes every case on every problem',
      exam.problems.length > 0 && unverified.length === 0,
      unverified.length ? `Not verified: ${unverified.map((p) => p.title).join(', ')}` : undefined,
    );

    const missingLimits = exam.problems.filter(
      (p) => Object.keys((p.limits ?? {}) as object).length === 0,
    );
    add('limits_set', 'Time and memory limits are set', missingLimits.length === 0);

    add(
      'window_in_future',
      'The exam window has not already closed',
      exam.closesAt.getTime() > Date.now(),
      `Closes ${exam.closesAt.toISOString()}`,
    );

    add(
      'lockdown_policy_attached',
      'A lockdown policy is attached',
      LockdownPolicySchema.safeParse(exam.lockdownPolicy).success,
    );

    add('languages_selected', 'At least one language is allowed', exam.allowedLanguages.length > 0);

    return { canPublish: checks.every((c) => c.passed), checks };
  }

  async transition(examId: string, to: ExamState, actorId: string) {
    const exam = await this.prisma.exam.findUnique({ where: { id: examId } });
    if (!exam) throw new AppError(ErrorCode.NOT_FOUND);

    const allowed = EXAM_STATE_TRANSITIONS[exam.state];
    if (!allowed.includes(to)) {
      throw new AppError(ErrorCode.EXAM_WRONG_STATE, { from: exam.state, to, allowed });
    }

    if (to === 'PUBLISHED') {
      const gate = await this.publishGate(examId);
      if (!gate.canPublish) {
        throw new AppError(ErrorCode.EXAM_NOT_PUBLISHABLE, {
          failed: gate.checks.filter((c) => !c.passed).map((c) => c.id),
        });
      }
    }

    const [updated] = await this.prisma.$transaction([
      this.prisma.exam.update({
        where: { id: examId },
        data: { state: to, ...(to === 'PUBLISHED' ? { publishedAt: new Date() } : {}) },
      }),
      this.prisma.auditLog.create({
        data: {
          actorId,
          action: `EXAM_${to}`,
          targetType: 'exam',
          targetId: examId,
          meta: { from: exam.state, to },
        },
      }),
    ]);

    return updated;
  }
}
