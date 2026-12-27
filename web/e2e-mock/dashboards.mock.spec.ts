import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';
import { chooseTheme } from './themeToggle';
import { expectNoSeriousA11yViolations } from './a11y';
import { mockBackend } from './mockBackend';

// The dashboard of each role (YAW-247) with the API and Keycloak simulated (see mockBackend.ts). Most staff screens do not
// exist yet, so their cards are "Próximamente"; the donor's cards, the points card of recruitment and administrator
// (YAW-238), the «Registrar donación» card of recruitment (YAW-240), the «Cadena de frío» card of logistics (YAW-249) and
// the inventory cards (stock, summary, thresholds) and the blood request cards (YAW-299), the traceability (YAW-385), the campaigns (YAW-414) and the indicators (YAW-425) link to the screens that do.
const STAFF = [
  { role: 'recruitment', title: 'Panel de reclutamiento', cards: ['Puntos de donación', 'Registrar donación', 'Correcciones de tipo de sangre', 'Campañas', 'Indicadores'], linked: ['Puntos de donación', 'Registrar donación', 'Correcciones de tipo de sangre', 'Campañas', 'Indicadores'] },
  { role: 'logistics', title: 'Panel de logística', cards: ['Cadena de frío', 'Registrar unidades', 'Inventario', 'Historial de una unidad', 'Despacho de solicitudes', 'Indicadores'], linked: ['Cadena de frío', 'Inventario', 'Historial de una unidad', 'Despacho de solicitudes', 'Indicadores'] },
  { role: 'hospital', title: 'Panel del hospital', cards: ['Disponibilidad de sangre', 'Solicitudes de sangre'], linked: ['Disponibilidad de sangre', 'Solicitudes de sangre'] },
  { role: 'administrator', title: 'Panel de administración', cards: ['Cuentas del personal', 'Bancos de sangre y sedes', 'Umbrales de existencias', 'Inventario', 'Trazabilidad', 'Registro de eventos', 'Solicitudes de sangre', 'Puntos de donación', 'Envíos de mensajes', 'Campañas', 'Indicadores'], linked: ['Umbrales de existencias', 'Inventario', 'Trazabilidad', 'Registro de eventos', 'Solicitudes de sangre', 'Puntos de donación', 'Envíos de mensajes', 'Campañas', 'Indicadores'] },
  { role: 'auditor', title: 'Panel de auditoría', cards: ['Registro de auditoría', 'Accesos a datos personales', 'Inventario', 'Trazabilidad', 'Registro de eventos', 'Solicitudes de sangre', 'Envíos de mensajes', 'Campañas', 'Indicadores'], linked: ['Inventario', 'Trazabilidad', 'Registro de eventos', 'Solicitudes de sangre', 'Envíos de mensajes', 'Campañas', 'Indicadores'] },
] as const;

const DONOR_LINKS = ['Mi perfil', 'Mis consentimientos', 'Descargar mis datos', 'Eliminar mi cuenta', 'Puntos de donación', 'Mis citas'];

const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

