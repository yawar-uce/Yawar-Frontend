import { UNSUBSCRIBE_CODE } from '@yawar/shared/testing/notifications';
import { CAMPAIGN_CLOSED_MANUAL, CAMPAIGN_CLOSED_NO_RECIPIENTS, CAMPAIGN_READY, CAMPAIGN_READY_EMPTY, CAMPAIGNS_NOW, TEMPLATES } from '@yawar/shared/testing/campaigns';
import { expect, type Page } from '@playwright/test';
import { expectNoSeriousA11yViolations } from './a11y';
import { campaignsBackend } from './campaignsBackend';
import { test } from './fixtures';
import { mockBackend } from './mockBackend';
import { notificationsBackend } from './notificationsBackend';
import { chooseTheme } from './themeToggle';

// The campaigns (ms-campaigns, HU-23): recruitment and administration create and launch them, audit reads them. Nobody ever sees
// who is invited, only how many. The simulated service (campaignsBackend.ts) follows contracts/ms-campaigns.openapi.yaml and every
// body it serves is checked against it (fixtures.ts).

const [TEMPLATE] = TEMPLATES;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

async function setup(page: Page, roles: string[]) {
  await page.clock.setFixedTime(CAMPAIGNS_NOW);
  await mockBackend(page, roles);
  return campaignsBackend(page);
}

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const main = (page: Page) => page.getByRole('main');
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
/** The number of people; the `dd` after it is the note that says it is a ceiling. */
const people = (page: Page) => main(page).locator('dt', { hasText: 'Personas a invitar' }).locator('xpath=following-sibling::dd[1]');
const peopleNote = (page: Page) => main(page).locator('dt', { hasText: 'Personas a invitar' }).locator('xpath=following-sibling::dd[2]');

