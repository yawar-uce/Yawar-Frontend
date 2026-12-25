import { expect, test } from '@playwright/test';
import { h1, shot, signIn, staff } from './support';

// The indicators (ms-analytics) against the real local stack. Read only: a run leaves nothing behind.
// NOT RUN YET: ms-analytics was not in the local stack when this was written (December 2026). Run it with the first build of
// the service and adjust what the real answers show.

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** The local date of Ecuador (UTC-5, no summer time) that many days ago, as a date field takes it; a negative number is ahead. */
const daysAgo = (days: number) => new Date(Date.now() - 5 * 3_600_000 - days * 86_400_000).toISOString().slice(0, 10);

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

  const today = daysAgo(0);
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

test('logistics reads the forecast: the real data first, the fictitious ones under their notice', async ({ page }) => {
  await signIn(page, staff('yw.logistics01'), '/staff/analytics/forecast');

  await expect(h1(page, 'Pronóstico de demanda')).toBeVisible();
  await expect(page.getByRole('status').getByText(/^Versión vigente: \d+, entrenada el |^Todavía no se ha entrenado ningún modelo\.$/)).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Datos reales' })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Entrenar el modelo' })).toHaveCount(0);
  await shot(page, 'analytics-forecast-real');

  await page.getByRole('radio', { name: 'Datos ficticios' }).click();
  await expect(page.getByRole('radio', { name: 'Datos ficticios' })).toBeChecked();
  await expect(page.getByText('Estas cifras son de demostración: no describen la red real.')).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(UUID);
  await shot(page, 'analytics-forecast-demo');
});

// It trains the FICTITIOUS dataset only: a run leaves one more version there (promoted or rejected) and never touches the real one.
test('the administrator trains the fictitious data and reads how the run ended', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, staff('yw.admin01'), '/staff/analytics/forecast?datos=ficticios');
  await expect(h1(page, 'Pronóstico de demanda')).toBeVisible();

  await page.getByRole('button', { name: 'Entrenar el modelo' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Entrenar', exact: true }).click();

  await expect(page.getByText(/reemplazó a la anterior\.$|no reemplazó a la vigente\.$|^No se creó ninguna versión\.$|^El entrenamiento falló\.$/)).toBeVisible({ timeout: 90_000 });
  await shot(page, 'analytics-training');
});

test('the auditor downloads the report of a week as CSV and as PDF', async ({ page }) => {
  await signIn(page, staff('yw.auditor01'), '/staff/analytics/reports');
  await expect(h1(page, 'Reportes de indicadores')).toBeVisible();
  await page.getByLabel('Desde').fill(daysAgo(7));
  await page.getByLabel('Hasta').fill(daysAgo(1));

  for (const [format, name] of [['csv', 'CSV (hoja de cálculo)'], ['pdf', 'PDF (para imprimir)']] as const) {
    await page.getByRole('radio', { name }).click();
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Descargar el reporte' }).click();
    expect((await downloading).suggestedFilename()).toMatch(new RegExp(`\\.${format}$`));
    await expect(page.getByText(/^Reporte descargado: /)).toBeVisible();
  }
  await shot(page, 'analytics-reports');
});

test('a period of the future is refused on the screen, before the service is asked', async ({ page }) => {
  await signIn(page, staff('yw.recruit01'), '/staff/analytics/reports');
  await page.getByLabel('Hasta').fill(daysAgo(-3));
  await page.getByRole('button', { name: 'Descargar el reporte' }).click();

  await expect(page.getByText('El período no puede incluir días que todavía no llegan.')).toBeVisible();
});
