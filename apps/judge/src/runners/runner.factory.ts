import type { Runner } from '@invigil/protocol';
import { Judge0Runner } from './judge0.runner';
import { LocalRunner } from './local.runner';

export interface RunnerConfig {
  runner: 'sandbox' | 'judge0' | 'local';
  nodeEnv: string;
  outputCapBytes: number;
  judge0Url: string;
  judge0Token?: string | undefined;
}

/**
 * The one place a runner is chosen. Everything else in the system depends on
 * the `Runner` interface only, which is what makes the Judge0 fast-track a
 * config change rather than a rewrite (§6).
 */
export function createRunner(config: RunnerConfig): Runner {
  switch (config.runner) {
    case 'judge0':
      return new Judge0Runner({
        baseUrl: config.judge0Url,
        authToken: config.judge0Token,
        outputCapBytes: config.outputCapBytes,
      });

    case 'local':
      if (config.nodeEnv !== 'development' && config.nodeEnv !== 'test') {
        throw new Error(
          "RUNNER='local' provides no isolation and is rejected outside development",
        );
      }
      return new LocalRunner(config.outputCapBytes);

    case 'sandbox':
      throw new Error(
        'SandboxRunner (gVisor + isolate) arrives in P1-04. Use RUNNER=judge0 until then.',
      );
  }
}
