import { Injectable } from '@nestjs/common';
import { Queue, QueueEvents } from 'bullmq';
import IORedis, { type Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import {
  ErrorCode,
  QUEUE_SUBMIT,
  type ExecutionRequest,
  type ExecutionResult,
  type Language,
} from '@invigil/protocol';
import { AppError } from '../common/app-error';
import { loadEnv } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { TestDataService } from '../storage/testdata.service';

/**
 * Runs a problem's reference solution against its entire test set through the
 * real judge (P2-04).
 *
 * This is the gate that stops a broken test set reaching students. It is the
 * one place the API waits for a judge result rather than polling, because a
 * teacher pressing "upload" expects an answer, and it is not on the exam-day
 * hot path.
 */
@Injectable()
export class ReferenceVerifier {
  private readonly env = loadEnv();
  private readonly connection: Redis;
  private readonly queue: Queue;
  private readonly events: QueueEvents;

  constructor(
    private readonly prisma: PrismaService,
    private readonly testData: TestDataService,
  ) {
    this.connection = new IORedis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
    this.queue = new Queue(QUEUE_SUBMIT, { connection: this.connection });
    this.events = new QueueEvents(QUEUE_SUBMIT, { connection: this.connection.duplicate() });
  }

  async verify(
    problemId: string,
    requestId?: string,
  ): Promise<{ passed: boolean; verdict: string; failedCases: number[] }> {
    const problem = await this.prisma.problem.findUnique({
      where: { id: problemId },
      include: {
        referenceSolutions: true,
        testCases: { orderBy: { index: 'asc' } },
      },
    });
    if (!problem) throw new AppError(ErrorCode.NOT_FOUND);

    const reference = problem.referenceSolutions[0];
    if (!reference) {
      throw new AppError(ErrorCode.TESTCASE_REFERENCE_FAILED, {
        reason: 'no reference solution has been set for this problem',
      });
    }
    if (problem.testCases.length === 0) {
      throw new AppError(ErrorCode.TESTCASE_REFERENCE_FAILED, { reason: 'no test cases' });
    }

    const cases = await Promise.all(
      problem.testCases.map(async (c) => ({
        id: c.id,
        index: c.index,
        isSample: c.isSample,
        input: await this.testData.read(c.inputKey),
        expectedOutput: await this.testData.read(c.expectedOutputKey),
        points: Number(c.points),
      })),
    );

    const executionId = randomUUID();
    const limits = (problem.limits as Record<string, ExecutionRequest['limits']>)[
      reference.language
    ] ?? { cpuSeconds: 5, memoryKb: 524_288, outputBytes: 65_536, processes: 64 };

    const request: ExecutionRequest = {
      executionId,
      mode: 'submit',
      language: reference.language as Language,
      source: reference.source,
      // Reference verification gets a generous ceiling: we are checking
      // correctness of the data, not the teacher's algorithmic efficiency.
      limits: { ...limits, cpuSeconds: Math.max(limits.cpuSeconds, 5) },
      comparison: problem.comparison as ExecutionRequest['comparison'],
      epsilon: problem.epsilon,
      cases,
      stopOnFirstFailure: false,
      problemId,
    };

    await this.prisma.execution.create({
      data: {
        id: executionId,
        problemId,
        mode: 'submit',
        language: reference.language,
        sourceSha256: 'reference',
      },
    });

    const job = await this.queue.add(
      QUEUE_SUBMIT,
      { request, requestId, enqueuedAt: new Date().toISOString() },
      { priority: 1, attempts: 1, removeOnComplete: { age: 300 } },
    );

    let result: ExecutionResult;
    try {
      result = (await job.waitUntilFinished(this.events, 120_000)) as ExecutionResult;
    } catch {
      throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, {
        reason: 'the judge did not return a result in time',
      });
    }

    const failedCases = result.cases.filter((c) => c.verdict !== 'AC').map((c) => c.index);
    const passed = result.verdict === 'AC' && failedCases.length === 0;

    await this.prisma.referenceSolution.update({
      where: { problemId_language: { problemId, language: reference.language } },
      data: { lastVerdict: result.verdict, lastVerified: new Date() },
    });

    return { passed, verdict: result.verdict, failedCases };
  }
}
