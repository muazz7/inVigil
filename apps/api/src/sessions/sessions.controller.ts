import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import {
  ErrorCode,
  LanguageSchema,
  SaveDraftRequestSchema,
  StartSessionRequestSchema,
  type Draft,
  type ExecutionResult,
  type JwtClaims,
  type SaveDraftRequest,
  type SessionView,
  type StartSessionRequest,
  type Submission,
} from '@invigil/protocol';
import { AppError } from '../common/app-error';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/public.decorator';
import { zodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { SessionsService } from './sessions.service';
import { SubmissionsService } from './submissions.service';

const FinaliseSubmissionSchema = z.object({
  problemId: z.string().uuid(),
  language: LanguageSchema,
  source: z.string().max(65_536),
  executionId: z.string().uuid(),
});

@Controller('api/v1')
export class SessionsController {
  constructor(
    private readonly sessions: SessionsService,
    private readonly submissions: SubmissionsService,
    private readonly prisma: PrismaService,
  ) {}

  /** Student opens an exam: get (or create) their session. */
  @Post('exams/:examId/session')
  @HttpCode(200)
  async openSession(
    @Param('examId') examId: string,
    @CurrentUser() user: JwtClaims,
  ): Promise<SessionView> {
    const sessionId = await this.sessions.getOrCreate(examId, user.sub);
    return this.sessions.view(sessionId, user.sub);
  }

  @Get('sessions/:id')
  async get(@Param('id') id: string, @CurrentUser() user: JwtClaims): Promise<SessionView> {
    return this.sessions.view(id, user.role === 'STUDENT' ? user.sub : null);
  }

  /** Idempotent (P2-06): calling it twice returns the same clock. */
  @Post('sessions/:id/start')
  @HttpCode(200)
  async start(
    @Param('id') id: string,
    @Body(zodPipe(StartSessionRequestSchema)) body: StartSessionRequest,
    @CurrentUser() user: JwtClaims,
  ): Promise<SessionView> {
    return this.sessions.start(id, user.sub, body);
  }

  // ── drafts (P2-09) ────────────────────────────────────────────────────────

  @Get('sessions/:id/drafts')
  async listDrafts(
    @Param('id') id: string,
    @CurrentUser() user: JwtClaims,
  ): Promise<Draft[]> {
    await this.assertOwner(id, user);
    const rows = await this.prisma.draft.findMany({ where: { sessionId: id } });
    return rows.map((d) => ({
      sessionId: d.sessionId,
      problemId: d.problemId,
      language: d.language,
      source: d.source,
      version: d.version,
      updatedAt: d.updatedAt.toISOString(),
    }));
  }

  /**
   * Server-side snapshot. Last-writer-wins is wrong here: a stale tab must not
   * overwrite newer work, so an older `version` is rejected and the client
   * reconciles.
   */
  @Put('sessions/:id/drafts/:problemId')
  async saveDraft(
    @Param('id') id: string,
    @Param('problemId') problemId: string,
    @Body(zodPipe(SaveDraftRequestSchema)) body: SaveDraftRequest,
    @CurrentUser() user: JwtClaims,
  ): Promise<Draft> {
    await this.assertOwner(id, user);

    const existing = await this.prisma.draft.findUnique({
      where: { sessionId_problemId: { sessionId: id, problemId } },
    });

    if (existing && existing.version > body.version) {
      throw new AppError(ErrorCode.CONFLICT, {
        serverVersion: existing.version,
        yourVersion: body.version,
      });
    }

    const draft = await this.prisma.draft.upsert({
      where: { sessionId_problemId: { sessionId: id, problemId } },
      update: { language: body.language, source: body.source, version: body.version },
      create: {
        sessionId: id,
        problemId,
        language: body.language,
        source: body.source,
        version: body.version,
      },
    });

    return {
      sessionId: draft.sessionId,
      problemId: draft.problemId,
      language: draft.language,
      source: draft.source,
      version: draft.version,
      updatedAt: draft.updatedAt.toISOString(),
    };
  }

  // ── submissions (P2-11) ───────────────────────────────────────────────────

  /**
   * Turn a finished `submit`-mode execution into a graded submission. The
   * execution must already exist and belong to this session, so a client
   * cannot invent a score.
   */
  @Post('sessions/:id/submissions')
  @HttpCode(201)
  async submit(
    @Param('id') id: string,
    @Body(zodPipe(FinaliseSubmissionSchema)) body: z.infer<typeof FinaliseSubmissionSchema>,
    @CurrentUser() user: JwtClaims,
  ): Promise<Submission> {
    await this.sessions.assertCanExecute(id, user.sub);

    const execution = await this.prisma.execution.findUnique({
      where: { id: body.executionId },
    });
    if (!execution || execution.sessionId !== id) throw new AppError(ErrorCode.NOT_FOUND);
    if (!execution.resultJson) throw new AppError(ErrorCode.CONFLICT, { reason: 'still running' });

    return this.submissions.record(
      id,
      body.problemId,
      body.language,
      body.source,
      execution.resultJson as unknown as ExecutionResult,
    );
  }

  @Get('sessions/:id/submissions')
  async listSubmissions(
    @Param('id') id: string,
    @CurrentUser() user: JwtClaims,
  ): Promise<Submission[]> {
    await this.assertOwner(id, user);
    return this.submissions.listForSession(id);
  }

  /** Final submit ends the session; the timer stops and the state is terminal. */
  @Post('sessions/:id/final-submit')
  @HttpCode(200)
  async finalSubmit(
    @Param('id') id: string,
    @CurrentUser() user: JwtClaims,
  ): Promise<SessionView> {
    await this.assertOwner(id, user);
    const session = await this.prisma.examSession.findUnique({ where: { id } });
    if (!session) throw new AppError(ErrorCode.NOT_FOUND);
    if (session.state === 'SUBMITTED') throw new AppError(ErrorCode.SESSION_ALREADY_SUBMITTED);

    await this.prisma.examSession.update({
      where: { id },
      data: { state: 'SUBMITTED', submittedAt: new Date() },
    });
    await this.submissions.recomputeSessionTotal(id);

    return this.sessions.view(id, user.role === 'STUDENT' ? user.sub : null);
  }

  // ── teacher operations ────────────────────────────────────────────────────

  @Roles('TEACHER', 'ADMIN')
  @Post('sessions/:id/regrade')
  @HttpCode(200)
  async regrade(@Param('id') id: string): Promise<{ changed: number; total: number }> {
    return this.submissions.regradeSession(id);
  }

  private async assertOwner(sessionId: string, user: JwtClaims): Promise<void> {
    if (user.role !== 'STUDENT') return;
    const session = await this.prisma.examSession.findUnique({
      where: { id: sessionId },
      select: { studentId: true },
    });
    if (!session) throw new AppError(ErrorCode.NOT_FOUND);
    if (session.studentId !== user.sub) throw new AppError(ErrorCode.FORBIDDEN_ROLE);
  }
}