async function openDonor(page: Page) {
  await mockBackend(page);
  await page.goto('/donor');
  await expect(h1(page, 'Portal del donante')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Mi perfil', exact: true })).toBeVisible();
}

async function openStaff(page: Page, roles: string[]) {
  const backend = await mockBackend(page, roles);
  await page.goto('/staff');
  return backend;
}

for (const { role, title, cards, linked } of STAFF) {
  test(`${role}: shows ${title} with its cards, only the ones with a screen pressable`, async ({ page }) => {
    const backend = await openStaff(page, ['donor', role]);

    await expect(h1(page, title)).toBeVisible();
    await expect(page.getByText('Hola, Ana Prueba.')).toBeVisible();
    for (const card of cards) {
      await expect(page.getByRole('heading', { level: 2, name: card })).toBeVisible();
      await expect(page.getByRole('link', { name: card })).toHaveCount((linked as readonly string[]).includes(card) ? 1 : 0);
      await expect(page.getByRole('button', { name: card })).toHaveCount(0);
    }
    await expect(page.getByText('Próximamente')).toHaveCount(cards.length - linked.length);
    // Only the cards with a screen open one of the main area, and no API call is made for data that does not exist.
    await expect(page.getByRole('main').getByRole('link')).toHaveCount(linked.length);
    await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
    expect(backend.calls).toHaveLength(0);
  });
}

test('several staff roles share one portal grouped by role', async ({ page }) => {
  await openStaff(page, ['recruitment', 'auditor']);

  await expect(h1(page, 'Portal del personal')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Panel de reclutamiento', 'Panel de auditoría']);
  await expect(page.getByRole('heading', { level: 3, name: 'Registrar donación' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 3, name: 'Registro de auditoría' })).toBeVisible();
});

test('donor: every card links to its screen and none is "Próximamente"', async ({ page }) => {
  await openDonor(page);

  for (const name of DONOR_LINKS) {
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
    await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
  }
  await expect(page.getByText('Próximamente')).toHaveCount(0);
  await expect(page.getByText('Hola, Ana Prueba.')).toBeVisible();
  await expect(page.getByText('Tu perfil está incompleto')).toBeVisible();

  await page.getByRole('link', { name: 'Mis consentimientos', exact: true }).click();
  await expect(page).toHaveURL(/\/donor\/consents$/);
});

test('guards: a donor cannot open /staff and logistics cannot open /donor', async ({ page }) => {
  await mockBackend(page, ['donor']);
  await page.goto('/staff');
  await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
  await expect(page.getByText('Tu cuenta no tiene permiso para ver esta página.')).toBeVisible();

  const backend = await mockBackend(page, ['donor', 'logistics']);
  await page.goto('/donor');
  await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
  await expect(h1(page, 'Portal del donante')).toHaveCount(0);
  expect(backend.calls).toHaveLength(0);
});

for (const width of [360, 1440]) {
  test(`layout: no horizontal scroll at ${width} px on every dashboard`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openDonor(page);
    expect(await noHorizontalScroll(page)).toBe(true);

    for (const { role, title } of STAFF) {
      await page.unrouteAll();
      await mockBackend(page, [role]);
      await page.goto('/staff');
      await expect(h1(page, title)).toBeVisible();
      expect(await noHorizontalScroll(page), role).toBe(true);
    }
  });
}

for (const theme of ['Claro', 'Oscuro']) {
  test(`a11y: the donor and logistics dashboards have no serious violations in the ${theme} theme`, async ({ page }) => {
    await openDonor(page);
    await chooseTheme(page, theme);
    await expectNoSeriousA11yViolations(page);

    await page.unrouteAll();
    await mockBackend(page, ['logistics']);
    await page.goto('/staff');
    await expect(h1(page, 'Panel de logística')).toBeVisible();
    await expectNoSeriousA11yViolations(page);
  });
}

test('keyboard: Tab reaches the first card link and the focus ring is visible on the card', async ({ page }) => {
  await openDonor(page);
  await page.getByRole('button', { name: 'Más tarde' }).click();
  const first = page.getByRole('link', { name: 'Mi perfil', exact: true });

  for (let presses = 0; presses < 30; presses += 1) {
    if (await first.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }

  await expect(first).toBeFocused();
  const outline = await first.evaluate((link) => {
    const card = link.closest('.dash-card') as HTMLElement;
    const style = getComputedStyle(card);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
  });
  expect(outline.style).toBe('solid');
  expect(outline.width).toBeGreaterThanOrEqual(2);

  // Enter opens the screen: the card is a real link.
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/donor\/profile$/);
});

test('the card links are at least 44 px tall', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openDonor(page);

  for (const name of DONOR_LINKS) {
    const box = await page.getByRole('link', { name, exact: true }).boundingBox();
    expect(box?.height, name).toBeGreaterThanOrEqual(44);
  }
});
