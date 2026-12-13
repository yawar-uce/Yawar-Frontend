import { POINT_FIXED } from '@yawar/shared/testing';
import { expect, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { APPOINTMENTS_NOW, appointmentsBackend } from '../../web/e2e-mock/appointmentsBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// The offline screen of the Android app in the phone profile (mobile/shell/offlineOverlay.js, static/error.html). Chromium's
// offline mode fires the same `offline` and `online` events as the Android WebView does when the phone loses and finds a
// network, so the screen and its recovery are the real ones; only the native bridge is a stand-in.
const ORIGIN = 'http://localhost:4174';
const MON_0800 = POINT_FIXED.freeSlots[0];

declare global {
  interface Window {
    nativeCalls: string[];
    pressBack: (state: { canGoBack: boolean }) => void;
  }
}

async function insideTheApp(page: Page) {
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
}

async function signIn(page: Page) {
  await insideTheApp(page);
  await page.clock.setFixedTime(APPOINTMENTS_NOW);
  await mockBackend(page, ['donor'], ORIGIN);
  const api = await appointmentsBackend(page, { origin: ORIGIN });
  await page.goto('/donor');
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
  return api;
}

const screen = (page: Page) => page.getByRole('dialog', { name: 'No hay conexión' });

test('the phone loses the network: «No hay conexión» covers the app, and it goes away by itself when the network returns', async ({ page, context }) => {
  await signIn(page);

  await context.setOffline(true);

  await expect(screen(page)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'No hay conexión' })).toBeFocused();
  await expect(screen(page)).toContainText('Revisa tu conexión a internet. Yawar lo intentará de nuevo cuando vuelva la conexión, o pulsa «Reintentar».');
  await expect(page.locator('#root')).toHaveAttribute('inert', '');

  await context.setOffline(false);

  await expect(screen(page)).toHaveCount(0);
  await expect(page.locator('#root')).not.toHaveAttribute('inert', '');
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Se recuperó la conexión.' })).toHaveCount(1);
});

test('«Reintentar» with no network says it is still offline and keeps the screen; it is a 44 px target with a visible focus ring', async ({ page, context }) => {
  await signIn(page);
  await context.setOffline(true);
  const retry = screen(page).getByRole('button', { name: 'Reintentar' });

  const box = await retry.boundingBox();
  // The title has the focus on arrival, and the button is the next stop of Tab, with its ring.
  await page.keyboard.press('Tab');
  await expect(retry).toBeFocused();
  const outline = await retry.evaluate((element) => getComputedStyle(element).outlineStyle);
  await retry.tap();

  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(outline).toBe('solid');
  await expect(screen(page)).toContainText('Sigue sin conexión');
});

test('the screen is drawn above an open dialog, and nothing under it can be reached', async ({ page, context }) => {
  const api = await signIn(page);
  api.seed(MON_0800.id);
  await page.getByRole('link', { name: /^Mis citas/ }).click();
  await page.getByRole('button', { name: 'Cancelar cita el lunes 14 de diciembre a las 08:00' }).tap();
  await expect(page.getByRole('dialog', { name: '¿Cancelar tu cita?' })).toBeVisible();

  await context.setOffline(true);

  await expect(screen(page)).toBeVisible();
  const onTop = await page.evaluate(() => document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)?.closest('#yawar-offline') !== null);
  expect(onTop).toBe(true);
  await context.setOffline(false);
  await expect(screen(page)).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: '¿Cancelar tu cita?' })).toBeVisible();
});

test('back while the offline screen shows sends the app to the background and does not move the page', async ({ page, context }) => {
  await signIn(page);
  await page.getByRole('link', { name: /^Mis citas/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mis citas' })).toBeVisible();
  await context.setOffline(true);
  await expect(screen(page)).toBeVisible();

  await page.evaluate(() => window.pressBack({ canGoBack: true }));

  expect(await page.evaluate(() => window.nativeCalls.filter((call) => call === 'App.minimizeApp').length)).toBe(1);
  await expect(page).toHaveURL(`${ORIGIN}/donor/appointments`);
});

test('it asks for nothing and polls nothing while the phone is offline', async ({ page, context }) => {
  await signIn(page);
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));

  await context.setOffline(true);
  await expect(screen(page)).toBeVisible();
  await page.waitForTimeout(1500);

  expect(requests.filter((url) => !url.startsWith('data:'))).toEqual([]);
});

test('error.html with the phone online says the service does not answer, and «Reintentar» starts the app again', async ({ page }) => {
  await mockBackend(page, [], ORIGIN);
  await page.goto('/error.html');

  await expect(page.getByRole('heading', { level: 1, name: 'El servicio no responde' })).toBeFocused();
  await page.getByRole('link', { name: 'Reintentar' }).tap();

  await expect(page).toHaveURL(`${ORIGIN}/`);
});

test('error.html with no network says so, keeps the screen on «Reintentar», and starts the app by itself when the network returns', async ({ page, context }) => {
  await mockBackend(page, [], ORIGIN);
  await page.goto('/error.html');
  await context.setOffline(true);

  await expect(page.getByRole('heading', { level: 1, name: 'No hay conexión' })).toBeVisible();
  await page.getByRole('link', { name: 'Reintentar' }).tap();
  await expect(page.getByText('Sigue sin conexión')).toBeVisible();
  await expect(page).toHaveURL(`${ORIGIN}/error.html`);
  await context.setOffline(false);

  await expect(page).toHaveURL(`${ORIGIN}/`);
});

test('back on error.html sends the app to the background instead of looping on the address that failed', async ({ page }) => {
  await insideTheApp(page);
  await mockBackend(page, [], ORIGIN);
  await page.goto('/error.html');
  await expect(page.getByRole('heading', { level: 1, name: 'El servicio no responde' })).toBeFocused();
  // The shell has registered its listener for the back button once the plugin has been asked for it.
  await expect.poll(() => page.evaluate(() => window.nativeCalls.includes('App.addListener'))).toBe(true);

  // The WebView does have a history here (the failed address), as it does after a real failed load.
  await page.evaluate(() => window.pressBack({ canGoBack: true }));

  expect(await page.evaluate(() => window.nativeCalls.filter((call) => call === 'App.minimizeApp').length)).toBe(1);
  await expect(page).toHaveURL(`${ORIGIN}/error.html`);
});

test('error.html follows the theme the donor chose, not the one of the phone', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => window.localStorage.setItem('yawar.theme', 'dark'));
  await page.goto('/error.html');

  const background = await page.locator('.offline').evaluate((element) => getComputedStyle(element).backgroundColor);

  expect(background).toBe('rgb(20, 16, 28)');
});
