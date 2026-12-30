import { CAMPAIGNS_NOW, TEMPLATES } from '@yawar/shared/testing/campaigns';
import { expect, type Page } from '@playwright/test';
import { campaignsBackend } from '../../web/e2e-mock/campaignsBackend';
import { test } from '../../web/e2e-mock/fixtures';
import { mockBackend } from '../../web/e2e-mock/mockBackend';
import { notificationsBackend } from '../../web/e2e-mock/notificationsBackend';

// The campaigns (ms-campaigns, HU-23) in the phone profile of the Android bundle, against the simulated service written from the
// contract. The same flows run in the browser (web/e2e-mock) and in the desktop window (desktop/e2e-mock).
const ORIGIN = 'http://localhost:4174';

/** Signs in (this build has no silent check) with the roles and lands on the panel. */
async function signIn(page: Page, roles: string[]) {
  await page.clock.setFixedTime(CAMPAIGNS_NOW);
  await mockBackend(page, roles, ORIGIN);
  const api = await campaignsBackend(page, { origin: ORIGIN });
  await page.goto('/staff');
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).tap();
  return api;
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('recruitment creates a campaign on the phone and sees that its donors are being counted', async ({ page }) => {
  const api = await signIn(page, ['recruitment']);
  await page.getByRole('link', { name: 'Campañas' }).tap();
  await expect(page.getByRole('list', { name: 'Campañas de donación' }).getByRole('article')).toHaveCount(9);
  await expect(page.getByRole('table')).toHaveCount(0);
  expect(await fits(page)).toBe(true);

  await page.getByRole('link', { name: 'Nueva campaña' }).tap();
  // The list has a «Tipo de sangre» filter too: wait for the form before choosing.
  await expect(page.getByRole('heading', { level: 1, name: 'Nueva campaña' })).toBeVisible();
  await page.getByLabel('Tipo de sangre').selectOption({ label: 'A-' });
  await expect(page.getByRole('group', { name: 'Mensaje que recibirán' })).toContainText(TEMPLATES[0].body);
  expect(await fits(page)).toBe(true);
  await page.getByRole('button', { name: 'Crear campaña' }).tap();

  await expect(page.getByRole('heading', { level: 2, name: 'A- · Todos los puntos' })).toBeVisible();
  await expect(page.getByText('Contando donantes…').first()).toBeVisible();
  expect(await fits(page)).toBe(true);
  expect(api.writes().map(({ method, path }) => `${method} ${path}`)).toEqual(['POST /api/v1/campaigns']);
});

test('the auditor reads the results of a campaign on the phone, with «Menos de 5» as it comes', async ({ page }) => {
  const api = await signIn(page, ['auditor']);
  await page.getByRole('link', { name: 'Campañas' }).tap();
  await page.getByRole('link', { name: 'A- · Cruz Roja Quito' }).tap();

  await expect(page.getByRole('table', { name: 'Resultados de la campaña' }).getByText('Menos de 5')).toHaveCount(2);
  await expect(page.getByText('Cerrada por el personal')).toBeVisible();
  expect(await fits(page)).toBe(true);
  expect(api.writes()).toHaveLength(0);
});

test('the donor turns the campaign invitations off on the phone', async ({ page }) => {
  await mockBackend(page, ['donor'], ORIGIN);
  const api = await notificationsBackend(page, { origin: ORIGIN });
  await page.goto('/donor/notifications/settings');
  await page.getByRole('main').getByRole('button', { name: 'Iniciar sesión' }).tap();
  const invitations = page.getByRole('switch', { name: 'Recibir invitaciones a donar' });
  await expect(invitations).toBeChecked();
  expect(await fits(page)).toBe(true);

  await invitations.tap();

  await expect(page.getByText('Ya no recibirás invitaciones a donar. Los avisos de tus citas siguen llegando.')).toBeVisible();
  await expect(invitations).not.toBeChecked();
  expect(await fits(page)).toBe(true);
  expect(api.calls.filter((call) => call.startsWith('PUT'))).toEqual(['PUT /settings']);
});
