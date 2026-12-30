import { defineConfig, devices } from '@playwright/test';
import { assertLocalStack } from './e2e-real/localStack';
import { API, KEYCLOAK, MAILPIT, WEB } from './e2e-real/support';

/**
 * The whole chain against the REAL local stack of Yawar-Backend (proxy, Keycloak with the Active Directory, the five services):
 * `npm run e2e:real`. It writes data that stays in the local databases, so it never runs in CI (README.md, "End-to-end tests").
 * The files share no staff account that writes, so they run at the same time; inside a file the scenarios run in order. The one
 * of the errors runs alone, after the others: it uses up the limit of a user, and a busy machine makes Redis answer late.
 */
assertLocalStack(process.env, [WEB, API, KEYCLOAK, MAILPIT]);

const output = process.env.E2E_REAL_OUTPUT ?? 'test-results/real';
/** From the stock alert to the donation, from the data to the forecast alert, and both with something broken (E2E_REAL_STORIES=1). */
const STORIES = ['shortageToDonation', 'forecastToAlert', 'brokenCampaigns', 'campaignPrivacy'];

export default defineConfig({
  testDir: './e2e-real',
  testMatch: '**/*.real.spec.ts',
  outputDir: output,
  workers: 4,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: WEB,
    locale: 'es-EC',
    timezoneId: 'America/Guayaquil',
    viewport: { width: 1280, height: 800 },
    video: { mode: 'retain-on-failure', size: { width: 1280, height: 800 } },
    // A trace holds what was typed and the tokens: it is kept only for the recorded chain (E2E_REAL_RECORD), to be redacted.
    trace: 'off',
    screenshot: 'only-on-failure',
    launchOptions: { slowMo: Number(process.env.E2E_REAL_SLOWMO ?? 0) },
  },
  projects: [
    { name: 'flows', testIgnore: ['**/errors.real.spec.ts', '**/veinToVein.real.spec.ts', ...STORIES.map((story) => `**/${story}.real.spec.ts`)] },
    { name: 'errors', testMatch: '**/errors.real.spec.ts', dependencies: ['flows'] },
    // It stops services and alters a row of the ledger of the test database: alone, and only when it is asked for.
    ...(process.env.E2E_REAL_VEIN_TO_VEIN === '1' ? [{ name: 'veinToVein', testMatch: '**/veinToVein.real.spec.ts' }] : []),
    // The stories of the campaigns and the forecast change thresholds, launch campaigns and stop services: each one alone, when asked for.
    ...(process.env.E2E_REAL_STORIES === '1' ? STORIES.map((story) => ({ name: story, testMatch: `**/${story}.real.spec.ts` })) : []),
  ],
  webServer: { command: 'npm run dev', url: WEB, reuseExistingServer: true },
});
