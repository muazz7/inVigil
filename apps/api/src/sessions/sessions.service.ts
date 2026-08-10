import { Injectable } from '@nestjs/common';
import {
  DEFAULT_LOCKDOWN_POLICY,
  ErrorCode,
  LockdownPolicySchema,
  type LockdownPolicy,
  type SessionView,
  type StartSessionRequest,
} from '@invigil/protocol';
import { AppError } from '../common/app-error';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Session lifecycle and the server-authoritative timer (P2-06).
 *
 * The rules this file exists to enforce:
 *   - `started_at` and `ends_at` are written **once**, inside a transaction
 *     that locks the row, so a double-clicked Start Exam cannot grant a second
 *     allowance.
 *   - The client renders `ends_at − server_now`. It never uses its own clock;
 *     a student who changes the system clock changes nothing.
 *   - Any execution or submit after `ends_at + grace` is rejected here, not in
 *     the browser.
 *   - `ends_at` moves only through the audited extension path.
 */
@Injectable()
export class SessionsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Create-or-return the student's session for an exam. Idempotent. */
  async getOrCreate(examId: string, studentId: string): Promise<string> {
    const exam = await this.prisma.exam.findUnique({
      where: { id: examId },
      include: { course: { include: { enrolments: { where: { userId: studentId } } } } },
    });
    if (!exam) throw new AppError(ErrorCode.NOT_FOUND);
    if (exam.course.enrolments.length === 0) throw new AppError(ErrorCode.FORBIDDEN_NOT_ENROLLED);
    if (exam.state !== 'PUBLISHED' && exam.state !== 'RUNNING') {
      throw new AppError(ErrorCode.EXAM_WRONG_STATE, { state: exam.state });
    }

    const existing = await this.prisma.examSession.findUnique({
      where: { examId_studentId: { examId, studentId } },
    });
    if (existing) return existing.id;

    const created = await this.prisma.examSession.create({
      data: { examId, studentId },
    });
    return created.id;
  }

  /**
   * Start the session. **Idempotent** — every subsequent call returns the same
   * `started_at`/`ends_at` that the first one wrote.
   */
  async start(
    sessionId: string,
    studentId: string,
    body: StartSessionRequest,
  ): Promise<SessionView> {
    const blocking = body.preflight.checks.filter((c) => c.blocking && !c.passed);
    if (blocking.length > 0) {
      throw new AppError(ErrorCode.PREFLIGHT_REQUIRED, {
        failed: blocking.map((c) => c.id),
      });
    }

    await this.prisma.$transaction(async (tx) => {
      // SELECT … FOR UPDATE: two tabs pressing Start at once serialise here.
      const rows = await tx.$queryRaw<
        {
          id: string;
          started_at: Date | null;
          state: string;
          student_id: string;
          exam_id: string;
        }[]
      >`SELECT id, started_at, state, student_id, exam_id
          FROM exam_sessions
         WHERE id = ${sessionId}::uuid
           FOR UPDATE`;

      const row = rows[0];
      if (!row) throw new AppError(ErrorCode.NOT_FOUND);
      if (row.student_id !== studentId) throw new AppError(ErrorCode.FORBIDDEN_ROLE);
      if (row.state === 'REVOKED') throw new AppError(ErrorCode.SESSION_REVOKED);
      if (row.state === 'SUBMITTED') throw new AppError(ErrorCode.SESSION_ALREADY_SUBMITTED);

      // Already started: leave the clock exactly as it was.
      if (row.started_at) return;

      const exam = await tx.exam.findUniqueOrThrow({ where: { id: row.exam_id } });
      const now = new Date();
      if (now < exam.opensAt || now > exam.closesAt) {
        throw new AppError(ErrorCode.EXAM_WINDOW_CLOSED, {
          opensAt: exam.opensAt.toISOString(),
          closesAt: exam.closesAt.toISOString(),
        });
      }

      const policy = parsePolicy(exam.lockdownPolicy);
      const extraMinutes = policy.accommodations.enabled
        ? Math.round((exam.durationMinutes * policy.accommodations.extraTimePercent) / 100)
        : 0;
      const totalMinutes = exam.durationMinutes + extraMinutes;

      await tx.examSession.update({
        where: { id: sessionId },
        data: {
          state: 'ACTIVE',
          startedAt: now,
          endsAt: new Date(now.getTime() + totalMinutes * 60_000),
          extensionMinutes: extraMinutes,
          capabilities: body.preflight.capabilities as unknown as object,
          preflightChecks: body.preflight.checks as unknown as object,
          consentVersion: body.consent.policyVersion,
        },
      });

      if (exam.state === 'PUBLISHED') {
        await tx.exam.update({ where: { id: exam.id }, data: { state: 'RUNNING' } });
      }
    });

    return this.view(sessionId, studentId);
  }

  /** The shape the exam shell renders its clock and problem list from. */
  async view(sessionId: string, studentId: string | null): Promise<SessionView> {
    const session = await this.prisma.examSession.findUnique({
      where: { id: sessionId },
      include: {
        exam: { include: { problems: { orderBy: { index: 'asc' } } } },
        submissions: { select: { problemId: true } },
      },
    });
    if (!session) throw new AppError(ErrorCode.NOT_FOUND);
    if (studentId && session.studentId !== studentId) throw new AppError(ErrorCode.FORBIDDEN_ROLE);

    const now = new Date();
    const answered = new Set(session.submissions.map((s) => s.problemId));

    return {
      id: session.id,
      examId: session.examId,
      studentId: session.studentId,
      state: session.state,
      startedAt: session.startedAt?.toISOString() ?? null,
      endsAt: session.endsAt?.toISOString() ?? null,
      submittedAt: session.submittedAt?.toISOString() ?? null,
      extensionMinutes: session.extensionMinutes,
      currentProblemId: session.currentProblemId,
      warningsIssued: session.warningsIssued,
      createdAt: session.createdAt.toISOString(),

      // The two fields the countdown is computed from. Never the client clock.
      serverNow: now.toISOString(),
      remainingMs: session.endsAt ? Math.max(0, session.endsAt.getTime() - now.getTime()) : 0,

      lockdownPolicy: parsePolicy(session.exam.lockdownPolicy),
      exam: {
        id: session.exam.id,
        title: session.exam.title,
        durationMinutes: session.exam.durationMinutes,
        allowedLanguages: session.exam.allowedLanguages,
      },
      problems: session.exam.problems.map((p) => ({
        id: p.id,
        index: p.index,
        title: p.title,
        maxScore: Number(p.maxScore),
        answered: answered.has(p.id),
      })),
    };
  }

  /**
   * The gate every run and submit passes through. This is where the timer is
   * actually enforced — the countdown in the browser is decoration.
   */
  async assertCanExecute(sessionId: string, studentId: string): Promise<void> {
    const session = await this.prisma.examSession.findUnique({
      where: { id: sessionId },
      include: { exam: { select: { lockdownPolicy: true } } },
    });
    if (!session) throw new AppError(ErrorCode.NOT_FOUND);
    if (session.studentId !== studentId) throw new AppError(ErrorCode.FORBIDDEN_ROLE);

    switch (session.state) {
      case 'REVOKED':
        throw new AppError(ErrorCode.SESSION_REVOKED);
      case 'SUBMITTED':
        throw new AppError(ErrorCode.SESSION_ALREADY_SUBMITTED);
      case 'FROZEN':
        throw new AppError(ErrorCode.SESSION_FROZEN);
      case 'CREATED':
      case 'PREFLIGHT_PASSED':
        throw new AppError(ErrorCode.SESSION_NOT_STARTED);
      default:
        break;
    }

    if (!session.endsAt) throw new AppError(ErrorCode.SESSION_NOT_STARTED);

    const graceMs = parsePolicy(session.exam.lockdownPolicy).submitGraceMs;
    if (Date.now() > session.endsAt.getTime() + graceMs) {
      // Expire it now so the dashboard and the report agree with reality.
      await this.prisma.examSession.update({
        where: { id: sessionId },
        data: { state: 'EXPIRED' },
      });
      throw new AppError(ErrorCode.SESSION_EXPIRED, { endsAt: session.endsAt.toISOString() });
    }
  }

  /** Audited extension — the only way `ends_at` may move. */
  async extend(
    sessionId: string,
    minutes: number,
    actorId: string,
    reason: string,
  ): Promise<SessionView> {
    const session = await this.prisma.examSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new AppError(ErrorCode.NOT_FOUND);
    if (!session.endsAt) throw new AppError(ErrorCode.SESSION_NOT_STARTED);

    await this.prisma.$transaction([
      this.prisma.examSession.update({
        where: { id: sessionId },
        data: {
          endsAt: new Date(session.endsAt.getTime() + minutes * 60_000),
          extensionMinutes: { increment: minutes },
        },
      }),
      this.prisma.auditLog.create({
        data: {
          actorId,
          action: 'SESSION_EXTEND',
          targetType: 'exam_session',
          targetId: sessionId,
          reason,
          meta: { minutes },
        },
      }),
    ]);

    return this.view(sessionId, null);
  }
}

/** Stored policies are validated on read so a bad row cannot break an exam. */
export function parsePolicy(value: unknown): LockdownPolicy {
  const parsed = LockdownPolicySchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_LOCKDOWN_POLICY;
}
