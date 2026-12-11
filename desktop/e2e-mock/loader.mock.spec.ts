import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { mockBackend } from '../../web/e2e-mock/mockBackend';

// The loading screen of the desktop app (YAW-250): the isotype and «Cargando…», drawn by the page itself until the app
// renders. The web build is held back here to see it; Keycloak and the API are simulated.
const APP = 'http://localhost:5180';

let userData: string;
let app: ElectronApplication;
let page: Page;

test.beforeEach(async () => {
  userData = await mkdtemp(path.join(tmpdir(), 'yawar-e2e-loader-'));
  const args = [`--user-data-dir=${userData}`];
  // The sandbox helper of the npm download is not set up on Linux runners.
  if (process.platform === 'linux') args.push('--no-sandbox');
  app = await _electron.launch({ args: [...args, '.'] });
  page = await app.firstWindow();
});

test.afterEach(async () => {
  await app.close();
  await rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('the loading screen shows the isotype and «Cargando…» while the app starts, then the app takes its place', async () => {
  await mockBackend(app.context(), ['donor'], APP);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  // The main script of the app is the last thing the page waits for: without it nothing renders.
  await app.context().route(/\/assets\/index-[^/]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });

  const loading = page.goto(`${APP}/donor`).catch(() => undefined);

  const loader = page.getByRole('status');
  await expect(loader).toBeVisible();
  await expect(loader).toHaveText('Cargando…');
  await expect(loader.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(0);
  // The loader fills the window with the colour of the app (light or dark, as the system), not white.
  const { colour, dark } = await loader.evaluate((element) => ({
    colour: getComputedStyle(element).backgroundColor,
    dark: matchMedia('(prefers-color-scheme: dark)').matches,
  }));
  expect(colour).toBe(dark ? 'rgb(20, 16, 28)' : 'rgb(241, 242, 238)');
  const box = await loader.boundingBox();
  expect(box?.width).toBeGreaterThan(300);

  release();
  await loading;

  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
  await expect(page.locator('.yawar-splash')).toHaveCount(0);
});

test('the loading screen is in the page that is served, before any script: it makes no request of its own', async () => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await mockBackend(app.context(), ['donor'], APP);
  await app.context().route(/\/assets\/index-[^/]+\.js$/, (route) => route.abort());

  await page.goto(`${APP}/donor`, { waitUntil: 'domcontentloaded' });

  await expect(page.getByRole('status')).toHaveText('Cargando…');
  // Only the app's own files were asked for: nothing leaves the computer for the loader.
  const outside = requests.filter((url) => !url.startsWith(APP) && !url.startsWith('http://localhost:8080') && !url.startsWith('data:') && !url.startsWith('devtools:'));
  expect(outside).toEqual([]);
});
