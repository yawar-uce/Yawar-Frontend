import { defineConfig, devices } from '@playwright/test';

/**
 * The donor scenarios with Keycloak and the API simulated by page.route: no backend, so they run in every pull request.
 *
 * Two modes over the same simulated backend (YAW-247): by default the functional scenarios; with VISUAL=1 only the visual
 * regression (visual.mock.spec.ts and visualComponents.mock.spec.ts), run by .github/suites/visual-web.sh. They are kept
 * apart because the baselines are Linux + Chromium images and a screen that moves by a pixel must not hide in the
 * functional report.
 */
const visual = process.env.VISUAL === '1';
const VISUAL_SPEC = /visual(Components)?\.mock\.spec\.ts$/;
const TEMPORARY = /\.tmp\./;

export default defineConfig({
  testDir: './e2e-mock',
  // No platform suffix in the file names: the baselines are the ones of Linux + Chromium (the runner of CI).
  snapshotPathTemplate: '{testDir}/__screenshots__/{arg}{ext}',
  // The tolerance of every screenshot: up to 100 different pixels, each pixel compared with a colour distance of 0.1
  // (YIQ, 0 to 1). It absorbs the anti-aliasing of text between two Chromium builds on Linux; a colour, size or layout
  // change moves thousands of pixels. A shot that needs another value says so in its own call.
  expect: { toHaveScreenshot: { maxDiffPixels: 100, threshold: 0.1, animations: 'disabled', caret: 'hide' } },
  fullyParallel: true,
  // A visual test that passes only at the second try is a flake: do not retry it.
  retries: process.env.CI && !visual ? 1 : 0,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: visual ? 'playwright-report/visual' : 'playwright-report' }],
    ['junit', { outputFile: process.env.PLAYWRIGHT_JUNIT_OUTPUT_FILE ?? 'test-results/e2e.xml' }],
  ],
  use: {
    baseURL: 'http://localhost:5173',
    // The report keeps the evidence of a failure, not of every step.
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      // `*.tmp.*` are a person's scratch files (evidence screenshots, probes): never part of a run or of CI.
      ...(visual ? { testMatch: VISUAL_SPEC, testIgnore: TEMPORARY } : { testIgnore: [VISUAL_SPEC, TEMPORARY] }),
    },
  ],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
  },
});
