import { z } from 'zod';

/** Judge worker configuration. Same 12-factor discipline as the API (§4). */
export const JudgeEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url(),

    RUNNER: z.enum(['sandbox', 'judge0', 'local']).default('local'),
    JUDGE_CONCURRENCY: z.coerce.number().int().positive().default(6),
    EXEC_OUTPUT_CAP_BYTES: z.coerce.number().int().positive().default(65_536),

    JUDGE0_URL: z.string().url().default('http://localhost:2358'),
    JUDGE0_TOKEN: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.RUNNER === 'local' && env.NODE_ENV !== 'development') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['RUNNER'],
        message:
          "RUNNER='local' runs untrusted code without isolation and is only allowed when NODE_ENV=development",
      });
    }
  });

export type JudgeEnv = z.infer<typeof JudgeEnvSchema>;

export function loadJudgeEnv(source: NodeJS.ProcessEnv = process.env): JudgeEnv {
  const parsed = JudgeEnvSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new Error(`Invalid judge configuration:\n${lines.join('\n')}`);
  }
  return parsed.data;
}
