import { DONOR_MESSAGES, NOTIFICATIONS_NOW } from '@yawar/shared/testing/notifications';
import { CHAIN_DELIVERED } from '@yawar/shared/testing/traceability';
import { expect, type Page } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';
import { inventoryBackend } from '../../web/e2e-mock/inventoryBackend';
import { mockBackend } from '../../web/e2e-mock/mockBackend';
import { notificationsBackend } from '../../web/e2e-mock/notificationsBackend';
import { traceabilityBackend } from '../../web/e2e-mock/traceabilityBackend';

// The messages (ms-notifications) in the phone profile of the Android bundle, against the simulated service written from the
// contract. The same flows run in the browser (web/e2e-mock) and in the desktop window (desktop/e2e-mock).
const ORIGIN = 'http://localhost:4174';

/** Signs in (this build has no silent check) with the roles and lands on the page. */
async function signIn(page: Page, to: string, roles: string[], others: () => Promise<void> = async () => {}) {
  await page.clock.setFixedTime(NOTIFICATIONS_NOW);
  await mockBackend(page, roles, ORIGIN);
  const api = await notificationsBackend(page, { origin: ORIGIN });
  await others();
  await page.goto(to);
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).tap();
  return api;
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const bell = (page: Page) => page.getByRole('banner').getByRole('link', { name: /^Notificaciones/ });

test('a donor reads the messages on the phone', async ({ page }) => {
  const api = await signIn(page, '/donor', ['donor']);
  await expect(bell(page)).toHaveText('3');
  // In real time, through the policy of the build: the WebSocket goes to the host of the API.
  await expect.poll(() => api.connected()).toBe(1);
  await bell(page).tap();
  await page.getByRole('button', { name: `Marcar como leído: ${DONOR_MESSAGES[0].title}` }).tap();

  await expect(bell(page)).toHaveText('2');
  expect(await fits(page)).toBe(true);
});

test('a donor connects Telegram from the link on the phone, without a QR', async ({ page }) => {
  await signIn(page, '/donor/notifications/settings', ['donor']);
  // The QR and its encoder are a chunk of their own: a phone never downloads it. Its image alone would arrive after the check.
  const chunks: string[] = [];
  page.on('request', (request) => void (/\/Qr-[^/]*\.js$/.test(request.url()) && chunks.push(request.url())));
  await page.getByRole('button', { name: 'Vincular Telegram' }).tap();

  await expect(page.getByRole('link', { name: 'Abrir Telegram' })).toBeVisible();
  await page.waitForTimeout(500);
  expect(chunks).toEqual([]);
  await expect(page.getByRole('img', { name: /^Código QR/ })).toHaveCount(0);
  expect(await fits(page)).toBe(true);
});

test('the administrator asks a donor to call from the phone', async ({ page }) => {
  await signIn(page, `/staff/traceability/units/${CHAIN_DELIVERED.unitId}`, ['administrator'], async () => {
    await inventoryBackend(page, { origin: ORIGIN });
    await traceabilityBackend(page, { origin: ORIGIN });
  });
  await page.getByRole('button', { name: 'Pedir al donante que nos contacte' }).tap();
  await page.getByRole('dialog').getByRole('button', { name: 'Enviar mensaje' }).tap();

  await expect(page.getByRole('list', { name: 'Mensajes enviados al donante' }).getByText('Entregado')).toBeVisible();
  expect(await fits(page)).toBe(true);
});

test('a hospital opens its inbox on the phone', async ({ page }) => {
  await signIn(page, '/staff', ['hospital']);
  await bell(page).tap();

  await expect(page.getByRole('list', { name: 'Mensajes' }).getByRole('listitem')).toHaveCount(2);
  expect(await fits(page)).toBe(true);
});
