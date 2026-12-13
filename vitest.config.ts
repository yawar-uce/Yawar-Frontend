import { defineConfig } from 'vitest/config';

// Kinds of tests (YAW-223): each one is a job of ci and a check of the pull request. "unit" is the logic (the .ts files
// of web, shared, desktop, scripts) and "functional" the screens, rendered with Testing Library (the .tsx files of web)
// and the client of shared against a real HTTP server (shared-functional).
export default defineConfig({
  test: {
    projects: [
      { test: { name: 'shared', include: ['shared/src/**/*.test.ts'], exclude: ['**/*.functional.test.ts'], environment: 'node' } },
      { test: { name: 'shared-functional', include: ['shared/src/**/*.functional.test.ts'], environment: 'node' } },
      'desktop',
      'mobile',
      { test: { name: 'scripts', include: ['scripts/**/*.test.mjs'], environment: 'node' } },
      { extends: './web/vite.config.ts', test: { name: 'web-logic', include: ['web/src/**/*.test.ts'] } },
      { extends: './web/vite.config.ts', test: { name: 'web-screens', include: ['web/src/**/*.test.tsx'] } },
    ],
    coverage: {
      provider: 'v8',
      include: ['web/src/**/*.{ts,tsx}', 'shared/src/**/*.ts', 'desktop/src/**/*.js', 'desktop/shell/offlineState.js', 'mobile/shell/**/*.js', 'mobile/scripts/{shellAssets,androidVersion}.mjs', 'scripts/**/*.mjs'],
      // The entry points only wire things together; the end-to-end tests run them.
      exclude: ['**/*.test.{ts,tsx,js,mjs}', 'web/src/main.tsx', 'desktop/src/main.js', 'mobile/shell/shell.js', 'mobile/shell/errorPage.js'],
      thresholds: { lines: 70, functions: 70, branches: 70, statements: 70 },
    },
  },
});
