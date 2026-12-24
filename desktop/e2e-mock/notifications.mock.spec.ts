import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DONOR_MESSAGES, NOTIFICATIONS_NOW } from '@yawar/shared/testing/notifications';
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { mockBackend } from '../../web/e2e-mock/mockBackend';
import { notificationsBackend } from '../../web/e2e-mock/notificationsBackend';

// The messages (ms-notifications) in the Electron window, against the simulated service written from the contract. The
// same flows run in the browser (web/e2e-mock/notifications.mock.spec.ts) and in the phone profile (mobile/e2e-mock).
const APP = 'http://localhost:5180';

let userData: string;
let app: ElectronApplication;
let page: Page;

test.beforeEach(async () => {
  userData = await mkdtemp(path.join(tmpdir(), 'yawar-e2e-mock-'));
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

/** The services are routed once the window exists, so the first load is repeated with them in place. */
async function open(to: string, roles: string[]) {
  await page.clock.setFixedTime(NOTIFICATIONS_NOW);
  await mockBackend(app.context(), roles, APP);
  const api = await notificationsBackend(app.context(), { origin: APP });
  await page.goto(`${APP}${to}`);
  return api;
}

const bell = () => page.getByRole('banner').getByRole('link', { name: /^Notificaciones/ });

test('a donor reads the messages in the window', async () => {
  const api = await open('/donor', ['donor']);
  await expect(bell()).toHaveText('3');
  // In real time, through the policy of the build: the WebSocket goes to the host of the API.
  await expect.poll(() => api.connected()).toBe(1);
  await bell().click();
  await page.getByRole('button', { name: `Marcar como leído: ${DONOR_MESSAGES[0].title}` }).click();

  await expect(bell()).toHaveText('2');
});

test('a donor sees the QR of Telegram in the window', async () => {
  await open('/donor/notifications/settings', ['donor']);
  await page.getByRole('button', { name: 'Vincular Telegram' }).click();

  await expect(page.getByRole('img', { name: 'Código QR para abrir Telegram en tu celular' })).toBeVisible();
});

test('the staff opens its inbox in the window', async () => {
  await open('/staff', ['logistics']);
  await bell().click();

  await expect(page.getByRole('list', { name: 'Mensajes' }).getByRole('listitem')).toHaveCount(2);
});
