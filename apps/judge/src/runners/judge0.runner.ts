import {
  type CaseResult,
  type ExecutionRequest,
  type ExecutionResult,
  type Language,
  type Runner,
  type RunnerHealth,
  type Verdict,
} from '@invigil/protocol';
import { outputMatches, scrubPaths, truncateOutput } from '../verdict/compare';
import { overallVerdict } from './local.runner';

/**
 * Judge0Runner — the schedule hedge from §6 of the development plan.
 *
 * A self-hosted Judge0 already solves sandboxing, resource accounting and
 * language images. Putting it behind the same `Runner` interface unblocks
 * Phase 2 immediately, and swapping it for `SandboxRunner` later is a change
 * to one environment variable.
 *
 * We deliberately do **not** use Judge0's own expected-output comparison:
 * verdicts must come from our comparison modes (P1-08) so that a Judge0-backed
 * exam and a sandbox-backed exam grade identically. Judge0 executes; we judge.
 */

/** Judge0 language ids for the standard CE image (v1.13.x). */
const JUDGE0_LANGUAGE_ID: Record<Language, number> = {
  c: 50, // C (GCC 9.2.0)
  cpp: 54, // C++ (GCC 9.2.0)
  python: 71, // Python (3.8.1)
  java: 62, // Java (OpenJDK 13.0.1)
};

/** Judge0 status ids → our verdicts. */
const STATUS_TO_VERDICT: Record<number, Verdict> = {
  3: 'AC', // Accepted (we re-check the output ourselves anyway)
  4: 'WA', // Wrong Answer
  5: 'TLE', // Time Limit Exceeded
  6: 'CE', // Compilation Error
  7: 'RE', // Runtime Error (SIGSEGV)
  8: 'RE', // SIGXFSZ
  9: 'RE', // SIGFPE
  10: 'RE', // SIGABRT
  11: 'RE', // NZEC
  12: 'RE', // Other
  13: 'IE', // Internal Error
  14: 'IE', // Exec Format Error
};

export interface Judge0Options {
  baseUrl: string;
  authToken?: string | undefined;
  outputCapBytes: number;
  /** Wall-clock ceiling for one batch, independent of per-case limits. */
  requestTimeoutMs?: number;
}

interface Judge0Submission {
  token: string;
  status?: { id: number; description: string };
  stdout: string | null;
  stderr: string | null;
  compile_output: string | null;
  message: string | null;
  time: string | null;
  memory: number | null;
  exit_code: number | null;
}

export class Judge0Runner implements Runner {
  readonly name = 'judge0';

  constructor(private readonly options: Judge0Options) {}

  async execute(req: ExecutionRequest): Promise<ExecutionResult> {
    const started = Date.now();
    const languageId = JUDGE0_LANGUAGE_ID[req.language];

    // One Judge0 submission per test case, sent as a single batch so the
    // round-trip cost is paid once rather than per case.
    const submissions = req.cases.map((testCase) => ({
      language_id: languageId,
      source_code: b64(req.source),
      stdin: b64(testCase.input),
      cpu_time_limit: req.limits.cpuSeconds,
      wall_time_limit: req.limits.cpuSeconds * 2,
      memory_limit: req.limits.memoryKb,
      max_file_size: 8_192,
      // Judge0 must not decide the verdict; we compare the output ourselves.
      expected_output: null,
    }));

    const created = await this.post<{ token: string }[]>('/submissions/batch?base64_encoded=true', {
      submissions,
    });
    const tokens = created.map((c) => c.token);
    const results = await this.awaitBatch(tokens, req.limits.cpuSeconds * 2 * 1000 + 10_000);

    // A compile error is reported identically on every case; report it once.
    const compileFailure = results.find((r) => r.status?.id === 6);
    if (compileFailure) {
      const compileOutput = decode(compileFailure.compile_output) || decode(compileFailure.message);
      return this.finish(req, 'CE', [], scrubOrNull(compileOutput), started);
    }

    const cases: CaseResult[] = [];
    for (const [index, testCase] of req.cases.entries()) {
      const result = results[index];
      if (!result) {
        cases.push(internalErrorCase(testCase.id, testCase.index));
        continue;
      }

      const stdout = decode(result.stdout);
      const capped = truncateOutput(stdout, this.options.outputCapBytes);
      const statusId = result.status?.id ?? 13;

      let verdict: Verdict;
      if (statusId === 3) {
        // Judge0 ran it cleanly — now *we* decide whether it is right.
        verdict = capped.truncated
          ? 'OLE'
          : outputMatches(capped.text, testCase.expectedOutput, {
                mode: req.comparison,
                epsilon: req.epsilon,
              })
            ? 'AC'
            : 'WA';
      } else {
        verdict = STATUS_TO_VERDICT[statusId] ?? 'IE';
        // Judge0 reports an out-of-memory kill as a runtime error; the memory
        // number is what distinguishes MLE from a genuine crash.
        if (verdict === 'RE' && (result.memory ?? 0) >= req.limits.memoryKb) verdict = 'MLE';
      }

      cases.push({
        caseId: testCase.id,
        index: testCase.index,
        verdict,
        wallMs: Math.round(Number(result.time ?? 0) * 1000),
        cpuMs: Math.round(Number(result.time ?? 0) * 1000),
        peakMemoryKb: result.memory ?? 0,
        exitCode: result.exit_code,
        killReason: statusId === 5 ? 'TO' : statusId >= 7 && statusId <= 12 ? 'SG' : null,
        signal: null,
        ...(testCase.isSample
          ? {
              stdout: capped.text,
              stderr: scrubPaths(truncateOutput(decode(result.stderr), 4_096).text),
            }
          : {}),
        truncated: capped.truncated,
        pointsAwarded: verdict === 'AC' ? testCase.points : 0,
      });

      if (req.stopOnFirstFailure && verdict !== 'AC') break;
    }

    return this.finish(req, overallVerdict(cases), cases, null, started);
  }

