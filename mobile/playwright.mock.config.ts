import { defineConfig, devices } from '@playwright/test';

/**
 * The web bundle of the Android app (mobile/dist/web, the one Capacitor copies into the APK) served on a port and opened in
 * Chromium with the profile of a phone, with Keycloak and the API simulated by routes (YAW-223). No emulator and no backend,
 * so it runs in every pull request that brings mobile. Build first: `npm run build`.
 */
export default defineConfig({
  testDir: './e2e-mock',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    ['junit', { outputFile: process.env.PLAYWRIGHT_JUNIT_OUTPUT_FILE ?? 'test-results/e2e-mobile.xml' }],
  ],
  use: { baseURL: 'http://localhost:4174', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: [{ name: 'android-chromium', use: { ...devices['Pixel 7'] } }],
  webServer: { command: 'node e2e-mock/serve.mjs', url: 'http://localhost:4174', reuseExistingServer: !process.env.CI },
});
