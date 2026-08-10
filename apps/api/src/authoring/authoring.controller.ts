import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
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
  type ExamState,
  type JwtClaims,
  type Language,
  type PublishGateResult,
} from '@invigil/protocol';
import type { FastifyRequest } from 'fastify';
import { AppError } from '../common/app-error';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/public.decorator';
import { zodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CourseDto,
  ExamDetailDto,
  ExamSummaryDto,
  ProblemDetailDto,
  ProblemSummaryDto,
  TestCaseSummaryDto,
} from './authoring.dto';
import { parseRoster } from './enrolment';
import { ExamsService } from './exams.service';
import { ReferenceVerifier } from './reference-verifier.service';
import { TestCasesService } from './testcases.service';

const EnrolCsvSchema = z.object({
  /** Raw CSV: `email,name,rollNumber`, header optional. See `parseRoster`. */
  csv: z.string().min(1).max(1_000_000),
});

const UploadCasesSchema = z.object({
  /** Base64 zip. The authoring UI posts this; multipart is not needed yet. */
  zipBase64: z.string().min(1),
  sampleCount: z.number().int().min(1).max(20).default(1),
});

const ReferenceSolutionSchema = z.object({
  language: LanguageSchema,
  source: z.string().min(1).max(65_536),
});

export interface EnrolledStudentDto {
  id: string;
  email: string;
  name: string;
  rollNumber: string | null;
  /** Imported from a roster but not yet issued credentials — cannot sign in. */
  pendingCredentials: boolean;
}

export interface ImportResultDto {
  enrolled: number;
  created: number;
  alreadyEnrolled: number;
  rejected: { line: number; reason: string }[];
  headerSkipped: boolean;
}

