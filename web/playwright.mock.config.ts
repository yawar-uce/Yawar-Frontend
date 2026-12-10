import { defineConfig, devices } from '@playwright/test';

/** The donor scenarios with Keycloak and the API simulated by page.route: no backend, so they run in every pull request. */
export default defineConfig({
  testDir: './e2e-mock',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    ['junit', { outputFile: process.env.PLAYWRIGHT_JUNIT_OUTPUT_FILE ?? 'test-results/e2e.xml' }],
  ],
  use: {
    baseURL: 'http://localhost:5173',
    // The report keeps the evidence of a failure, not of every step.
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
  },
});
