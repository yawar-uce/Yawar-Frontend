import { POINT_FIXED } from '@yawar/shared/testing';
import { expect, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { APPOINTMENTS_NOW, appointmentsBackend } from '../../web/e2e-mock/appointmentsBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// The back button of Android (button and gesture) as far as the web layer shows it: the shell listens for the `backButton`
// event of @capacitor/app and decides in the page (mobile/shell/backButton.js). Here a stand-in for the Capacitor bridge
// keeps the listener and `pressBack` fires it as the native side would, with `canGoBack` as the WebView reports it. What the
// native side does with the press (the App plugin, MainActivity) is not checked here: it needs a device.
const ORIGIN = 'http://localhost:4174';
const MON_0800 = POINT_FIXED.freeSlots[0];

declare global {
  interface Window {
    nativeCalls: string[];
    pressBack: (state: { canGoBack: boolean }) => void;
  }
}

async function signIn(page: Page) {
  await page.addInitScript(() => {
    window.nativeCalls = [];
    let listener: (state: { canGoBack: boolean }) => void = () => {};
    window.pressBack = (state) => listener(state);
    (window as unknown as { Capacitor: unknown }).Capacitor = {
      isNativePlatform: () => true,
      // As the bridge injected on a device: plugins by name in `Plugins`, and no `registerPlugin`.
      Plugins: new Proxy({}, {
        get: (_target, plugin: string) =>
          new Proxy({}, {
            get: (_t, method: string) => (...args: unknown[]) => {
              if (plugin === 'App' && method === 'addListener' && args[0] === 'backButton') listener = args[1] as typeof listener;
              window.nativeCalls.push(`${plugin}.${method}`);
              return Promise.resolve();
            },
          }),
      }),
    };
  });
  await page.clock.setFixedTime(APPOINTMENTS_NOW);
  await mockBackend(page, ['donor'], ORIGIN);
  const api = await appointmentsBackend(page, { origin: ORIGIN });
  await page.goto('/donor');
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
  return api;
}

const minimized = (page: Page) => page.evaluate(() => window.nativeCalls.filter((call) => call === 'App.minimizeApp').length);

test('back inside the app goes to the previous page, and on the portal it sends the app to the background', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: /^Mis citas/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mis citas' })).toBeVisible();

  await page.evaluate(() => window.pressBack({ canGoBack: true }));
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
  expect(await minimized(page)).toBe(0);

  await page.evaluate(() => window.pressBack({ canGoBack: true }));
  await expect(page).toHaveURL(`${ORIGIN}/donor`);
  expect(await minimized(page)).toBe(1);
});

test('back on a page with no history does not leave it: the app goes to the background', async ({ page }) => {
  await signIn(page);
  await page.goto('/donor/appointments');
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mis citas' })).toBeVisible();

  await page.evaluate(() => window.pressBack({ canGoBack: false }));

  await expect(page).toHaveURL(`${ORIGIN}/donor/appointments`);
  expect(await minimized(page)).toBe(1);
});

test('back closes the open dialog first and keeps the page and the appointment', async ({ page }) => {
  const api = await signIn(page);
  api.seed(MON_0800.id);
  await page.getByRole('link', { name: /^Mis citas/ }).click();
  await page.getByRole('button', { name: 'Cancelar cita el lunes 14 de diciembre a las 08:00' }).tap();
  await expect(page.getByRole('dialog', { name: '¿Cancelar tu cita?' })).toBeVisible();

  await page.evaluate(() => window.pressBack({ canGoBack: true }));

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Mis citas' })).toBeVisible();
  expect(api.active()).toHaveLength(1);
  expect(await minimized(page)).toBe(0);

  // The dialog is gone, so the next press is an ordinary one: back to the portal.
  await page.evaluate(() => window.pressBack({ canGoBack: true }));
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
});
