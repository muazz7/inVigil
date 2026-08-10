import { Worker } from 'bullmq';
import IORedis from 'ioredis';
import pino from 'pino';
import {
  ExecutionJobSchema,
  QUEUE_RUN,
  QUEUE_SUBMIT,
  type ExecutionResult,
  type QueueName,
} from '@invigil/protocol';
import { PrismaClient } from '@invigil/db';
import { loadJudgeEnv } from './config';
import { createRunner } from './runners/runner.factory';

/**
 * The judge worker (P1-06).
 *
 * Consumes both execution queues, runs the job through whichever `Runner` the
 * config selected, and writes the result to Postgres. The API never blocks on
 * execution — it enqueues and the client polls (WebSocket push arrives in
 * Phase 3).
 */
const env = loadJudgeEnv();

const logger = pino({
  level: env.LOG_LEVEL,
  ...(env.NODE_ENV === 'development'
    ? {
        transport: {
          target: 'pino-pretty',
          options: { singleLine: true, translateTime: 'HH:MM:ss' },
        },
      }
    : {}),
});

const prisma = new PrismaClient();

const runner = createRunner({
  runner: env.RUNNER,
  nodeEnv: env.NODE_ENV,
  outputCapBytes: env.EXEC_OUTPUT_CAP_BYTES,
  judge0Url: env.JUDGE0_URL,
  judge0Token: env.JUDGE0_TOKEN,
});

const connection = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });

function createWorker(queue: QueueName): Worker {
  return new Worker(
    queue,
    async (job) => {
      const { request, requestId } = ExecutionJobSchema.parse(job.data);
      const waitedMs = Date.now() - (job.timestamp ?? Date.now());
      const log = logger.child({
        requestId,
        executionId: request.executionId,
        queue,
        language: request.language,
      });

      log.info({ waitedMs, cases: request.cases.length }, 'execution started');

      let result: ExecutionResult;
      try {
        result = await runner.execute(request);
      } catch (err) {
        log.error({ err }, 'runner threw; recording an internal error');
        // An IE is the platform's fault, never the student's. Record it so the
        // student sees "your work is safe" rather than a spinner forever.
        result = {
          executionId: request.executionId,
          verdict: 'IE',
          compileOutput: null,
          compileMs: 0,
          cases: [],
          casesPassed: 0,
          casesTotal: request.cases.length,
          score: 0,
          maxScore: request.cases.reduce((sum, c) => sum + c.points, 0),
          totalWallMs: 0,
          maxPeakMemoryKb: 0,
          cached: false,
          runnerName: runner.name,
          finishedAt: new Date().toISOString(),
        };
      }

      await prisma.execution.update({
        where: { id: request.executionId },
        data: {
          verdict: result.verdict,
          casesPassed: result.casesPassed,
          casesTotal: result.casesTotal,
          queuedMs: waitedMs,
          compileMs: result.compileMs,
          totalWallMs: result.totalWallMs,
          runnerName: result.runnerName,
          resultJson: result as unknown as object,
          finishedAt: new Date(),
        },
      });

      log.info(
        {
          verdict: result.verdict,
          casesPassed: result.casesPassed,
          casesTotal: result.casesTotal,
          totalWallMs: result.totalWallMs,
        },
        'execution finished',
      );

      return result;
    },
    {
      connection,
      concurrency: env.JUDGE_CONCURRENCY,
    },
  );
}

const workers = [createWorker(QUEUE_RUN), createWorker(QUEUE_SUBMIT)];

for (const worker of workers) {
  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err }, 'job failed');
  });
}

logger.info(
  { runner: runner.name, concurrency: env.JUDGE_CONCURRENCY, queues: [QUEUE_RUN, QUEUE_SUBMIT] },
  'invigil judge worker started',
);

if (env.RUNNER === 'local') {
  logger.warn(
    'RUNNER=local provides NO isolation. Development only — never point this at real students.',
  );
}

// Graceful shutdown: finish in-flight jobs rather than losing a student's run.
async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'draining judge workers');
  await Promise.all(workers.map((w) => w.close()));
  await prisma.$disconnect();
  await connection.quit();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
