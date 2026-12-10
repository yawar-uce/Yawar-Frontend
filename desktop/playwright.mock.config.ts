import { defineConfig } from '@playwright/test';

/**
 * The desktop app (Electron, started from the sources with the web build in desktop/dist) with Keycloak and the API
 * simulated by routes (YAW-223): no backend, so it runs in every pull request that brings desktop. On Linux it needs a
 * display: `xvfb-run -a npm run e2e:mock`. Build first: `npm run build`.
 */
export default defineConfig({
  testDir: './e2e-mock',
  workers: 1,
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    ['junit', { outputFile: process.env.PLAYWRIGHT_JUNIT_OUTPUT_FILE ?? 'test-results/e2e-desktop.xml' }],
  ],
});
