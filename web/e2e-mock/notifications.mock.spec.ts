import { DONOR_MESSAGES, HOSPITAL_MESSAGES, NOTIFICATIONS_NOW, TELEGRAM_LINK } from '@yawar/shared/testing/notifications';
import type { NotificationData } from '@yawar/shared/testing/notificationsBackend';
import { CHAIN_DELIVERED, DONOR_ID } from '@yawar/shared/testing/traceability';
import { expect, type Page } from '@playwright/test';
import { expectNoSeriousA11yViolations } from './a11y';
import { test } from './fixtures';
import { inventoryBackend } from './inventoryBackend';
import { mockBackend } from './mockBackend';
import { notificationsBackend } from './notificationsBackend';
import { traceabilityBackend } from './traceabilityBackend';

// The messages (ms-notifications): the bell of the header and the inbox of every role. The simulated service
// (notificationsBackend.ts) follows contracts/ms-notifications.openapi.yaml and every body it serves is checked against it
// (fixtures.ts).

async function setup(page: Page, roles: string[], data?: NotificationData) {
  await page.clock.setFixedTime(NOTIFICATIONS_NOW);
  await mockBackend(page, roles);
  return notificationsBackend(page, data);
}

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const bell = (page: Page) => page.getByRole('banner').getByRole('link', { name: /^Notificaciones/ });
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('donor: sees the count on the bell, reads one message and then every one', async ({ page }) => {
  await setup(page, ['donor']);
  await page.goto('/donor');
  await expect(bell(page)).toHaveAccessibleName('Notificaciones: 3 mensajes sin leer');
  await bell(page).click();

  await expect(h1(page, 'Notificaciones')).toBeFocused();
  await expect(page.getByText('Mostrando 1–4 de 4 mensajes')).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await page.getByRole('button', { name: `Marcar como leído: ${DONOR_MESSAGES[0].title}` }).click();
  await expect(bell(page)).toHaveAccessibleName('Notificaciones: 2 mensajes sin leer');
  await expect(page.getByRole('heading', { name: DONOR_MESSAGES[0].title })).toBeFocused();

  await page.getByRole('button', { name: 'Marcar todos como leídos' }).click();
  await expect(bell(page)).toHaveAccessibleName('Notificaciones: Sin mensajes nuevos');
  await expect(page.getByText('Sin leer', { exact: true })).toHaveCount(0);
});

test('donor: a message leads to the appointments and is read by following it', async ({ page }) => {
  const api = await setup(page, ['donor']);
  await page.goto('/donor/notifications');
  await page.getByRole('link', { name: `Ver mis citas: ${DONOR_MESSAGES[0].title}` }).click();

  await expect(h1(page, 'Mis citas')).toBeVisible();
  await expect(bell(page)).toHaveAccessibleName('Notificaciones: 2 mensajes sin leer');
  expect(api.calls).toContain(`POST /${DONOR_MESSAGES[0].id}/read`);
});

for (const role of ['recruitment', 'logistics', 'hospital', 'administrator', 'auditor']) {
  test(`${role}: the bell leads to the inbox of the staff`, async ({ page }) => {
    await setup(page, ['donor', role]);
    await page.goto('/staff');
    await bell(page).click();

    await expect(page).toHaveURL(/\/staff\/notifications$/);
    await expect(page.getByRole('list', { name: 'Mensajes' }).getByRole('listitem')).toHaveCount(2);
    if (role === 'hospital') await expect(page.getByRole('link', { name: /^Ver la solicitud/ })).toHaveAttribute('href', HOSPITAL_MESSAGES[0].link!);
  });
}

for (const role of ['administrator', 'auditor']) {
  test(`${role}: looks for the deliveries that failed, without an address`, async ({ page }) => {
    await setup(page, [role]);
    await page.goto('/staff');
    await page.getByRole('link', { name: 'Envíos de mensajes' }).click();
    await expect(h1(page, 'Envíos de mensajes')).toBeFocused();
    await expect(page.getByText('Mostrando 1–4 de 4 envíos')).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await page.setViewportSize({ width: 360, height: 800 });
    expect(await noHorizontalScroll(page)).toBe(true);

    await page.getByLabel('Estado').selectOption({ label: 'Fallido' });
    await page.getByRole('button', { name: 'Filtrar' }).click();
    await expect(page.getByText('Mostrando 1–1 de 1 envío')).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText(/@|\d{9}/);
  });
}

