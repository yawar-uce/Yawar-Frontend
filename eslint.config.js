import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/coverage/**', '**/playwright-report/**', '**/test-results/**', 'mobile/android/**'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    // Test data and helpers (@yawar/shared/testing, shared/src/testing/) must not end up in the app bundle: only tests and
    // the simulated API of the end-to-end tests may import them.
    files: ['web/src/**/*.{ts,tsx}', 'shared/src/**/*.ts'],
    ignores: ['**/*.test.{ts,tsx}', 'shared/src/testing/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@yawar/shared/testing', '@yawar/shared/testing/*', '**/testing', '**/testing/*'],
              message: 'Test fixtures and helpers are for tests only; import them from a *.test.ts file or the e2e mock.',
            },
          ],
        },
      ],
    },
  },
  {
    // The mock specs take `test` from the fixtures file: it asserts after each test that the simulated backends served nothing
    // that breaks their contract (web/e2e-mock/contractGuard.ts). Importing Playwright's own `test` would skip that check.
    files: ['web/e2e-mock/**/*.ts', 'desktop/e2e-mock/**/*.ts', 'mobile/e2e-mock/**/*.ts'],
    ignores: ['web/e2e-mock/fixtures.ts', '**/*.tmp.spec.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@playwright/test',
              // `test` by name, the default import (the same `test`) and, through ESLint, a namespace import of them.
              importNames: ['test', 'default'],
              message: "Import `test` from the e2e-mock fixtures file so a contract violation of the mock fails the test.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ['web/e2e/**/*.ts', 'web/e2e-mock/**/*.ts', 'web/playwright.config.ts', 'web/playwright.mock.config.ts', 'desktop/**/*.{js,mjs,ts}', 'mobile/**/*.{mjs,ts}', 'mobile/test/**/*.js', 'mobile/vitest.config.js', 'scripts/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    // The shell of the Android app runs in its WebView, next to the web app.
    files: ['mobile/shell/**/*.js'],
    languageOptions: { globals: globals.browser },
  },
);
