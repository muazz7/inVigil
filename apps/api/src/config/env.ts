import { z } from 'zod';

/**
 * 12-factor config, validated by Zod at boot (§4). The app refuses to start on
 * a bad config — a mistyped DATABASE_URL should fail in the first second, not
 * during an exam.
 */

const DurationString = z.string().regex(/^\d+[smhd]$/, 'expected a duration like 10m, 7d, 30s');

export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url(),

    S3_ENDPOINT: z.string().url(),
    S3_REGION: z.string().default('us-east-1'),
    S3_KEY: z.string().min(1),
    S3_SECRET: z.string().min(1),
    S3_BUCKET_PROVENANCE: z.string().min(1),
    S3_BUCKET_TESTDATA: z.string().min(1),

    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
    JWT_ACCESS_TTL: DurationString.default('10m'),
    JWT_REFRESH_TTL: DurationString.default('7d'),
    AUTH_LOGIN_RATE_LIMIT: z.coerce.number().int().positive().default(10),
    AUTH_LOGIN_RATE_WINDOW_S: z.coerce.number().int().positive().default(60),

    API_PORT: z.coerce.number().int().positive().default(4000),
    API_HOST: z.string().default('0.0.0.0'),
    CORS_ORIGINS: z.string().default('http://localhost:3000'),

    RUNNER: z.enum(['sandbox', 'judge0', 'local']).default('local'),
    JUDGE_CONCURRENCY: z.coerce.number().int().positive().default(6),
    POOL_DEPTH_PER_LANG: z.coerce.number().int().positive().default(4),
    EXEC_MAX_SOURCE_BYTES: z.coerce.number().int().positive().default(65_536),
    EXEC_OUTPUT_CAP_BYTES: z.coerce.number().int().positive().default(65_536),

    WS_TICKET_TTL_S: z.coerce.number().int().positive().default(30),
    HEARTBEAT_MS: z.coerce.number().int().positive().default(5_000),
    TELEMETRY_BATCH_MS: z.coerce.number().int().positive().default(500),
    PROVENANCE_RETENTION_DAYS: z.coerce.number().int().positive().default(210),
  })
  .superRefine((env, ctx) => {
    // P1-02: the unsandboxed runner must never be reachable outside dev.
    if (env.RUNNER === 'local' && env.NODE_ENV !== 'development') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['RUNNER'],
        message:
          "RUNNER='local' runs untrusted code without isolation and is only allowed when NODE_ENV=development",
      });
    }
    if (env.NODE_ENV === 'production' && env.JWT_SECRET.startsWith('dev_only')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_SECRET'],
        message: 'the development JWT_SECRET must not be used in production',
      });
    }
  });

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join('\n')}`);
  }
  return parsed.data;
}

export function corsOrigins(env: Env): string[] {
  return env.CORS_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** `10m` → 600. Used for the access-token `expiresIn` we hand the client. */
export function durationToSeconds(value: string): number {
  const match = /^(\d+)([smhd])$/.exec(value);
  if (!match) throw new Error(`not a duration: ${value}`);
  const n = Number(match[1]);
  switch (match[2]) {
    case 's':
      return n;
    case 'm':
      return n * 60;
    case 'h':
      return n * 3_600;
    default:
      return n * 86_400;
  }
}

export const ENV = Symbol('INVIGIL_ENV');