test('a hospital cannot open the log of deliveries', async ({ page }) => {
  await setup(page, ['hospital']);
  await page.goto('/staff/notifications/deliveries');
  await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
});

test('the bell and the inbox update by themselves, and the token never travels in an address', async ({ page }) => {
  const said: string[] = [];
  page.on('console', (message) => said.push(message.text()));
  const api = await setup(page, ['donor']);
  await page.goto('/donor/notifications');
  await expect.poll(() => api.connected()).toBe(1);
  const { url, frames } = api.sockets[0];
  expect(url).toBe('ws://localhost:8000/ws');
  const { type, token } = JSON.parse(frames[0]) as { type: string; token: string };
  expect(type).toBe('auth');
  expect(said.join()).not.toContain(token);

  api.push({ ...DONOR_MESSAGES[0], id: 'e1000099-0000-4000-8000-000000000099', title: 'Acaba de llegar' });
  await expect(bell(page)).toHaveAccessibleName('Notificaciones: 4 mensajes sin leer');
  await expect(page.getByRole('heading', { name: 'Acaba de llegar' })).toBeVisible();
});

test('it connects again when the token expires, and closes when the person signs out', async ({ page }) => {
  const api = await setup(page, ['donor']);
  await page.goto('/donor');
  await expect.poll(() => api.connected()).toBe(1);
  await api.disconnect(4401);
  await expect.poll(() => api.connected()).toBe(1);
  expect(api.sockets).toHaveLength(2);

  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(bell(page)).toHaveCount(0);
  await expect.poll(() => api.connected()).toBe(0);
});

test('without the connection the count is read when the page comes back to the front', async ({ page }) => {
  const api = await setup(page, ['donor']);
  await page.goto('/donor');
  await expect.poll(() => api.connected()).toBe(1);
  await api.disconnect(4403);
  api.push({ ...DONOR_MESSAGES[0], id: 'e1000098-0000-4000-8000-000000000098' });
  await page.clock.setFixedTime(Date.parse(NOTIFICATIONS_NOW) + 60_000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));

  await expect(bell(page)).toHaveText('4');
  expect(api.sockets).toHaveLength(1);
});

test('administrator: asks the donor of a unit to contact the blood bank, once, without writing anything', async ({ page }) => {
  const api = await setup(page, ['administrator']);
  await inventoryBackend(page);
  await traceabilityBackend(page);
  await page.goto(`/staff/traceability/units/${CHAIN_DELIVERED.unitId}`);
  const ask = page.getByRole('button', { name: 'Pedir al donante que nos contacte' });
  // On a wide screen the button is as wide as its text.
  expect((await ask.boundingBox())!.width).toBeLessThan(400);
  await ask.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('«Comunícate con el banco de sangre»');
  await expect(dialog.getByRole('textbox')).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);

  await dialog.getByRole('button', { name: 'Enviar mensaje' }).dblclick();
  await expect(page.getByRole('list', { name: 'Mensajes enviados al donante' }).getByText('Entregado')).toBeVisible();
  expect(api.calls.filter((call) => call === 'POST /contact-requests')).toHaveLength(1);
  expect(page.url()).not.toContain(DONOR_ID);
  await expectNoSeriousA11yViolations(page);
});

test('administrator: a donor who deleted the account cannot be contacted any more', async ({ page }) => {
  await setup(page, ['administrator'], { reachability: 'UNREACHABLE' });
  await inventoryBackend(page);
  await traceabilityBackend(page);
  await page.goto(`/staff/traceability/units/${CHAIN_DELIVERED.unitId}`);
  await expect(page.getByText('Ya no es posible contactar a esta persona: eliminó su cuenta.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pedir al donante que nos contacte' })).toHaveCount(0);
});

