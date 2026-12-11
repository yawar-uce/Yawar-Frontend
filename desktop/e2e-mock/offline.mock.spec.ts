import { createServer, type Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { test } from '../../web/e2e-mock/fixtures';

// The offline screen of the desktop app (YAW-250): when the sign-in page cannot be reached the window shows a screen of the
// shell instead of an error. Keycloak is NOT simulated here: nothing listens on its port until a scenario starts a stub that
// answers with a page, so "the service does not answer" is the real thing (a refused connection).
const APP = 'http://localhost:5180';
const KEYCLOAK_PORT = 8080;

let userData: string;
let app: ElectronApplication;
let page: Page;
let stub: Server | undefined;
let stubRequests = 0;

test.beforeEach(async () => {
  stubRequests = 0;
  userData = await mkdtemp(path.join(tmpdir(), 'yawar-e2e-offline-'));
  const args = [`--user-data-dir=${userData}`];
  // The sandbox helper of the npm download is not set up on Linux runners.
  if (process.platform === 'linux') args.push('--no-sandbox');
  app = await _electron.launch({ args: [...args, '.'] });
  page = await app.firstWindow();
});

test.afterEach(async () => {
  await new Promise((resolve) => (stub ? stub.close(resolve) : resolve(undefined)));
  stub = undefined;
  await app.close();
  await rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

/** A Keycloak that answers every request with a small page. */
async function startKeycloak() {
  stub = createServer((_request, response) => {
    stubRequests += 1;
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end('<title>Keycloak</title><h1>Keycloak de prueba</h1>');
  });
  await new Promise<void>((resolve) => stub!.listen(KEYCLOAK_PORT, resolve));
}

/** The visitor presses «Iniciar sesión» with Keycloak down: the window ends on the offline screen. */
async function reachOfflineScreen() {
  await page.goto(`${APP}/`);
  await page.getByRole('banner').getByRole('button', { name: 'Iniciar sesión' }).click();
  await expect(page).toHaveURL(`${APP}/_shell/offline.html?kind=service`);
  await expect(page.getByRole('heading', { level: 1, name: 'El servicio no responde' })).toBeVisible();
}

const retryButton = () => page.getByRole('button', { name: 'Reintentar' });

/** The sign-in page is not replayed by «Reintentar» (it may carry a one-time code): the window restarts at the home page. */
async function expectRestartedAtHome() {
  await expect(page).toHaveURL(`${APP}/`);
  await expect(page.getByRole('banner').getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
}

const signIn = () => page.getByRole('banner').getByRole('button', { name: 'Iniciar sesión' }).click();

/**
 * axe with the WCAG 2.0 to 2.2 A and AA rules, on the screen as it is. Legacy mode: the usual mode opens a blank browser tab
 * (`context.newPage()`) to merge the results of the frames, which an Electron window cannot do; this page has no frames.
 */
async function expectNoSeriousViolations() {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .setLegacyMode(true)
    .analyze();
  const serious = violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical');
  expect(serious.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`)).toEqual([]);
}

test('with the sign-in server down the window shows «El servicio no responde», and «Reintentar» restarts the sign-in when it is up', async () => {
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  await reachOfflineScreen();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(page.getByText('Tu equipo parece tener conexión')).toBeVisible();

  await startKeycloak();
  await retryButton().click();

  await expectRestartedAtHome();
  await signIn();
  await expect(page.getByRole('heading', { level: 1, name: 'Keycloak de prueba' })).toBeVisible();
  expect(page.url()).toMatch(/^http:\/\/localhost:8080\/realms\/.+\/protocol\/openid-connect\/auth\?/);
  // The screen runs under its Content-Security-Policy without a single violation.
  expect(problems.filter((text) => /Content Security Policy|Refused to/.test(text))).toEqual([]);
});

test('the screen is reachable by keyboard alone: Tab reaches «Reintentar» and Enter tries again', async () => {
  await reachOfflineScreen();

  await page.keyboard.press('Tab');
  await expect(retryButton()).toBeFocused();
  await startKeycloak();
  await page.keyboard.press('Enter');

  await expectRestartedAtHome();
  await signIn();
  await expect(page.getByRole('heading', { level: 1, name: 'Keycloak de prueba' })).toBeVisible();
});

test('a retry restarts at the home page, so signing in again with the server still down shows the screen again', async () => {
  await reachOfflineScreen();

  await retryButton().click();

  await expectRestartedAtHome();
  await signIn();
  await expect(page).toHaveURL(`${APP}/_shell/offline.html?kind=service`);
  await expect(page.getByRole('heading', { level: 1, name: 'El servicio no responde' })).toBeFocused();
  await startKeycloak();
  await retryButton().click();
  await expectRestartedAtHome();
  await signIn();
  await expect(page.getByRole('heading', { level: 1, name: 'Keycloak de prueba' })).toBeVisible();
});

test('it tells a missing network from a service that does not answer, and restarts by itself, once, when the network returns', async () => {
  // The system's "online"/"offline" events are simulated: the page reads navigator.onLine and listens for them.
  await app.context().addInitScript(() => {
    const real = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')!.get!;
    let forced: boolean | undefined;
    Object.defineProperty(Navigator.prototype, 'onLine', {
      configurable: true,
      get() {
        return forced ?? real.call(this);
      },
    });
    (window as unknown as { __setOnline: (value: boolean) => void }).__setOnline = (value) => {
      forced = value;
      window.dispatchEvent(new Event(value ? 'online' : 'offline'));
    };
  });
  await reachOfflineScreen();
  await startKeycloak();
  const setOnline = (value: boolean) => page.evaluate((v) => (window as unknown as { __setOnline: (x: boolean) => void }).__setOnline(v), value);

  await setOnline(false);

  await expect(page.getByRole('heading', { level: 1, name: 'No hay conexión' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Sin conexión. Esperando a que vuelva la red…');
  // Waiting is not polling: the server is up, and nothing asks it while the network is down.
  await page.waitForTimeout(1500);
  expect(stubRequests).toBe(0);
  await expect(page).toHaveURL(`${APP}/_shell/offline.html?kind=service`);

  // «Reintentar» while still offline does not navigate: it says so.
  await retryButton().click();
  await expect(page.getByRole('status')).toHaveText('Sigue sin conexión. Yawar lo intentará cuando vuelva la red.');
  await expect(page).toHaveURL(`${APP}/_shell/offline.html?kind=service`);
  expect(stubRequests).toBe(0);

  await setOnline(true);

  // The network is back: the window restarts at the home page by itself (the sign-in page is not replayed). The home page may
  // talk to the server (the web app checks the session), so the count is taken there; signing in then reaches it for real.
  await expectRestartedAtHome();
  const atHome = stubRequests;
  await signIn();
  await expect(page.getByRole('heading', { level: 1, name: 'Keycloak de prueba' })).toBeVisible();
  expect(stubRequests).toBeGreaterThan(atHome);
});

test('the screen has no serious accessibility violation in the light and the dark theme', async () => {
  await reachOfflineScreen();

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expectNoSeriousViolations();
    const { background, text } = await page.evaluate(() => ({
      background: getComputedStyle(document.body).backgroundColor,
      text: getComputedStyle(document.querySelector('h1')!).color,
    }));
    expect(background).toBe(colorScheme === 'dark' ? 'rgb(20, 16, 28)' : 'rgb(241, 242, 238)');
    expect(text).toBe(colorScheme === 'dark' ? 'rgb(243, 239, 248)' : 'rgb(34, 27, 51)');
  }
});

test('the screen of the shell is served with a strict Content-Security-Policy, and no page of the web app is under /_shell/', async () => {
  const response = await page.goto(`${APP}/_shell/offline.html`);

  expect(response?.headers()['content-security-policy']).toBe(
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  );
  expect((await page.goto(`${APP}/_shell/nothing`))?.status()).toBe(404);
  expect((await page.goto(`${APP}/_shell/..%2fconfig.json`))?.status()).toBe(404);
});

test('the shell exposes nothing to the pages: no preload, no bridge, no node', async () => {
  await page.goto(`${APP}/_shell/offline.html`);

  const exposed = await page.evaluate(() => ({
    require: typeof (window as unknown as { require?: unknown }).require,
    process: typeof (window as unknown as { process?: unknown }).process,
    keys: Object.keys(window).filter((key) => /yawar|electron|bridge|ipc/i.test(key)),
  }));
  expect(exposed).toEqual({ require: 'undefined', process: 'undefined', keys: [] });
});
