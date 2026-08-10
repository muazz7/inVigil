import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts', 'src/index.ts'],
      // §4 conventions: 70% gate on packages/protocol.
      thresholds: { lines: 70, functions: 70, branches: 70, statements: 70 },
    },
  },
});