test('the page works without the bell when the service is down, and the inbox offers to retry', async ({ page }) => {
  const api = await setup(page, ['donor']);
  api.down(true);
  await page.goto('/donor');
  await expect(h1(page, 'Portal del donante')).toBeVisible();
  await expect.poll(() => api.calls.length).toBeGreaterThan(0);
  await expect(page.locator('.header-placeholder')).toHaveCount(0);
  await expect(bell(page)).toHaveCount(0);

  await page.goto('/donor/notifications');
  await expect(page.getByText('No pudimos cargar los mensajes')).toBeVisible();
  api.down(false);
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByText('Mostrando 1–4 de 4 mensajes')).toBeVisible();
});

test('donor: connects Telegram with the QR of the computer, chooses email again and disconnects it', async ({ page }) => {
  const api = await setup(page, ['donor']);
  await page.goto('/donor/notifications');
  await page.getByRole('link', { name: 'Elegir por dónde te escribimos' }).click();
  await expect(h1(page, 'Canal de los avisos')).toBeFocused();
  await expect(page.getByText('Ahora te escribimos por correo electrónico (persona@example.com).')).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await page.getByRole('button', { name: 'Vincular Telegram' }).click();
  await expect(page.getByRole('link', { name: 'Abrir Telegram' })).toHaveAttribute('href', TELEGRAM_LINK.url);
  await expect(page.getByRole('img', { name: 'Código QR para abrir Telegram en tu celular' })).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  // The code of the link stays out of the address and of the storage of the browser.
  expect(await page.evaluate(() => location.href + JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).not.toContain('ONE-TIME-CODE');

  // The donor pressed Start in Telegram and comes back to the page.
  api.linkTelegram();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
  await expect(page.getByText('Ahora te escribimos por Telegram.')).toBeVisible();

  await page.getByLabel('Correo electrónico').check();
  await page.getByRole('button', { name: 'Guardar canal' }).click();
  await expect(page.getByText('Guardado. Ahora te escribimos por correo electrónico (persona@example.com).')).toBeVisible();
  await page.getByRole('button', { name: 'Desvincular Telegram' }).click();
  await expect(page.getByText('Telegram quedó desvinculado.')).toBeVisible();
});

test('donor: a change over older settings reloads them and says so', async ({ page }) => {
  const api = await setup(page, ['donor']);
  await page.goto('/donor/notifications/settings');
  await expect(page.getByRole('group', { name: 'Canal' })).toBeVisible();
  api.touchSettings();
  await page.getByRole('button', { name: 'Guardar canal' }).click();
  await expect(page.getByRole('alert')).toContainText('Tus preferencias cambiaron, se recargaron.');
  await page.getByRole('button', { name: 'Guardar canal' }).click();
  await expect(page.getByText(/^Guardado/)).toBeVisible();
});

test('donor: the channel at 360 px does not scroll sideways, with the QR included', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await setup(page, ['donor']);
  await page.goto('/donor/notifications/settings');
  await page.getByRole('button', { name: 'Vincular Telegram' }).click();
  await expect(page.getByRole('img', { name: /^Código QR/ })).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
});

for (const width of [360, 768]) {
  test(`at ${width} px the header keeps one row and the inbox does not scroll sideways`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await setup(page, ['donor'], { messages: Array.from({ length: 120 }, (_, index) => ({ ...DONOR_MESSAGES[0], id: `e2${String(index).padStart(6, '0')}-0000-4000-8000-000000000000` })) });
    await page.goto('/donor/notifications');
    await expect(bell(page)).toHaveText('99+');
    await expect(page.getByText('Mostrando 1–20 de 120 mensajes')).toBeVisible();

    expect(await noHorizontalScroll(page)).toBe(true);
    // One row: 2.75 rem of controls and the padding of the bar.
    expect((await page.getByRole('banner').boundingBox())!.height).toBeLessThan(80);
    const box = (await bell(page).boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  });
}
