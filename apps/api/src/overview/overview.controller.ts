import { Controller, Get } from '@nestjs/common';
import type { JwtClaims } from '@invigil/protocol';
import { CurrentUser } from '../auth/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';

/**
 * The role-aware landing summary. Deliberately thin in Phase 0 — its job is to
 * prove that RBAC, the database and the typed client all line up end to end.
 * Phase 2 replaces the teacher branch with real course/exam management.
 */
export interface Overview {
  role: string;
  headline: string;
  stats: { label: string; value: number | string }[];
}

@Controller('api/v1/me')
export class OverviewController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('overview')
  async overview(@CurrentUser() user: JwtClaims): Promise<Overview> {
    switch (user.role) {
      case 'STUDENT':
        return this.studentOverview(user.sub);
      case 'TEACHER':
      case 'ADMIN':
        return this.teacherOverview(user.sub, user.role);
      default:
        return this.invigilatorOverview();
    }
  }

  private async studentOverview(userId: string): Promise<Overview> {
    const [enrolments, sessions, submitted] = await Promise.all([
      this.prisma.enrolment.count({ where: { userId } }),
      this.prisma.examSession.count({ where: { studentId: userId } }),
      this.prisma.examSession.count({ where: { studentId: userId, state: 'SUBMITTED' } }),
    ]);
    const upcoming = await this.prisma.exam.count({
      where: {
        state: 'PUBLISHED',
        closesAt: { gt: new Date() },
        course: { enrolments: { some: { userId } } },
      },
    });

    return {
      role: 'STUDENT',
      headline: upcoming > 0 ? 'You have an exam coming up.' : 'No exams scheduled right now.',
      stats: [
        { label: 'Courses', value: enrolments },
        { label: 'Upcoming exams', value: upcoming },
        { label: 'Sessions', value: sessions },
        { label: 'Submitted', value: submitted },
      ],
    };
  }

  private async teacherOverview(userId: string, role: string): Promise<Overview> {
    const courseFilter = role === 'ADMIN' ? {} : { ownerId: userId };
    const [courses, exams, published, sessions] = await Promise.all([
      this.prisma.course.count({ where: courseFilter }),
      this.prisma.exam.count({ where: { course: courseFilter } }),
      this.prisma.exam.count({ where: { course: courseFilter, state: 'PUBLISHED' } }),
      this.prisma.examSession.count({ where: { exam: { course: courseFilter } } }),
    ]);

    return {
      role,
      headline: courses === 0 ? 'Create your first course to get started.' : 'Your teaching space.',
      stats: [
        { label: 'Courses', value: courses },
        { label: 'Exams', value: exams },
        { label: 'Published', value: published },
        { label: 'Sessions recorded', value: sessions },
      ],
    };
  }

  private async invigilatorOverview(): Promise<Overview> {
    const [running, active] = await Promise.all([
      this.prisma.exam.count({ where: { state: 'RUNNING' } }),
      this.prisma.examSession.count({ where: { state: { in: ['ACTIVE', 'FROZEN'] } } }),
    ]);

    return {
      role: 'INVIGILATOR',
      headline: running > 0 ? 'An exam is in progress.' : 'No exam is currently running.',
      stats: [
        { label: 'Exams running', value: running },
        { label: 'Active sessions', value: active },
      ],
    };
  }
}
