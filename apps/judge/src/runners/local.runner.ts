import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

/**
 * LocalRunner — development only.
 *
 * ⚠️ This runner provides **no isolation**. It compiles and runs code as the
 * current user, with nothing but a wall-clock timeout between the process and
 * the machine. It exists so Phase 2 can be built and demonstrated before the
 * gVisor + isolate sandbox lands in Phase 1 proper.
 *
 * `loadEnv()` refuses to start the API with `RUNNER=local` unless
 * `NODE_ENV=development`, and the constructor below refuses a second time.
 * Do not weaken either check.
 *
 * What it does *not* do, and why it is not a judge:
 *   - no memory limit (so MLE is never reported)
 *   - no process limit (a fork bomb takes the host down)
 *   - no filesystem or network confinement
 *   - CPU time is approximated by wall time
 */
interface LanguageSpec {
  compile?: (dir: string, sourceFile: string) => { command: string; args: string[] };
  run: (dir: string, sourceFile: string) => { command: string; args: string[] };
  sourceName: string;
}

const IS_WINDOWS = process.platform === 'win32';
const EXE = IS_WINDOWS ? 'main.exe' : 'main';

const SPECS: Record<Language, LanguageSpec> = {
  // Language standards here are deliberately conservative. This runner uses
  // whatever compiler is on the developer's machine, which may be years older
  // than the GCC 13 pinned in the production images — the MinGW builds many
  // Windows developers have reject `-std=c17` outright. The sandbox and Judge0
  // runners use the pinned toolchain, so students always get the real standard.
  c: {
    sourceName: 'main.c',
    compile: (dir, src) => ({
      command: 'gcc',
      args: [src, '-O2', '-std=c11', '-o', join(dir, EXE), '-lm'],
    }),
    run: (dir) => ({ command: join(dir, EXE), args: [] }),
  },
  cpp: {
    sourceName: 'main.cpp',
    compile: (dir, src) => ({
      command: 'g++',
      args: [src, '-O2', '-std=c++14', '-o', join(dir, EXE)],
    }),
    run: (dir) => ({ command: join(dir, EXE), args: [] }),
  },
  python: {
    sourceName: 'main.py',
    // py_compile turns a syntax error into CE rather than RE (P1-05).
    compile: (_dir, src) => ({ command: pythonExe(), args: ['-m', 'py_compile', src] }),
    run: (_dir, src) => ({ command: pythonExe(), args: ['-S', '-B', src] }),
  },
  java: {
    sourceName: 'Main.java',
    compile: (dir, src) => ({ command: 'javac', args: ['-d', dir, src] }),
    run: (dir) => ({
      command: 'java',
      args: ['-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1', '-cp', dir, 'Main'],
    }),
  },
};

function pythonExe(): string {
  return IS_WINDOWS ? 'python' : 'python3';
}

export class LocalRunner implements Runner {
  readonly name = 'local';

