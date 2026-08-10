import { Controller, Get } from '@nestjs/common';
import type { JwtClaims } from '@invigil/protocol';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/public.decorator';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Read-only course listing. P2-01 turns this into full CRUD with CSV
 * enrolment import; for now it exists to prove `@Roles()` actually keeps a
 * student out of a teacher's data.
 */
@Controller('api/v1/courses')
export class CoursesController {
  constructor(private readonly prisma: PrismaService) {}

  @Roles('TEACHER', 'ADMIN')
  @Get()
  async list(@CurrentUser() user: JwtClaims) {
    const courses = await this.prisma.course.findMany({
      where: user.role === 'ADMIN' ? {} : { ownerId: user.sub },
      orderBy: [{ term: 'desc' }, { code: 'asc' }],
      include: { _count: { select: { enrolments: true, exams: true } } },
    });

    return courses.map((c) => ({
      id: c.id,
      code: c.code,
      title: c.title,
      term: c.term,
      students: c._count.enrolments,
      exams: c._count.exams,
      createdAt: c.createdAt.toISOString(),
    }));
  }
}
