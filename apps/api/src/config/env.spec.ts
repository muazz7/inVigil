import { describe, expect, it } from 'vitest';
import { durationToSeconds, loadEnv } from './env';

const VALID: NodeJS.ProcessEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://invigil:pw@localhost:5432/invigil',
  REDIS_URL: 'redis://localhost:6379',
  S3_ENDPOINT: 'http://localhost:9000',
  S3_KEY: 'invigil',
  S3_SECRET: 'invigil',
  S3_BUCKET_PROVENANCE: 'invigil-provenance',
  S3_BUCKET_TESTDATA: 'invigil-testdata',
  JWT_SECRET: 'a'.repeat(32),
};

describe('config validation', () => {
  it('accepts a complete development config', () => {
    expect(() => loadEnv(VALID)).not.toThrow();
  });

  it('refuses to boot without a database url', () => {
    const { DATABASE_URL: _omitted, ...rest } = VALID;
    expect(() => loadEnv(rest)).toThrow(/DATABASE_URL/);
  });

  it('refuses a short jwt secret', () => {
    expect(() => loadEnv({ ...VALID, JWT_SECRET: 'too-short' })).toThrow(/JWT_SECRET/);
  });

  it('refuses the unsandboxed runner outside development', () => {
    expect(() =>
      loadEnv({ ...VALID, NODE_ENV: 'production', RUNNER: 'local', JWT_SECRET: 'b'.repeat(32) }),
    ).toThrow(/only allowed when NODE_ENV=development/);
  });

  it('allows the sandboxed runner in production', () => {
    expect(() =>
      loadEnv({ ...VALID, NODE_ENV: 'production', RUNNER: 'sandbox', JWT_SECRET: 'b'.repeat(32) }),
    ).not.toThrow();
  });

  it('refuses the development secret in production', () => {
    expect(() =>
      loadEnv({
        ...VALID,
        NODE_ENV: 'production',
        RUNNER: 'sandbox',
        JWT_SECRET: `dev_only_${'x'.repeat(30)}`,
      }),
    ).toThrow(/development JWT_SECRET/);
  });

  it('rejects a malformed token ttl', () => {
    expect(() => loadEnv({ ...VALID, JWT_ACCESS_TTL: '10 minutes' })).toThrow(/JWT_ACCESS_TTL/);
  });
});

describe('durationToSeconds', () => {
  it.each([
    ['30s', 30],
    ['10m', 600],
    ['2h', 7_200],
    ['7d', 604_800],
  ])('converts %s', (input, expected) => {
    expect(durationToSeconds(input)).toBe(expected);
  });
});
