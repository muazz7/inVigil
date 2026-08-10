import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  ErrorCode,
  type ExecutionResult,
  type Language,
  type Submission,
} from '@invigil/protocol';
import { AppError } from '../common/app-error';
import { PrismaService } from '../prisma/prisma.service';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/**
 * Submissions and scoring (P2-11, P2-12).
 *
 * Scoring is deliberately boring and recomputable: a submission stores the
 * source and the full `ExecutionResult`, so `regrade` can rebuild every score
 * from stored data and get the same numbers (M2 exit criterion 5).
 */
@Injectable()
export class SubmissionsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Record a submission once its execution has finished. The latest submission
   * per problem is the one that counts, so earlier ones are demoted rather
   * than deleted — the history is evidence of how the solution evolved.
   */
  async record(
    sessionId: string,
    problemId: string,
    language: Language,
    source: string,
    result: ExecutionResult,
  ): Promise<Submission> {
    const problem = await this.prisma.problem.findUnique({ where: { id: problemId } });
    if (!problem) throw new AppError(ErrorCode.NOT_FOUND);

    const submission = await this.prisma.$transaction(async (tx) => {
      await tx.submission.updateMany({
        where: { sessionId, problemId, isFinal: true },
        data: { isFinal: false },
      });

      return tx.submission.create({
        data: {
          sessionId,
          problemId,
          language,
          source,
          sourceSha256: sha256(source),
          verdict: result.verdict,
          score: result.score,
          maxScore: Number(problem.maxScore),
          casesPassed: result.casesPassed,
          casesTotal: result.casesTotal,
          isFinal: true,
          resultJson: result as unknown as object,
          gradedAt: new Date(),
        },
      });
    });

    await this.recomputeSessionTotal(sessionId);
    return toSubmission(submission);
  }

  /** Sum of the final submission per problem. Overrides win where present. */
  async recomputeSessionTotal(sessionId: string): Promise<number> {
    const finals = await this.prisma.submission.findMany({
      where: { sessionId, isFinal: true },
      select: { score: true, overrideScore: true },
    });

    const total = finals.reduce(
      (sum, s) => sum + Number(s.overrideScore ?? s.score),
      0,
    );

    await this.prisma.examSession.update({
      where: { id: sessionId },
      data: { totalScore: total },
    });
    return total;
  }

  async listForSession(sessionId: string): Promise<Submission[]> {
    const rows = await this.prisma.submission.findMany({
      where: { sessionId },
      orderBy: { submittedAt: 'desc' },
    });
    return rows.map(toSubmission);
  }

  /**
   * P2-12 regrade: recompute scores from the stored `ExecutionResult` without
   * re-running any code. Used to prove results are reproducible, and to apply
   * a corrected points distribution after a bad test case is fixed.
   */
  async regradeSession(sessionId: string): Promise<{ changed: number; total: number }> {
    const submissions = await this.prisma.submission.findMany({
      where: { sessionId },
      include: { problem: true },
    });

    let changed = 0;
    for (const submission of submissions) {
      const result = submission.resultJson as unknown as ExecutionResult | null;
      if (!result) continue;

      const recomputed = result.cases.reduce((sum, c) => sum + c.pointsAwarded, 0);
      if (Number(submission.score) !== recomputed) {
        await this.prisma.submission.update({
          where: { id: submission.id },
          data: { score: recomputed, gradedAt: new Date() },
        });
        changed++;
      }
    }

    const total = await this.recomputeSessionTotal(sessionId);
    return { changed, total };
  }

  /** Every override needs a reason and lands in the audit log (P4-09). */
  async override(
    submissionId: string,
    score: number,
    reason: string,
    actorId: string,
  ): Promise<Submission> {
    const submission = await this.prisma.submission.findUnique({ where: { id: submissionId } });
    if (!submission) throw new AppError(ErrorCode.NOT_FOUND);

    const [updated] = await this.prisma.$transaction([
      this.prisma.submission.update({
        where: { id: submissionId },
        data: { overrideScore: score, overrideReason: reason, overrideById: actorId },
      }),
      this.prisma.auditLog.create({
        data: {
          actorId,
          action: 'GRADE_OVERRIDE',
          targetType: 'submission',
          targetId: submissionId,
          reason,
          meta: { from: Number(submission.score), to: score },
        },
      }),
    ]);

    await this.recomputeSessionTotal(submission.sessionId);
    return toSubmission(updated);
  }
}

type SubmissionRow = {
  id: string;
  sessionId: string;
  problemId: string;
  language: string;
  source: string;
  verdict: string | null;
  score: unknown;
  maxScore: unknown;
  casesPassed: number;
  casesTotal: number;
  isFinal: boolean;
  submittedAt: Date;
  gradedAt: Date | null;
};

function toSubmission(row: SubmissionRow): Submission {
  return {
    id: row.id,
    sessionId: row.sessionId,
    problemId: row.problemId,
    language: row.language as Language,
    source: row.source,
    verdict: row.verdict as Submission['verdict'],
    score: Number(row.score),
    maxScore: Number(row.maxScore),
    casesPassed: row.casesPassed,
    casesTotal: row.casesTotal,
    isFinal: row.isFinal,
    submittedAt: row.submittedAt.toISOString(),
    gradedAt: row.gradedAt?.toISOString() ?? null,
  };
}