  constructor(private readonly outputCapBytes: number) {
    if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test') {
      throw new Error(
        'LocalRunner executes untrusted code without isolation and must never run outside development',
      );
    }
  }

  async execute(req: ExecutionRequest): Promise<ExecutionResult> {
    const started = Date.now();
    const spec = SPECS[req.language];
    const dir = await mkdtemp(join(tmpdir(), 'invigil-'));

    try {
      const sourcePath = join(dir, spec.sourceName);
      await writeFile(sourcePath, req.source, 'utf8');

      // ── compile ──────────────────────────────────────────────────────────
      let compileMs = 0;
      let compileOutput: string | null = null;

      if (spec.compile) {
        const { command, args } = spec.compile(dir, sourcePath);
        const compileStarted = Date.now();
        const compiled = await this.spawnCapture(command, args, dir, '', 20_000);
        compileMs = Date.now() - compileStarted;

        const stderr = `${compiled.stdout}${compiled.stderr}`.trim();
        compileOutput = stderr ? scrubPaths(stderr) : null;

        if (compiled.exitCode !== 0) {
          return this.finish(req, 'CE', [], compileOutput, compileMs, started);
        }
      }

      // ── run each case ────────────────────────────────────────────────────
      const cases: CaseResult[] = [];
      for (const testCase of req.cases) {
        const { command, args } = spec.run(dir, sourcePath);
        const caseStarted = Date.now();
        const wallLimitMs = Math.round(req.limits.cpuSeconds * 2 * 1000);
        const out = await this.spawnCapture(command, args, dir, testCase.input, wallLimitMs);
        const wallMs = Date.now() - caseStarted;

        const capped = truncateOutput(out.stdout, this.outputCapBytes);
        let verdict: Verdict;

        if (out.timedOut) {
          verdict = 'TLE';
        } else if (capped.truncated) {
          verdict = 'OLE';
        } else if (out.exitCode !== 0) {
          verdict = 'RE';
        } else if (
          outputMatches(capped.text, testCase.expectedOutput, {
            mode: req.comparison,
            epsilon: req.epsilon,
          })
        ) {
          verdict = 'AC';
        } else {
          verdict = 'WA';
        }

        cases.push({
          caseId: testCase.id,
          index: testCase.index,
          verdict,
          wallMs,
          // No cgroup accounting here — wall time is the only honest number.
          cpuMs: wallMs,
          peakMemoryKb: 0,
          exitCode: out.exitCode,
          killReason: out.timedOut ? 'TO' : out.exitCode === 0 ? null : 'RE',
          signal: out.signal,
          // Only sample cases ever reveal their output to a student.
          ...(testCase.isSample
            ? { stdout: capped.text, stderr: scrubPaths(truncateOutput(out.stderr, 4_096).text) }
            : {}),
          truncated: capped.truncated,
          pointsAwarded: verdict === 'AC' ? testCase.points : 0,
        });

        if (req.stopOnFirstFailure && verdict !== 'AC') break;
      }

      const verdict = overallVerdict(cases);
      return this.finish(req, verdict, cases, compileOutput, compileMs, started);
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => {
        // A leaked temp directory in dev is untidy, not a failure.
      });
    }
  }

  async warmup(): Promise<void> {
    // Nothing to warm: there is no pool without a sandbox.
  }

  async health(): Promise<RunnerHealth> {
    return {
      runnerName: this.name,
      ready: true,
      pool: { c: 0, cpp: 0, python: 0, java: 0 },
    };
  }

  private finish(
    req: ExecutionRequest,
    verdict: Verdict,
    cases: CaseResult[],
    compileOutput: string | null,
    compileMs: number,
    started: number,
  ): ExecutionResult {
    const casesPassed = cases.filter((c) => c.verdict === 'AC').length;
    return {
      executionId: req.executionId,
      verdict,
      compileOutput,
      compileMs,
      cases,
      casesPassed,
      casesTotal: req.cases.length,
      score: cases.reduce((sum, c) => sum + c.pointsAwarded, 0),
      maxScore: req.cases.reduce((sum, c) => sum + c.points, 0),
      totalWallMs: Date.now() - started,
      maxPeakMemoryKb: 0,
      cached: false,
      runnerName: this.name,
      finishedAt: new Date().toISOString(),
    };
  }

  private spawnCapture(
    command: string,
    args: string[],
    cwd: string,
    stdin: string,
    timeoutMs: number,
  ): Promise<{
    stdout: string;
    stderr: string;
    exitCode: number | null;
    signal: number | null;
    timedOut: boolean;
  }> {
    return new Promise((resolve) => {
      const child = spawn(command, args, {
        cwd,
        windowsHide: true,
        // No shell: student source must never reach a command interpreter.
        shell: false,
      });

      let stdout = '';
      let stderr = '';
      let timedOut = false;
      let settled = false;

      // Hard cap on captured bytes so a runaway printf cannot exhaust memory
      // before the wall-clock timer fires.
      const hardCap = this.outputCapBytes * 4;

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, timeoutMs);

      child.stdout.on('data', (chunk: Buffer) => {
        if (stdout.length < hardCap) stdout += chunk.toString('utf8');
        else child.kill('SIGKILL');
      });
      child.stderr.on('data', (chunk: Buffer) => {
        if (stderr.length < hardCap) stderr += chunk.toString('utf8');
      });

      const settle = (exitCode: number | null, signal: NodeJS.Signals | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ stdout, stderr, exitCode, signal: signal ? 1 : null, timedOut });
      };

      child.on('error', (err) => {
        stderr += `\n${err.message}`;
        settle(127, null);
      });
      child.on('close', settle);

      child.stdin.on('error', () => {
        // The program may exit without reading stdin; that is not our problem.
      });
      child.stdin.end(stdin);
    });
  }
}

/** First non-AC case decides the verdict; all AC means AC. */
export function overallVerdict(cases: CaseResult[]): Verdict {
  if (cases.length === 0) return 'IE';
  const failed = cases.find((c) => c.verdict !== 'AC');
  return failed ? failed.verdict : 'AC';
}