  async warmup(): Promise<void> {
    // Judge0 manages its own worker pool.
  }

  async health(): Promise<RunnerHealth> {
    try {
      const workers = await this.get<{ available: number; idle: number }[]>('/workers');
      const available = workers.reduce((sum, w) => sum + (w.available ?? 0), 0);
      return {
        runnerName: this.name,
        ready: true,
        pool: { c: available, cpp: available, python: available, java: available },
      };
    } catch {
      return {
        runnerName: this.name,
        ready: false,
        pool: { c: 0, cpp: 0, python: 0, java: 0 },
      };
    }
  }

  /** Poll the batch until every submission leaves the queued/processing states. */
  private async awaitBatch(tokens: string[], timeoutMs: number): Promise<Judge0Submission[]> {
    const deadline = Date.now() + timeoutMs;
    const fields = 'token,status,stdout,stderr,compile_output,message,time,memory,exit_code';
    let delay = 100;

    for (;;) {
      const body = await this.get<{ submissions: Judge0Submission[] }>(
        `/submissions/batch?base64_encoded=true&tokens=${tokens.join(',')}&fields=${fields}`,
      );
      const settled = body.submissions.every((s) => (s.status?.id ?? 0) > 2);
      if (settled) return body.submissions;

      if (Date.now() > deadline) {
        throw new Error('judge0 batch did not settle before the deadline');
      }
      await sleep(delay);
      delay = Math.min(delay * 1.5, 1_000);
    }
  }

  private finish(
    req: ExecutionRequest,
    verdict: Verdict,
    cases: CaseResult[],
    compileOutput: string | null,
    started: number,
  ): ExecutionResult {
    return {
      executionId: req.executionId,
      verdict,
      compileOutput,
      compileMs: 0,
      cases,
      casesPassed: cases.filter((c) => c.verdict === 'AC').length,
      casesTotal: req.cases.length,
      score: cases.reduce((sum, c) => sum + c.pointsAwarded, 0),
      maxScore: req.cases.reduce((sum, c) => sum + c.points, 0),
      totalWallMs: Date.now() - started,
      maxPeakMemoryKb: cases.reduce((max, c) => Math.max(max, c.peakMemoryKb), 0),
      cached: false,
      runnerName: this.name,
      finishedAt: new Date().toISOString(),
    };
  }

  private async get<T>(path: string): Promise<T> {
    return this.request<T>('GET', path);
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>('POST', path, body);
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await fetch(`${this.options.baseUrl}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(this.options.authToken ? { 'X-Auth-Token': this.options.authToken } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(this.options.requestTimeoutMs ?? 60_000),
    });

    if (!response.ok) {
      throw new Error(`judge0 ${method} ${path} failed: ${response.status}`);
    }
    return (await response.json()) as T;
  }
}

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const decode = (s: string | null) => (s ? Buffer.from(s, 'base64').toString('utf8') : '');
const scrubOrNull = (s: string) => (s ? scrubPaths(s) : null);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function internalErrorCase(caseId: string, index: number): CaseResult {
  return {
    caseId,
    index,
    verdict: 'IE',
    wallMs: 0,
    cpuMs: 0,
    peakMemoryKb: 0,
    exitCode: null,
    killReason: 'XX',
    signal: null,
    truncated: false,
    pointsAwarded: 0,
  };
}
