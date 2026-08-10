import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import { createHash, randomUUID } from 'node:crypto';
import IORedis, { type Redis } from 'ioredis';
import {
  EXECUTION_CACHE_TTL_SECONDS,
  EXEC_COOLDOWN_MS,
  ErrorCode,
  QUEUE_OPTIONS,
  QUEUE_RUN,
  QUEUE_SUBMIT,
  executionCacheKey,
  type CreateExecutionRequest,
  type ExecutionRequest,
  type ExecutionResult,
  type Language,
  type QueueName,
  type TestCaseInput,
} from '@invigil/protocol';
import { AppError } from '../common/app-error';
import { loadEnv } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { TestDataService } from '../storage/testdata.service';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class ExecutionsService implements OnModuleDestroy {
  private readonly env = loadEnv();
  private readonly queues: Record<QueueName, Queue>;
  private readonly queueConnection: Redis;

  constructor(
    private readonly prisma: PrismaService,
    private readonly testData: TestDataService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {
    // BullMQ requires `maxRetriesPerRequest: null`, which conflicts with the
    // settings we want on the general-purpose client, so it gets its own.
    this.queueConnection = new IORedis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
    this.queues = {
      [QUEUE_RUN]: new Queue(QUEUE_RUN, { connection: this.queueConnection }),
      [QUEUE_SUBMIT]: new Queue(QUEUE_SUBMIT, { connection: this.queueConnection }),
    };
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all(Object.values(this.queues).map((q) => q.close()));
    await this.queueConnection.quit();
  }

  /**
   * Enqueue a run or submit. Returns immediately with an execution id; the
   * result is fetched by polling (P1-11). Phase 3 adds the WebSocket push and
   * keeps this path as the fallback.
   */
  async enqueue(
    input: CreateExecutionRequest,
    studentId: string,
    requestId?: string,
  ): Promise<{ executionId: string; cached: boolean }> {
    if (Buffer.byteLength(input.source, 'utf8') > this.env.EXEC_MAX_SOURCE_BYTES) {
      throw new AppError(ErrorCode.EXEC_SOURCE_TOO_LARGE, {
        limitBytes: this.env.EXEC_MAX_SOURCE_BYTES,
      });
    }

    const problem = await this.prisma.problem.findUnique({
      where: { id: input.problemId },
      include: { exam: true },
    });
    if (!problem) throw new AppError(ErrorCode.NOT_FOUND, { problemId: input.problemId });

    if (!problem.exam.allowedLanguages.includes(input.language)) {
      throw new AppError(ErrorCode.EXEC_LANGUAGE_NOT_ALLOWED, {
        allowed: problem.exam.allowedLanguages,
      });
    }

    await this.assertNotFlooding(studentId);

    // A `run` only ever sees sample cases; a `submit` sees everything.
    const cases = await this.loadCases(input.problemId, input.mode === 'run');
    if (cases.length === 0) {
      throw new AppError(ErrorCode.NOT_FOUND, { reason: 'no test cases for this problem' });
    }

    const sourceHash = sha256(input.source);
    const executionId = randomUUID();

    // P1-10: students re-run identical code constantly.
    const cacheKey = executionCacheKey(sourceHash, input.language, problem.testsetVersion);
    if (input.mode === 'run') {
      const hit = await this.redis.get(cacheKey);
      if (hit) {
        const cached = { ...(JSON.parse(hit) as ExecutionResult), executionId, cached: true };
        await this.recordExecution(executionId, input, studentId, sourceHash, cached);
        return { executionId, cached: true };
      }
    }

    await this.recordExecution(executionId, input, studentId, sourceHash, null);

    const limits = resolveLimits(problem.limits, input.language);
    const request: ExecutionRequest = {
      executionId,
      mode: input.mode,
      language: input.language,
      source: input.source,
      limits,
      comparison: problem.comparison as ExecutionRequest['comparison'],
      epsilon: problem.epsilon,
      cases,
      stopOnFirstFailure: input.mode === 'submit',
      sessionId: input.sessionId,
      problemId: input.problemId,
    };

    const queueName: QueueName = input.mode === 'run' ? QUEUE_RUN : QUEUE_SUBMIT;
    const options = QUEUE_OPTIONS[queueName];

    await this.queues[queueName].add(
      queueName,
      { request, requestId, enqueuedAt: new Date().toISOString() },
      {
        priority: options.priority,
        attempts: options.attempts,
        // A stale interactive result is worse than none.
        ...(queueName === QUEUE_RUN ? { removeOnFail: true } : {}),
        removeOnComplete: { age: options.removeOnCompleteSeconds },
      },
    );

    return { executionId, cached: false };
  }

  /** Poll target. Returns `null` while the job is still queued or running. */
  async getResult(executionId: string, studentId: string | null): Promise<ExecutionResult | null> {
    const execution = await this.prisma.execution.findUnique({
      where: { id: executionId },
      include: { session: { select: { studentId: true } } },
    });
    if (!execution) throw new AppError(ErrorCode.NOT_FOUND);

    // A student may only ever read their own execution.
    if (studentId && execution.session && execution.session.studentId !== studentId) {
      throw new AppError(ErrorCode.FORBIDDEN_ROLE);
    }

    if (!execution.resultJson) return null;
    const result = execution.resultJson as unknown as ExecutionResult;

    // Cache successful runs once the result exists (P1-10).
    if (execution.mode === 'run' && execution.verdict && execution.verdict !== 'IE') {
      const problem = execution.problemId
        ? await this.prisma.problem.findUnique({
            where: { id: execution.problemId },
            select: { testsetVersion: true },
          })
        : null;
      if (problem) {
        await this.redis.set(
          executionCacheKey(execution.sourceSha256, execution.language, problem.testsetVersion),
          JSON.stringify(result),
          'EX',
          EXECUTION_CACHE_TTL_SECONDS,
        );
      }
    }

    return result;
  }

  /**
   * One in-flight run per student and a short cooldown between runs (P1-11).
   * Both return friendly protocol errors rather than a silent queue.
   */
  private async assertNotFlooding(studentId: string): Promise<void> {
    const cooldownKey = `exec:cooldown:${studentId}`;
    const set = await this.redis.set(cooldownKey, '1', 'PX', EXEC_COOLDOWN_MS, 'NX');
    if (set === null) {
      const ttl = await this.redis.pttl(cooldownKey);
      throw new AppError(ErrorCode.EXEC_COOLDOWN, { retryAfterMs: Math.max(ttl, 0) });
    }

    const inFlight = await this.prisma.execution.count({
      where: {
        session: { studentId },
        finishedAt: null,
        createdAt: { gt: new Date(Date.now() - 60_000) },
      },
    });
    if (inFlight >= 1) throw new AppError(ErrorCode.EXEC_IN_FLIGHT);
  }

  private async recordExecution(
    executionId: string,
    input: CreateExecutionRequest,
    _studentId: string,
    sourceSha256: string,
    result: ExecutionResult | null,
  ): Promise<void> {
    await this.prisma.execution.create({
      data: {
        id: executionId,
        sessionId: input.sessionId,
        problemId: input.problemId,
        mode: input.mode,
        language: input.language,
        sourceSha256,
        ...(result
          ? {
              verdict: result.verdict,
              casesPassed: result.casesPassed,
              casesTotal: result.casesTotal,
              cached: true,
              runnerName: result.runnerName,
              resultJson: result as unknown as object,
              finishedAt: new Date(),
            }
          : {}),
      },
    });
  }

  private async loadCases(problemId: string, samplesOnly: boolean): Promise<TestCaseInput[]> {
    const rows = await this.prisma.testCase.findMany({
      where: { problemId, ...(samplesOnly ? { isSample: true } : {}) },
      orderBy: { index: 'asc' },
    });

    return Promise.all(
      rows.map(async (row) => ({
        id: row.id,
        index: row.index,
        isSample: row.isSample,
        input: await this.testData.read(row.inputKey),
        expectedOutput: await this.testData.read(row.expectedOutputKey),
        points: Number(row.points),
      })),
    );
  }
}

/** Per-problem limits are stored as `Record<Language, ResourceLimits>` JSON. */
function resolveLimits(limits: unknown, language: Language): ExecutionRequest['limits'] {
  const table = (limits ?? {}) as Record<string, ExecutionRequest['limits'] | undefined>;
  const found = table[language];
  if (found) return found;
  return { cpuSeconds: 2, memoryKb: 262_144, outputBytes: 65_536, processes: 64 };
}