/**
 * Teacher authoring surface (P2-01 → P2-05).
 *
 * Every route is TEACHER/ADMIN only, and every route that touches a specific
 * course, exam or problem additionally checks ownership — the role guard alone
 * would let one lecturer edit another's live exam.
 */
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

  @Get('courses/mine')
  async myCourses(@CurrentUser() user: JwtClaims): Promise<CourseDto[]> {
    const rows = await this.prisma.course.findMany({
      where: user.role === 'ADMIN' ? {} : { ownerId: user.sub },
      orderBy: [{ term: 'desc' }, { code: 'asc' }],
    });
    return rows.map(toCourseDto);
  }

  @Post('courses')
  @HttpCode(201)
  async createCourse(
    @Body(zodPipe(CreateCourseRequestSchema)) body: { code: string; title: string; term: string },
    @CurrentUser() user: JwtClaims,
  ): Promise<CourseDto> {
    const existing = await this.prisma.course.findUnique({
      where: { code_term: { code: body.code, term: body.term } },
    });
    if (existing) {
      throw new AppError(ErrorCode.CONFLICT, {
        reason: `${body.code} already exists for ${body.term}`,
      });
    }

    const course = await this.prisma.course.create({ data: { ...body, ownerId: user.sub } });
    return toCourseDto(course);
  }

  @Get('courses/:id')
  async getCourse(
    @Param('id') id: string,
    @CurrentUser() user: JwtClaims,
  ): Promise<CourseDto & { students: EnrolledStudentDto[] }> {
    await this.assertOwnsCourse(id, user);
    const course = await this.prisma.course.findUniqueOrThrow({ where: { id } });
    return { ...toCourseDto(course), students: await this.enrolledStudents(id) };
  }

  @Get('courses/:id/enrolments')
  async listEnrolments(
    @Param('id') courseId: string,
    @CurrentUser() user: JwtClaims,
  ): Promise<EnrolledStudentDto[]> {
    await this.assertOwnsCourse(courseId, user);
    return this.enrolledStudents(courseId);
  }

  /**
   * CSV roster import.
   *
   * Students who do not exist yet are created **disabled**, with a password
   * hash nothing can match. Importing a roster must not silently create
   * sign-in-able accounts; credentials are issued separately by an
   * administrator. The response reports every rejected line so a teacher can
   * fix the file rather than guess.
   */
  @Post('courses/:id/enrolments')
  @HttpCode(200)
  async enrol(
    @Param('id') courseId: string,
    @Body(zodPipe(EnrolCsvSchema)) body: { csv: string },
    @CurrentUser() user: JwtClaims,
  ): Promise<ImportResultDto> {
    await this.assertOwnsCourse(courseId, user);

    const { rows, rejected, headerSkipped } = parseRoster(body.csv);
    let created = 0;
    let enrolled = 0;
    let alreadyEnrolled = 0;

    for (const row of rows) {
      let student = await this.prisma.user.findUnique({ where: { email: row.email } });

      if (!student) {
        student = await this.prisma.user.create({
          data: {
            email: row.email,
            name: row.name,
            role: 'STUDENT',
            rollNumber: row.rollNumber,
            passwordHash: PENDING_CREDENTIALS,
            disabled: true,
          },
        });
        created++;
      } else if (row.rollNumber && student.rollNumber !== row.rollNumber) {
        // The roster is authoritative for roll numbers.
        student = await this.prisma.user.update({
          where: { id: student.id },
          data: { rollNumber: row.rollNumber },
        });
      }

      const existing = await this.prisma.enrolment.findUnique({
        where: { courseId_userId: { courseId, userId: student.id } },
      });
      if (existing) {
        alreadyEnrolled++;
        continue;
      }

      await this.prisma.enrolment.create({ data: { courseId, userId: student.id } });
      enrolled++;
    }

    await this.prisma.auditLog.create({
      data: {
        actorId: user.sub,
        action: 'ENROLMENT_IMPORT',
        targetType: 'course',
        targetId: courseId,
        meta: { enrolled, created, alreadyEnrolled, rejected: rejected.length },
      },
    });

    return { enrolled, created, alreadyEnrolled, rejected, headerSkipped };
  }

  /** Remove one student from a course. Their sessions are left intact. */
  @Delete('courses/:id/enrolments/:userId')
  @HttpCode(204)
  async unenrol(
    @Param('id') courseId: string,
    @Param('userId') userId: string,
    @CurrentUser() user: JwtClaims,
  ): Promise<void> {
    await this.assertOwnsCourse(courseId, user);
    await this.prisma.enrolment.deleteMany({ where: { courseId, userId } });
  }

  // ── exams (P2-02) ─────────────────────────────────────────────────────────

  @Post('exams')
  @HttpCode(201)
  async createExam(
    @Body(zodPipe(CreateExamRequestSchema)) body: CreateExamRequest,
    @CurrentUser() user: JwtClaims,
  ): Promise<ExamSummaryDto> {
    await this.assertOwnsCourse(body.courseId, user);
    return this.exams.create(body, user.sub);
  }

  @Get('courses/:id/exams')
  async listExams(
    @Param('id') courseId: string,
    @CurrentUser() user: JwtClaims,
  ): Promise<ExamSummaryDto[]> {
    await this.assertOwnsCourse(courseId, user);
    return this.exams.listForCourse(courseId);
  }

  @Get('exams/:id')
  async getExam(@Param('id') id: string, @CurrentUser() user: JwtClaims): Promise<ExamDetailDto> {
    await this.exams.assertCanEditExam(id, user);
    return this.exams.detail(id);
  }

  @Get('exams/:id/publish-gate')
  async gate(@Param('id') id: string, @CurrentUser() user: JwtClaims): Promise<PublishGateResult> {
    await this.exams.assertCanEditExam(id, user);
    return this.exams.publishGate(id);
  }

  /**
   * Move the exam through its lifecycle. Publishing runs the P2-05 gate and
   * refuses if any check fails — this is the single best defence against an
   * exam-day disaster.
   */
  @Post('exams/:id/state')
  @HttpCode(200)
  async setState(
    @Param('id') id: string,
    @Body(zodPipe(z.object({ state: ExamStateSchema }))) body: { state: ExamState },
    @CurrentUser() user: JwtClaims,
  ): Promise<ExamSummaryDto> {
    await this.exams.assertCanEditExam(id, user);
    return this.exams.transition(id, body.state, user.sub);
  }

  // ── problems & test cases (P2-03, P2-04) ──────────────────────────────────

  @Post('exams/:id/problems')
  @HttpCode(201)
  async addProblem(
    @Param('id') examId: string,
    @Body(zodPipe(CreateProblemRequestSchema)) body: CreateProblemRequest,
    @CurrentUser() user: JwtClaims,
  ): Promise<ProblemSummaryDto> {
    await this.exams.assertCanEditExam(examId, user);
    return this.exams.addProblem(examId, body);
  }

  @Get('problems/:id')
  async getProblem(
    @Param('id') id: string,
    @CurrentUser() user: JwtClaims,
  ): Promise<ProblemDetailDto> {
    await this.exams.assertCanEditProblem(id, user);
    return this.exams.problemDetail(id);
  }

  @Post('problems/:id/reference-solution')
  @HttpCode(200)
  async setReference(
    @Param('id') problemId: string,
    @Body(zodPipe(ReferenceSolutionSchema)) body: { language: Language; source: string },
    @CurrentUser() user: JwtClaims,
  ): Promise<{ language: Language; lastVerdict: string | null }> {
    await this.exams.assertCanEditProblem(problemId, user);

    // Changing the reference invalidates any previous verification.
    const row = await this.prisma.referenceSolution.upsert({
      where: { problemId_language: { problemId, language: body.language } },
      update: { source: body.source, lastVerdict: null, lastVerified: null },
      create: { problemId, language: body.language, source: body.source },
    });
    return { language: row.language as Language, lastVerdict: row.lastVerdict };
  }

  /**
   * Upload a test set, then immediately run the reference solution against
   * every case (P2-04). A set the reference fails is **rejected**, which is
   * what catches trailing-newline and number-format mistakes before they cost
   * a cohort their marks.
   */
  @Post('problems/:id/test-cases')
  @HttpCode(200)
  async uploadCases(
    @Param('id') problemId: string,
    @Body(zodPipe(UploadCasesSchema)) body: { zipBase64: string; sampleCount: number },
    @CurrentUser() user: JwtClaims,
    @Req() request: FastifyRequest,
  ): Promise<{ total: number; samples: number; version: number; referenceVerdict: string }> {
    await this.exams.assertCanEditProblem(problemId, user);

    const parsed = this.testCases.parseArchive(Buffer.from(body.zipBase64, 'base64'));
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
  async listCases(
    @Param('id') problemId: string,
    @CurrentUser() user: JwtClaims,
  ): Promise<TestCaseSummaryDto[]> {
    await this.exams.assertCanEditProblem(problemId, user);
    const rows = await this.prisma.testCase.findMany({
      where: { problemId },
      orderBy: { index: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      index: row.index,
      isSample: row.isSample,
      points: Number(row.points),
      inputBytes: row.inputBytes,
      expectedOutputBytes: row.expectedOutputBytes,
    }));
  }

  @Post('problems/:id/verify-reference')
  @HttpCode(200)
  async verifyReference(
    @Param('id') problemId: string,
    @CurrentUser() user: JwtClaims,
    @Req() request: FastifyRequest,
  ): Promise<{ passed: boolean; verdict: string; failedCases: number[] }> {
    await this.exams.assertCanEditProblem(problemId, user);
    return this.verifier.verify(problemId, request.id as string);
  }

  // ── helpers ───────────────────────────────────────────────────────────────

  private async assertOwnsCourse(courseId: string, user: JwtClaims): Promise<void> {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { ownerId: true },
    });
    if (!course) throw new AppError(ErrorCode.NOT_FOUND);
    if (user.role !== 'ADMIN' && course.ownerId !== user.sub) {
      throw new AppError(ErrorCode.FORBIDDEN_ROLE);
    }
  }

  private async enrolledStudents(courseId: string): Promise<EnrolledStudentDto[]> {
    const rows = await this.prisma.enrolment.findMany({
      where: { courseId },
      include: {
        user: { select: { id: true, email: true, name: true, rollNumber: true, disabled: true } },
      },
      orderBy: { user: { rollNumber: 'asc' } },
    });
    return rows.map((e) => ({
      id: e.user.id,
      email: e.user.email,
      name: e.user.name,
      rollNumber: e.user.rollNumber,
      pendingCredentials: e.user.disabled,
    }));
  }
}

/**
 * A sentinel that is not a valid Argon2 hash, so `verify()` always fails on it.
 * A roster import must never produce an account somebody can sign in to.
 */
const PENDING_CREDENTIALS = 'PENDING_CREDENTIALS';

function toCourseDto(row: {
  id: string;
  code: string;
  title: string;
  term: string;
  createdAt: Date;
}): CourseDto {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    term: row.term,
    createdAt: row.createdAt.toISOString(),
  };
}
