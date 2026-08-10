import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { z } from 'zod';
import {
  CreateCourseRequestSchema,
  CreateExamRequestSchema,
  CreateProblemRequestSchema,
  ErrorCode,
  ExamStateSchema,
  LanguageSchema,
  type CreateExamRequest,
  type CreateProblemRequest,
  type JwtClaims,
  type PublishGateResult,
} from '@invigil/protocol';
import type { FastifyRequest } from 'fastify';
import { AppError } from '../common/app-error';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/public.decorator';
import { zodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { ExamsService } from './exams.service';
import { TestCasesService } from './testcases.service';
import { ReferenceVerifier } from './reference-verifier.service';

const EnrolCsvSchema = z.object({
  /** Raw CSV text: `email,name,rollNumber` with an optional header row. */
  csv: z.string().min(1).max(1_000_000),
});

const UploadCasesSchema = z.object({
  /** Base64 zip. Multipart arrives with the authoring UI in P2-03. */
  zipBase64: z.string().min(1),
  sampleCount: z.number().int().min(1).max(20).default(1),
});

const ReferenceSolutionSchema = z.object({
  language: LanguageSchema,
  source: z.string().min(1).max(65_536),
});

@Roles('TEACHER', 'ADMIN')
@Controller('api/v1')
export class AuthoringController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly exams: ExamsService,
    private readonly testCases: TestCasesService,
    private readonly verifier: ReferenceVerifier,
  ) {}

  // ── courses & enrolment (P2-01) ───────────────────────────────────────────

  @Post('courses')
  @HttpCode(201)
  async createCourse(
    @Body(zodPipe(CreateCourseRequestSchema)) body: { code: string; title: string; term: string },
    @CurrentUser() user: JwtClaims,
  ) {
    return this.prisma.course.create({ data: { ...body, ownerId: user.sub } });
  }

  /**
   * CSV enrolment. Students who do not exist yet are created disabled-free but
   * without a usable password — they sign in once the administrator issues
   * credentials, which keeps roster import from becoming account creation.
   */
  @Post('courses/:id/enrolments')
  @HttpCode(200)
  async enrol(
    @Param('id') courseId: string,
    @Body(zodPipe(EnrolCsvSchema)) body: { csv: string },
  ): Promise<{ enrolled: number; created: number; skipped: string[] }> {
    const course = await this.prisma.course.findUnique({ where: { id: courseId } });
    if (!course) throw new AppError(ErrorCode.NOT_FOUND);

    const skipped: string[] = [];
    let enrolled = 0;
    let created = 0;

    for (const [lineNumber, line] of body.csv.split(/\r?\n/).entries()) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      const [email, name, rollNumber] = trimmed.split(',').map((s) => s.trim());
      if (!email || !email.includes('@')) {
        // A header row looks exactly like this; skip it silently the first time.
        if (lineNumber > 0 || !/email/i.test(trimmed)) skipped.push(`line ${lineNumber + 1}`);
        continue;
      }

      let user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
      if (!user) {
        user = await this.prisma.user.create({
          data: {
            email: email.toLowerCase(),
            name: name || email,
            role: 'STUDENT',
            rollNumber: rollNumber ?? null,
            // No password hash can match this; credentials are issued separately.
            passwordHash: 'PENDING_CREDENTIALS',
            disabled: true,
          },
        });
        created++;
      }

      await this.prisma.enrolment.upsert({
        where: { courseId_userId: { courseId, userId: user.id } },
        update: {},
        create: { courseId, userId: user.id },
      });
      enrolled++;
    }

    return { enrolled, created, skipped };
  }

  // ── exams (P2-02) ─────────────────────────────────────────────────────────

  @Post('exams')
  @HttpCode(201)
  async createExam(
    @Body(zodPipe(CreateExamRequestSchema)) body: CreateExamRequest,
    @CurrentUser() user: JwtClaims,
  ) {
    return this.exams.create(body, user.sub);
  }

  @Get('courses/:id/exams')
  async listExams(@Param('id') courseId: string) {
    return this.prisma.exam.findMany({
      where: { courseId },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { problems: true, sessions: true } } },
    });
  }

  @Get('exams/:id')
  async getExam(@Param('id') id: string) {
    const exam = await this.prisma.exam.findUnique({
      where: { id },
      include: {
        problems: {
          orderBy: { index: 'asc' },
          include: {
            _count: { select: { testCases: true } },
            referenceSolutions: { select: { language: true, lastVerdict: true } },
          },
        },
      },
    });
    if (!exam) throw new AppError(ErrorCode.NOT_FOUND);
    return exam;
  }

  @Get('exams/:id/publish-gate')
  async gate(@Param('id') id: string): Promise<PublishGateResult> {
    return this.exams.publishGate(id);
  }

  @Post('exams/:id/state')
  @HttpCode(200)
  async setState(
    @Param('id') id: string,
    @Body(zodPipe(z.object({ state: ExamStateSchema }))) body: { state: 'DRAFT' | 'PUBLISHED' | 'RUNNING' | 'CLOSED' },
    @CurrentUser() user: JwtClaims,
  ) {
    return this.exams.transition(id, body.state, user.sub);
  }

  // ── problems & test cases (P2-03, P2-04) ──────────────────────────────────

  @Post('exams/:id/problems')
  @HttpCode(201)
  async addProblem(
    @Param('id') examId: string,
    @Body(zodPipe(CreateProblemRequestSchema)) body: CreateProblemRequest,
  ) {
    return this.exams.addProblem(examId, body);
  }

  @Post('problems/:id/reference-solution')
  @HttpCode(200)
  async setReference(
    @Param('id') problemId: string,
    @Body(zodPipe(ReferenceSolutionSchema)) body: z.infer<typeof ReferenceSolutionSchema>,
  ) {
    return this.prisma.referenceSolution.upsert({
      where: { problemId_language: { problemId, language: body.language } },
      update: { source: body.source, lastVerdict: null, lastVerified: null },
      create: { problemId, language: body.language, source: body.source },
    });
  }

  /**
   * Upload a test set and immediately verify it against the reference solution
   * (P2-04). Cases the reference fails are **refused**, which is what catches
   * trailing-newline and format mistakes before they cost a cohort their marks.
   */
  @Post('problems/:id/test-cases')
  @HttpCode(200)
  async uploadCases(
    @Param('id') problemId: string,
    @Body(zodPipe(UploadCasesSchema)) body: z.infer<typeof UploadCasesSchema>,
    @Req() request: FastifyRequest,
  ) {
    const buffer = Buffer.from(body.zipBase64, 'base64');
    const parsed = this.testCases.parseArchive(buffer);

    const stored = await this.testCases.replaceForProblem(problemId, parsed, body.sampleCount);
    const verification = await this.verifier.verify(problemId, request.id as string);

    if (!verification.passed) {
      throw new AppError(ErrorCode.TESTCASE_REFERENCE_FAILED, {
        verdict: verification.verdict,
        failedCases: verification.failedCases,
        hint: 'The reference solution does not reproduce this expected output. Check trailing newlines and number formatting.',
      });
    }

    return { ...stored, referenceVerdict: verification.verdict };
  }

  @Get('problems/:id/test-cases')
  async listCases(@Param('id') problemId: string) {
    return this.prisma.testCase.findMany({
      where: { problemId },
      orderBy: { index: 'asc' },
      select: {
        id: true,
        index: true,
        isSample: true,
        points: true,
        inputBytes: true,
        expectedOutputBytes: true,
      },
    });
  }

  @Post('problems/:id/verify-reference')
  @HttpCode(200)
  async verifyReference(@Param('id') problemId: string, @Req() request: FastifyRequest) {
    return this.verifier.verify(problemId, request.id as string);
  }
}
