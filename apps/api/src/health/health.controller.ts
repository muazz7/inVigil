import { Controller, Get, Inject } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { Public } from '../auth/public.decorator';

/**
 * `/healthz` answers "is the process alive"; `/readyz` answers "can it serve
 * traffic" by actually touching Postgres and Redis. The exam-day runbook and
 * the container orchestrator both depend on the distinction.
 */
@Controller()
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Public()
  @Get('healthz')
  liveness(): { status: 'ok'; uptimeSeconds: number } {
    return { status: 'ok', uptimeSeconds: Math.round(process.uptime()) };
  }

  @Public()
  @Get('readyz')
  async readiness(): Promise<{
    status: 'ok' | 'degraded';
    checks: Record<string, { ok: boolean; latencyMs: number; error?: string }>;
  }> {
    const checks = {
      postgres: await timed(() => this.prisma.$queryRaw`SELECT 1`),
      redis: await timed(() => this.redis.ping()),
    };
    const ok = Object.values(checks).every((c) => c.ok);
    return { status: ok ? 'ok' : 'degraded', checks };
  }
}

async function timed(
  fn: () => Promise<unknown>,
): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const started = Date.now();
  try {
    await fn();
    return { ok: true, latencyMs: Date.now() - started };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'unknown error',
    };
  }
}
