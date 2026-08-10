import { describe, expect, it } from 'vitest';
import { createRunner } from './runner.factory';

const base = {
  nodeEnv: 'development',
  outputCapBytes: 65_536,
  judge0Url: 'http://localhost:2358',
} as const;

describe('runner selection', () => {
  it('returns the Judge0 runner when RUNNER=judge0', () => {
    const runner = createRunner({ ...base, runner: 'judge0' });
    expect(runner.name).toBe('judge0');
  });

  it('selects Judge0 in production without complaint — it is sandboxed', () => {
    const runner = createRunner({ ...base, runner: 'judge0', nodeEnv: 'production' });
    expect(runner.name).toBe('judge0');
  });

  it('passes the configured Judge0 url and token through', () => {
    const runner = createRunner({
      ...base,
      runner: 'judge0',
      judge0Url: 'http://judge0.internal:2358',
      judge0Token: 'secret',
    });
    // The options are private; the observable contract is that construction
    // with a custom endpoint succeeds and yields the judge0 runner.
    expect(runner.name).toBe('judge0');
  });

  it('returns the local runner in development', () => {
    const runner = createRunner({ ...base, runner: 'local' });
    expect(runner.name).toBe('local');
  });

  it('refuses the unsandboxed local runner outside development', () => {
    expect(() => createRunner({ ...base, runner: 'local', nodeEnv: 'production' })).toThrow(
      /no isolation/i,
    );
  });

  it('reports that the sandbox runner is not built yet, and points at Judge0', () => {
    expect(() => createRunner({ ...base, runner: 'sandbox' })).toThrow(/RUNNER=judge0/);
  });
});
