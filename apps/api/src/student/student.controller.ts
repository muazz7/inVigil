import { Controller, Get, Param } from '@nestjs/common';
import { ErrorCode, type ExecutionResult, type JwtClaims } from '@invigil/protocol';
import { AppError } from '../common/app-error';
import { CurrentUser } from '../auth/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Student-facing reads (P2-13).
 *
 * `result_visibility` is enforced here, on the server. A student must not be
 * able to see hidden-case data by opening dev tools, so the API never sends
 * what the policy does not allow.
 */
@Controller('api/v1/student')
export class StudentController {
  constructor(private readonly prisma: PrismaService) {}

  /** Exams the student can sit, with their session state if one exists. */
  @Get('exams')
  async exams(@CurrentUser() user: JwtClaims) {
    const exams = await this.prisma.exam.findMany({
      where: {
        state: { in: ['PUBLISHED', 'RUNNING', 'CLOSED'] },
        course: { enrolments: { some: { userId: user.sub } } },
      },
      orderBy: { opensAt: 'asc' },
      include: {
        course: { select: { code: true, title: true } },
        problems: { select: { id: true } },
        sessions: {
          where: { studentId: user.sub },
          select: { id: true, state: true, startedAt: true, endsAt: true, totalScore: true },
        },
      },
    });

    const now = Date.now();
    return exams.map((exam) => {
      const session = exam.sessions[0] ?? null;
      return {
        id: exam.id,
        title: exam.title,
        course: `${exam.course.code} — ${exam.course.title}`,
        state: exam.state,
        opensAt: exam.opensAt.toISOString(),
        closesAt: exam.closesAt.toISOString(),
        durationMinutes: exam.durationMinutes,
        problemCount: exam.problems.length,
        resultVisibility: exam.resultVisibility,
        canStart:
          exam.state !== 'CLOSED' &&
          now >= exam.opensAt.getTime() &&
          now <= exam.closesAt.getTime() &&
          (!session || session.state === 'CREATED' || session.state === 'ACTIVE'),
        session: session
          ? {
              id: session.id,
              state: session.state,
              startedAt: session.startedAt?.toISOString() ?? null,
              endsAt: session.endsAt?.toISOString() ?? null,
              totalScore: Number(session.totalScore),
            }
          : null,
      };
    });
  }

  /**
   * Results for one session, filtered by the exam's `result_visibility`.
   *
   * HIDDEN       — nothing but "submitted"
   * SCORE_ONLY   — totals, no per-case detail
   * SAMPLE_CASES — per-case detail for sample cases only
   * FULL         — everything, including hidden cases
   */
  @Get('sessions/:id/results')
  async results(@Param('id') id: string, @CurrentUser() user: JwtClaims) {
    const session = await this.prisma.examSession.findUnique({
      where: { id },
      include: {
        exam: { select: { title: true, resultVisibility: true } },
        submissions: {
          where: { isFinal: true },
          include: { problem: { select: { title: true, index: true, maxScore: true } } },
          orderBy: { problem: { index: 'asc' } },
        },
      },
    });
    if (!session) throw new AppError(ErrorCode.NOT_FOUND);
    if (session.studentId !== user.sub && user.role === 'STUDENT') {
      throw new AppError(ErrorCode.FORBIDDEN_ROLE);
    }

    const visibility = session.exam.resultVisibility;

    const base = {
      sessionId: session.id,
      examTitle: session.exam.title,
      state: session.state,
      submittedAt: session.submittedAt?.toISOString() ?? null,
      resultVisibility: visibility,
    };

    if (visibility === 'HIDDEN') {
      return { ...base, released: false, problems: [] };
    }

    return {
      ...base,
      released: true,
      totalScore: Number(session.totalScore),
      maxScore: session.submissions.reduce((sum, s) => sum + Number(s.maxScore), 0),
      problems: session.submissions.map((submission) => {
        const result = submission.resultJson as unknown as ExecutionResult | null;
        const showCases = visibility === 'FULL' || visibility === 'SAMPLE_CASES';

        return {
          problemId: submission.problemId,
          index: submission.problem.index,
          title: submission.problem.title,
          language: submission.language,
          verdict: submission.verdict,
          score: Number(submission.overrideScore ?? submission.score),
          maxScore: Number(submission.maxScore),
          casesPassed: submission.casesPassed,
          casesTotal: submission.casesTotal,
          submittedAt: submission.submittedAt.toISOString(),
          compileOutput: showCases ? (result?.compileOutput ?? null) : null,
          cases:
            showCases && result
              ? result.cases
                  // SAMPLE_CASES: only cases the student was allowed to see
                  // during the exam. `stdout` is only ever populated for those.
                  .filter((c) => visibility === 'FULL' || c.stdout !== undefined)
                  .map((c) => ({
                    index: c.index,
                    verdict: c.verdict,
                    wallMs: c.wallMs,
                    ...(visibility === 'FULL' || c.stdout !== undefined
                      ? { stdout: c.stdout ?? null }
                      : {}),
                  }))
              : [],
        };
      }),
    };
  }
}
