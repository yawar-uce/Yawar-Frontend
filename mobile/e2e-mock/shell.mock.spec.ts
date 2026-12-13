import { expect, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// The shell of the Android app (mobile/shell) in the phone profile. Inside the app Capacitor injects `window.Capacitor` before
// the page scripts run; here a stand-in with the same two members the shell uses records what the shell asks of the native
// plugins, so what is checked is the web side: what it asks, and when. The native side runs only on a device.
const ORIGIN = 'http://localhost:4174';

type Call = [plugin: string, method: string, argument: unknown];
declare global {
  interface Window {
    nativeCalls: Call[];
  }
}

/**
 * Makes the page believe it runs inside the app: `Capacitor.Plugins.<name>` answers every method by recording it. Like the
 * bridge Capacitor injects on a device, it has NO `registerPlugin` (a shell that called it passed here and crashed there).
 */
async function insideTheApp(page: Page) {
  await page.addInitScript(() => {
    window.nativeCalls = [];
    (window as unknown as { Capacitor: unknown }).Capacitor = {
      isNativePlatform: () => true,
      Plugins: new Proxy({}, {
        get: (_target, plugin: string) =>
          new Proxy({}, {
            get: (_t, method: string) => (argument: unknown) => {
              window.nativeCalls.push([plugin, method, argument]);
              return Promise.resolve();
            },
          }),
      }),
    };
  });
  await mockBackend(page, ['donor'], ORIGIN);
}

/** The theme button of the web header: a toggle named "Tema oscuro". */
const themeToggle = (page: Page) => page.getByRole('button', { name: 'Tema oscuro' });

const themeCalls = (page: Page) => page.evaluate(() => window.nativeCalls.filter(([plugin]) => plugin === 'AppTheme').map(([, , argument]) => argument));

test('the bundle starts the shell: its script is in the page and the server has it', async ({ page, request }) => {
  await page.goto('/');

  await expect(page.locator('script[type="module"][src="/_shell/shell.js"]')).toHaveCount(1);
  expect((await request.get('/_shell/shell.js')).ok()).toBe(true);
  expect((await request.get('/_shell/appTheme.js')).ok()).toBe(true);
});

test('the app tells the native side the theme the donor chose, which can differ from the phone theme', async ({ page }) => {
  await insideTheApp(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(themeToggle(page)).toBeVisible();

  await themeToggle(page).click();
  await themeToggle(page).click();

  await expect.poll(() => themeCalls(page)).toEqual([{ preference: 'system' }, { preference: 'dark' }, { preference: 'light' }]);
});

test('the choice kept from the last visit is told first, before anything is changed', async ({ page }) => {
  await insideTheApp(page);
  await page.addInitScript(() => window.localStorage.setItem('yawar.theme', 'dark'));
  await page.goto('/');

  await expect.poll(() => themeCalls(page)).toEqual([{ preference: 'dark' }]);
});

test('outside the app (no native bridge) the shell does nothing and breaks nothing', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(themeToggle(page)).toBeVisible();
  await themeToggle(page).click();

  expect(errors).toEqual([]);
});

test('the page keeps inside the system bars: the viewport does not ask to be drawn under them', async ({ page }) => {
  // Capacitor pads the window by the size of the bars unless the viewport says viewport-fit=cover. The web app has no CSS for
  // env(safe-area-inset-*), so asking for cover would put its header under the status bar.
  await page.goto('/');

  const viewport = await page.locator('meta[name="viewport"]').getAttribute('content');

  expect(viewport).not.toContain('viewport-fit');
});
