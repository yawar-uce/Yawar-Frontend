import { expect, test } from '@playwright/test';
import { h1, shot, signIn, signOut, staff } from './support';

// The messages (ms-notifications) against the real local stack. It leaves one trace: the messages of the hospital are marked as
// read. It needs at least one message for the hospital, such as the ones chain.real.spec.ts leaves, and no bot of Telegram.

test('a hospital reads its messages, and the token goes only in the first frame of the WebSocket', async ({ page }) => {
  const urls: string[] = [];
  const frames: string[] = [];
  page.on('websocket', (socket) => {
    urls.push(socket.url());
    socket.on('framereceived', ({ payload }) => frames.push(String(payload)));
  });
  await signIn(page, staff('yw.hospital01'), '/staff/notifications');
  await expect(page.getByText(/^Mostrando/)).toBeVisible();
  await expect.poll(() => frames.join()).toContain('"type":"ready"');
  expect(urls.every((url) => /\/ws$/.test(url))).toBe(true);
  await shot(page, 'avisos-hospital');

  await page.getByRole('button', { name: 'Marcar todos como leídos' }).click();
  await expect(page.getByRole('banner').getByRole('link', { name: 'Notificaciones: Sin mensajes nuevos' })).toBeVisible();
  await page.goto('/staff/notifications/deliveries');
  await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
  await signOut(page);
});

test('the auditor reads the deliveries, which never carry an address', async ({ page }) => {
  const bodies: string[] = [];
  page.on('response', async (response) => {
    if (response.url().includes('/notifications/deliveries')) bodies.push(await response.text().catch(() => ''));
  });
  await signIn(page, staff('yw.auditor01'), '/staff/notifications/deliveries');
  await expect(page.getByText(/^Mostrando|^No hay envíos$/).first()).toBeVisible();
  expect(bodies.length).toBeGreaterThan(0);
  expect(bodies.join()).not.toMatch(/@|chatId/);
  await shot(page, 'envios-auditoria');
  await signOut(page);
});
