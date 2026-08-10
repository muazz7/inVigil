import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExecutionRequest } from '@invigil/protocol';
import { Judge0Runner } from './judge0.runner';

/**
 * Judge0 itself needs a Linux host with cgroup v1, so these tests run against
 * a stub that speaks the same HTTP contract. They prove the parts that are
 * ours: request encoding, the status→verdict mapping, and — most importantly —
 * that *we* decide AC/WA from our own comparison modes rather than trusting
 * Judge0's expected-output check.
 */

interface StubCase {
  statusId: number;
  stdout?: string;
  stderr?: string;
  compileOutput?: string;
  time?: string;
  memory?: number;
  exitCode?: number | null;
}

let server: Server;
let baseUrl: string;
let stub: StubCase[] = [];
let lastSubmissions: Record<string, unknown>[] = [];

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? '';

    if (req.method === 'POST' && url.startsWith('/submissions/batch')) {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        lastSubmissions = (JSON.parse(body) as { submissions: Record<string, unknown>[] })
          .submissions;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(lastSubmissions.map((_, i) => ({ token: `t${i}` }))));
      });
      return;
    }

    if (req.method === 'GET' && url.startsWith('/submissions/batch')) {
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          submissions: stub.map((s, i) => ({
            token: `t${i}`,
            status: { id: s.statusId, description: 'stub' },
            stdout: s.stdout === undefined ? null : b64(s.stdout),
            stderr: s.stderr === undefined ? null : b64(s.stderr),
            compile_output: s.compileOutput === undefined ? null : b64(s.compileOutput),
            message: null,
            time: s.time ?? '0.01',
            memory: s.memory ?? 1024,
            exit_code: s.exitCode ?? 0,
          })),
        }),
      );
      return;
    }

    if (req.method === 'GET' && url.startsWith('/workers')) {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify([{ available: 4, idle: 2 }]));
      return;
    }

    res.statusCode = 404;
    res.end('{}');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function runner(): Judge0Runner {
  return new Judge0Runner({ baseUrl, outputCapBytes: 65_536 });
}

function request(overrides: Partial<ExecutionRequest> = {}): ExecutionRequest {
  return {
    executionId: '11111111-1111-4111-8111-111111111111',
    mode: 'run',
    language: 'cpp',
    source: '#include <cstdio>\nint main(){puts("15");}',
    limits: { cpuSeconds: 1, memoryKb: 262_144, outputBytes: 65_536, processes: 64 },
    comparison: 'trim_trailing',
    epsilon: 1e-6,
    stopOnFirstFailure: false,
    cases: [
      {
        id: '22222222-2222-4222-8222-222222222222',
        index: 0,
        isSample: true,
        input: '5\n',
        expectedOutput: '15\n',
        points: 10,
      },
    ],
    ...overrides,
  };
}

describe('Judge0Runner', () => {
  it('base64-encodes the source and stdin, and sends the configured limits', async () => {
    stub = [{ statusId: 3, stdout: '15\n' }];
    await runner().execute(request());

    const submission = lastSubmissions[0]!;
    expect(submission.language_id).toBe(54); // C++
    expect(Buffer.from(String(submission.source_code), 'base64').toString()).toContain('int main');
    expect(Buffer.from(String(submission.stdin), 'base64').toString()).toBe('5\n');
    expect(submission.cpu_time_limit).toBe(1);
    expect(submission.wall_time_limit).toBe(2);
    expect(submission.memory_limit).toBe(262_144);
  });

  it('never delegates the verdict to Judge0', async () => {
    stub = [{ statusId: 3, stdout: '15\n' }];
    await runner().execute(request());
    // Judge0 would grade for us if we sent expected_output. We must not.
    expect(lastSubmissions[0]!.expected_output).toBeNull();
  });

  it('accepts output that matches under our comparison mode', async () => {
    stub = [{ statusId: 3, stdout: '15\n' }];
    const result = await runner().execute(request());
    expect(result.verdict).toBe('AC');
    expect(result.casesPassed).toBe(1);
    expect(result.score).toBe(10);
  });

  it('applies trim_trailing even when Judge0 says the run was clean', async () => {
    stub = [{ statusId: 3, stdout: '15' }];
    const result = await runner().execute(request());
    expect(result.verdict).toBe('AC');
  });

  it('marks a clean run with wrong output as WA, not AC', async () => {
    stub = [{ statusId: 3, stdout: '16\n' }];
    const result = await runner().execute(request());
    expect(result.verdict).toBe('WA');
    expect(result.score).toBe(0);
  });

  it('maps a compile error once, not per case', async () => {
    stub = [{ statusId: 6, compileOutput: '/box/main.cpp:2:1: error: expected ;' }];
    const result = await runner().execute(request());
    expect(result.verdict).toBe('CE');
    expect(result.cases).toHaveLength(0);
    // Sandbox paths must never reach a student.
    expect(result.compileOutput).toBe('main.cpp:2:1: error: expected ;');
  });

  it('maps a time limit to TLE', async () => {
    stub = [{ statusId: 5 }];
    expect((await runner().execute(request())).verdict).toBe('TLE');
  });

  it('distinguishes MLE from a plain runtime error by memory used', async () => {
    stub = [{ statusId: 7, memory: 262_144 }];
    expect((await runner().execute(request())).verdict).toBe('MLE');

    stub = [{ statusId: 7, memory: 2_048 }];
    expect((await runner().execute(request())).verdict).toBe('RE');
  });

  it('reports sample-case output but withholds hidden-case output', async () => {
    stub = [
      { statusId: 3, stdout: '15\n' },
      { statusId: 3, stdout: '99\n' },
    ];
    const result = await runner().execute(
      request({
        cases: [
          {
            id: '22222222-2222-4222-8222-222222222222',
            index: 0,
            isSample: true,
            input: '5\n',
            expectedOutput: '15\n',
            points: 5,
          },
          {
            id: '33333333-3333-4333-8333-333333333333',
            index: 1,
            isSample: false,
            input: '9\n',
            expectedOutput: '99\n',
            points: 5,
          },
        ],
      }),
    );

    expect(result.cases[0]?.stdout).toBe('15\n');
    expect(result.cases[1]?.stdout).toBeUndefined();
  });

  it('stops at the first failure when asked', async () => {
    stub = [
      { statusId: 3, stdout: 'wrong\n' },
      { statusId: 3, stdout: '99\n' },
    ];
    const result = await runner().execute(
      request({
        stopOnFirstFailure: true,
        cases: [
          {
            id: '22222222-2222-4222-8222-222222222222',
            index: 0,
            isSample: false,
            input: '5\n',
            expectedOutput: '15\n',
            points: 5,
          },
          {
            id: '33333333-3333-4333-8333-333333333333',
            index: 1,
            isSample: false,
            input: '9\n',
            expectedOutput: '99\n',
            points: 5,
          },
        ],
      }),
    );

    expect(result.cases).toHaveLength(1);
    expect(result.verdict).toBe('WA');
  });

  it('reports health from the workers endpoint', async () => {
    const health = await runner().health();
    expect(health.ready).toBe(true);
    expect(health.runnerName).toBe('judge0');
    expect(health.pool.cpp).toBe(4);
  });

  it('reports not-ready rather than throwing when Judge0 is unreachable', async () => {
    const offline = new Judge0Runner({
      baseUrl: 'http://127.0.0.1:1',
      outputCapBytes: 1024,
      requestTimeoutMs: 500,
    });
    const health = await offline.health();
    expect(health.ready).toBe(false);
  });
});
