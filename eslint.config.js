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
    files: ['web/e2e/**/*.ts', 'web/e2e-mock/**/*.ts', 'web/playwright.config.ts', 'web/playwright.mock.config.ts', 'desktop/**/*.{js,mjs,ts}', 'mobile/**/*.{mjs,ts}', 'scripts/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
);
