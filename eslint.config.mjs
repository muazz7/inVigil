import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/coverage/**',
      '**/.turbo/**',
      '**/generated/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      eqeqeq: ['error', 'always'],
    },
  },
  {
    files: ['apps/api/**/*.ts', 'apps/gateway/**/*.ts', 'apps/judge/**/*.ts'],
    rules: {
      // P0-08: structured logs only. A stray console.log is a log line with no
      // session_id/request_id correlation field.
      'no-console': 'error',

      // Off in the Nest apps on purpose. Nest resolves constructor injection
      // from `design:paramtypes`, which the compiler only emits for *value*
      // imports. Rewriting an injected class to `import type` erases the
      // metadata and the dependency silently becomes `undefined` at runtime —
      // a 500 on the first request, with nothing failing at build time.
      // See ADR 0003.
      '@typescript-eslint/consistent-type-imports': 'off',
    },
  },
  {
    files: ['**/*.config.{ts,mjs,js}', '**/scripts/**', '**/seed.ts', '**/*.spec.ts'],
    rules: {
      'no-console': 'off',
    },
  },
);