test('recruitment: creates a campaign from the panel, waits for the count and launches it once', async ({ page }) => {
  const api = await setup(page, ['recruitment']);
  await page.goto('/staff');
  await page.getByRole('link', { name: 'Campañas' }).click();
  await expect(h1(page, 'Campañas de donación')).toBeFocused();
  await expect(page.getByText('Mostrando 1–9 de 9 campañas')).toBeVisible();
  await expect(main(page)).not.toContainText(UUID);
  await expectNoSeriousA11yViolations(page);

  await page.getByRole('link', { name: 'Nueva campaña' }).click();
  await expect(h1(page, 'Nueva campaña')).toBeFocused();
  await page.getByLabel('Tipo de sangre').selectOption({ label: 'A-' });
  await page.getByLabel('Punto de donación').selectOption({ label: 'Todos los puntos' });
  const preview = page.getByRole('group', { name: 'Mensaje que recibirán' });
  await expect(preview).toContainText(TEMPLATE.subject);
  await expect(preview).toContainText(TEMPLATE.body);
  await page.getByLabel('Días que estará abierta').fill('21');
  await expectNoSeriousA11yViolations(page);
  await page.getByRole('button', { name: 'Crear campaña' }).click();

  await expect(h1(page, 'Detalle de la campaña')).toBeFocused();
  await expect(page.getByRole('heading', { level: 2, name: 'A- · Todos los puntos' })).toBeVisible();
  await expect(people(page)).toHaveText('Contando donantes…');
  await expect(page.getByRole('button', { name: 'Lanzar campaña' })).toHaveCount(0);
  // Nothing polls: the number shows when the person asks.
  await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
  await expect(people(page)).toHaveText('Hasta 42 personas');
  await expect(peopleNote(page)).toHaveText('Es el máximo. No recibirán la invitación quienes se dieron de baja de las invitaciones ni quienes ya recibieron una hace poco.');

  await page.getByRole('button', { name: 'Lanzar campaña' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Se invitará hasta a 42 personas.');
  await expect(dialog).toContainText('Estará abierta 21 días.');
  await expect(dialog).toContainText(TEMPLATE.body);
  await expectNoSeriousA11yViolations(page);
  expect(api.writes()).toHaveLength(1);
  await dialog.getByRole('button', { name: 'Lanzar campaña' }).dblclick();

  await expect(page.getByText('Campaña lanzada. Las invitaciones salen en segundo plano.')).toBeVisible();
  await expect(main(page).getByText('En curso').first()).toBeVisible();
  await expect(page.getByRole('table', { name: 'Resultados de la campaña' })).toBeVisible();
  const [created, launched, ...others] = api.writes();
  expect(others).toHaveLength(0);
  expect(created).toMatchObject({ method: 'POST', path: '/api/v1/campaigns', body: { bloodType: 'A_NEG', pointId: null, templateId: TEMPLATE.id, durationDays: 21 } });
  expect(created.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  expect(launched.path).toMatch(/\/launch$/);
  expect(launched.ifMatch).toBe('"2"');
  await expect(main(page)).not.toContainText(UUID);
  await expectNoSeriousA11yViolations(page);
});

test('recruitment: a campaign somebody else changed is read again, and the launch is asked again', async ({ page }) => {
  const api = await setup(page, ['recruitment']);
  await page.goto(`/staff/campaigns/${CAMPAIGN_READY.id}`);
  await expect(people(page)).toHaveText('Hasta 128 personas');
  api.touch(CAMPAIGN_READY.id);

  await page.getByRole('button', { name: 'Lanzar campaña' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Lanzar campaña' }).click();

  await expect(page.getByText('La campaña cambió, se recargó.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(main(page).getByText('Lista para lanzar').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lanzar campaña' })).toBeVisible();
});

test('recruitment: a campaign with nobody to invite explains itself, launched or not', async ({ page }) => {
  await setup(page, ['recruitment']);
  await page.goto(`/staff/campaigns/${CAMPAIGN_READY_EMPTY.id}`);
  await expect(people(page)).toHaveText('Nadie a quien invitar por ahora');
  await expect(page.getByText(/^No se puede lanzar:/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lanzar campaña' })).toHaveCount(0);

  await page.goto(`/staff/campaigns/${CAMPAIGN_CLOSED_NO_RECIPIENTS.id}`);
  await expect(page.getByText('Cerrada sin invitaciones')).toBeVisible();
  await expect(page.getByText(/No es un error\.$/)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);
});

test('administrator: filters the list in the address and cancels a campaign after confirming', async ({ page }) => {
  const api = await setup(page, ['administrator']);
  await page.goto('/staff/campaigns');
  await page.getByLabel('Estado').selectOption({ label: 'Lista para lanzar' });
  await expect(page.getByText('Mostrando 1–3 de 3 campañas')).toBeVisible();
  expect(new URL(page.url()).search).toBe('?estado=READY');
  await expect(page.getByText('Datos ficticios')).toHaveCount(1);

  await page.getByRole('link', { name: 'O- · Cruz Roja Quito' }).click();
  await page.getByRole('button', { name: 'Cancelar campaña' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Volver' })).toBeFocused();
  expect(api.writes()).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Cancelar campaña' }).click();

  await expect(page.getByText('Campaña cancelada.')).toBeVisible();
  await expect(main(page).getByRole('button')).toHaveText(['Actualizar']);
  await page.goBack();
  await expect(page.getByLabel('Estado')).toHaveValue('READY');
  await expect(page.getByText('Mostrando 1–2 de 2 campañas')).toBeVisible();
});

for (const theme of ['Claro', 'Oscuro']) {
  test(`auditor (${theme}): reads the campaigns and the results with «Menos de 5», and changes nothing`, async ({ page }) => {
    const api = await setup(page, ['auditor']);
    await page.goto('/staff/campaigns');
    await chooseTheme(page, theme);
    await expect(page.getByText('Tu rol solo permite consultar las campañas.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Nueva campaña' })).toHaveCount(0);
    await expectNoSeriousA11yViolations(page);

    await page.goto(`/staff/campaigns/${CAMPAIGN_CLOSED_MANUAL.id}`);
    const results = page.getByRole('table', { name: 'Resultados de la campaña' });
    await expect(results.getByText('Menos de 5')).toHaveCount(2);
    await expect(page.getByText('Cerrada por el personal')).toBeVisible();
    await expect(main(page).getByRole('button')).toHaveText(['Actualizar']);
    await expectNoSeriousA11yViolations(page);

    await page.goto('/staff/campaigns/new');
    await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
    expect(api.writes()).toHaveLength(0);
  });
}

for (const role of ['logistics', 'hospital', 'donor']) {
  test(`${role}: has no campaigns, and nothing is asked to the service`, async ({ page }) => {
    const api = await setup(page, [role]);
    await page.goto('/staff/campaigns');

    await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
    expect(api.calls).toHaveLength(0);
  });
}

test('the campaigns fit a 360 px screen: cards for the list, no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await setup(page, ['recruitment']);
  await page.goto('/staff/campaigns');
  await expect(page.getByRole('list', { name: 'Campañas de donación' }).getByRole('article')).toHaveCount(9);
  await expect(page.getByRole('table')).toHaveCount(0);
  expect(await noHorizontalScroll(page)).toBe(true);
  await expectNoSeriousA11yViolations(page);

  await page.goto('/staff/campaigns/new');
  await expect(page.getByRole('button', { name: 'Crear campaña' })).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);

  await page.goto(`/staff/campaigns/${CAMPAIGN_READY.id}`);
  await page.getByRole('button', { name: 'Lanzar campaña' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
});

// The donor's side (YAW-415): the switch of the invitations and the link at the foot of an invitation.

test('donor: turns the campaign invitations off and on again, apart from the consents', async ({ page }) => {
  await mockBackend(page, ['donor']);
  const api = await notificationsBackend(page);
  await page.goto('/donor/notifications/settings');
  const invitations = page.getByRole('switch', { name: 'Recibir invitaciones a donar' });
  await expect(invitations).toBeChecked();
  await expect(page.getByRole('region', { name: 'Tus consentimientos' }).getByRole('switch')).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);

  await invitations.click();
  await expect(page.getByText('Ya no recibirás invitaciones a donar. Los avisos de tus citas siguen llegando.')).toBeVisible();
  await expect(invitations).not.toBeChecked();
  await invitations.click();
  await expect(page.getByText('Volverás a recibir invitaciones a donar.')).toBeVisible();
  await expect(invitations).toBeChecked();

  expect(api.calls.filter((call) => call.startsWith('PUT'))).toEqual(['PUT /settings', 'PUT /settings']);
  expect(await noHorizontalScroll(page)).toBe(true);
});

for (const theme of ['Claro', 'Oscuro']) {
  test(`visitor (${theme}): unsubscribes from the link without signing in, and the code stays nowhere`, async ({ page }) => {
    await mockBackend(page, ['donor'], undefined, { startSignedIn: false });
    const api = await notificationsBackend(page);
    const asked: string[] = [];
    page.on('request', (request) => asked.push(request.url()));
    await page.goto(`/unsubscribe#${UNSUBSCRIBE_CODE}`);
    await chooseTheme(page, theme);

    await expect(h1(page, 'Invitaciones a donar')).toBeVisible();
    // Out of the address at once, and opening the link asked nothing.
    await expect(page).toHaveURL(/\/unsubscribe$/);
    expect(api.calls).toEqual([]);
    await expectNoSeriousA11yViolations(page);

    await page.getByRole('button', { name: 'No recibir más invitaciones' }).dblclick();
    await expect(page.getByText('Listo. No te enviaremos más invitaciones a donar.')).toBeVisible();
    await expect(page.getByText('Los avisos de tus citas seguirán llegando.')).toBeVisible();
    await expectNoSeriousA11yViolations(page);

    expect(api.calls).toEqual(['POST /campaigns/unsubscribe']);
    const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href, document.body.innerText]));
    expect(kept).not.toContain(UNSUBSCRIBE_CODE);
    // The code travels in the body of that one request, never in an address.
    expect(asked.filter((url) => url.includes(UNSUBSCRIBE_CODE))).toEqual([]);
    // Still a visitor: nothing started a sign-in.
    await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
    await expect(page).toHaveURL(/\/unsubscribe$/);
  });
}

test('visitor: a link without its code asks nothing and says how to do it from the app, at 360 px too', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await mockBackend(page, ['donor'], undefined, { startSignedIn: false });
  const api = await notificationsBackend(page);
  await page.goto('/unsubscribe');

  await expect(page.getByText('Este enlace está incompleto')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ir a «Canal de los avisos»' })).toHaveAttribute('href', '/donor/notifications/settings');
  await expect(page.getByRole('button', { name: 'No recibir más invitaciones' })).toHaveCount(0);
  expect(api.calls).toEqual([]);
  expect(await noHorizontalScroll(page)).toBe(true);
  await expectNoSeriousA11yViolations(page);
});
