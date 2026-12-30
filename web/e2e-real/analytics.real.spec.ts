import { expect, test } from '@playwright/test';
import { h1, shot, signIn, staff, todayInEcuador } from './support';

// The indicators (ms-analytics) against the real local stack. Read only: a run leaves nothing behind.
// NOT RUN YET: ms-analytics was not in the local stack when this was written (December 2026). Run it with the first build of
// the service and adjust what the real answers show.

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

test('logistics reads the dashboard: every figure is a number or «Sin datos», and no answer carries a person', async ({ page }) => {
  const bodies: string[] = [];
  page.on('response', async (response) => {
    if (response.url().includes('/api/v1/analytics')) bodies.push(await response.text().catch(() => ''));
  });
  await signIn(page, staff('yw.logistics01'), '/staff/analytics');

  await expect(h1(page, 'Tablero de indicadores')).toBeVisible();
  await expect(page.getByText(/^Datos desde el |^Todavía no hay datos$/)).toBeVisible();
  const figures = await page.getByRole('main').locator('dd').allInnerTexts();
  expect(figures).toHaveLength(14);
  for (const figure of figures) expect(figure).toMatch(/^(Sin datos|(Al menos )?[\d.]+(,\d)?( %| h)?)$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Unidades en riesgo de caducar' })).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(UUID);
  await shot(page, 'analytics-dashboard');

  // Aggregates only: no e-mail, no name of a donor, no identity number in any answer of the service.
  for (const body of bodies) expect(body).not.toMatch(/@|"(email|firstName|lastName|nationalId|donorId)"/);
});

test('recruitment reads the dashboard of one week, and the units at risk are never asked for', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/analytics')) asked.push(new URL(request.url()).pathname);
  });
  await signIn(page, staff('yw.recruit01'), '/staff/analytics');
  await expect(h1(page, 'Tablero de indicadores')).toBeVisible();

  const today = todayInEcuador();
  await page.getByLabel('Desde').fill(today);
  await page.getByLabel('Hasta').fill(today);
  await page.getByRole('button', { name: 'Aplicar' }).click();

  await expect(page).toHaveURL(new RegExp(`desde=${today}&hasta=${today}`));
  await expect(page.getByRole('status').getByText(/^El \d/)).toBeVisible();
  await expect(page.getByText('Unidades en riesgo de caducar')).toHaveCount(0);
  expect(asked.every((path) => path.endsWith('/dashboard'))).toBe(true);
  await shot(page, 'analytics-dashboard-day');
});

test('the hospital has no dashboard', async ({ page }) => {
  await signIn(page, staff('yw.hospital01'), '/staff/analytics');

  await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
});
