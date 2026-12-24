import { expect, test, type Page } from '@playwright/test';
import { dialog, h1, refreshUntil, shot, signIn, signOut, staff, value } from './support';

// The campaigns (ms-campaigns, HU-23) against the real local stack. It never launches: the campaign it creates is cancelled before
// any invitation can go out, so a run leaves one cancelled campaign of AB- for all the points and sends nothing to anybody.
// NOT RUN YET: ms-campaigns was not in the local stack when this was written (December 2026). Run it with the first build of
// the service and adjust what the real answers show.

const NAME = 'AB- · Todos los puntos';

/** Cancels the campaign that is open on screen. */
async function cancel(page: Page) {
  await page.getByRole('button', { name: 'Cancelar campaña' }).click();
  await dialog(page).getByRole('button', { name: 'Cancelar campaña' }).click();
  await expect(page.getByText('Campaña cancelada.')).toBeVisible();
}

test('recruitment creates a campaign, sees its count arrive and cancels it; no answer carries a donor', async ({ page }) => {
  const bodies: string[] = [];
  page.on('response', async (response) => {
    if (response.url().includes('/api/v1/campaigns')) bodies.push(await response.text().catch(() => ''));
  });
  await signIn(page, staff('yw.recruit02'), '/staff/campaigns');
  await expect(page.getByText(/^Mostrando|^No hay campañas$/).first()).toBeVisible();

  const create = async () => {
    await page.goto('/staff/campaigns/new');
    await expect(h1(page, 'Nueva campaña')).toBeVisible();
    await page.getByLabel('Tipo de sangre').selectOption({ label: 'AB-' });
    await expect(page.getByRole('group', { name: 'Mensaje que recibirán' })).toBeVisible();
    await page.getByRole('button', { name: 'Crear campaña' }).click();
  };
  await create();
  // An earlier run that stopped half-way left its campaign open: the service points to it, it is cancelled and this run starts again.
  const open = page.getByRole('link', { name: 'Ver la campaña abierta' });
  await expect(h1(page, 'Detalle de la campaña').or(open)).toBeVisible();
  if (await open.isVisible()) {
    await open.click();
    await cancel(page);
    await create();
  }

  await expect(h1(page, 'Detalle de la campaña')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: NAME })).toBeVisible();
  await expect(value(page, 'Origen')).toHaveText('Creada por el personal');
  await expect(value(page, 'Días que estará abierta')).toHaveText('14 días');
  // The count is asynchronous: the screen does not poll, the person refreshes.
  await refreshUntil(page, () => expect(value(page, 'Personas a invitar')).toHaveText(/^Hasta \d+ personas?$|^Nadie a quien invitar por ahora$/, { timeout: 1000 }));
  await shot(page, 'campanas-detalle-contada');

  await cancel(page);
  await expect(page.getByRole('main').getByText('Cancelada').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lanzar campaña' })).toHaveCount(0);
  expect(bodies.length).toBeGreaterThan(2);
  expect(bodies.join('')).not.toMatch(/donorId|email|phone/i);
  await signOut(page);
});

test('the auditor reads the campaigns and cannot create one', async ({ page }) => {
  await signIn(page, staff('yw.auditor01'), '/staff/campaigns');
  await expect(page.getByText('Tu rol solo permite consultar las campañas.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nueva campaña' })).toHaveCount(0);
  await page.getByLabel('Estado').selectOption({ label: 'Cancelada' });
  await expect(page.getByRole('link', { name: NAME }).first()).toBeVisible();
  await shot(page, 'campanas-lista-auditor');

  await page.goto('/staff/campaigns/new');
  await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
  await signOut(page);
});

test('logistics has no campaigns', async ({ page }) => {
  await signIn(page, staff('yw.logistics03'), '/staff/campaigns');
  await expect(h1(page, 'Acceso no autorizado')).toBeVisible();
  await signOut(page);
});

// The link of an invitation (YAW-415). With a made-up code the service must answer 204 like for a good one, so the page says the
// same; it changes nobody's settings. NOT RUN YET either: the public unsubscribe arrives with YAW-410 of the backend.
test('a visitor unsubscribes with a made-up code and is told the same as anybody, without signing in', async ({ page }) => {
  const posts: Array<{ status: number; authorized: boolean }> = [];
  page.on('response', (response) => {
    if (response.url().endsWith('/api/v1/notifications/campaigns/unsubscribe') && response.request().method() === 'POST') {
      posts.push({ status: response.status(), authorized: 'authorization' in response.request().headers() });
    }
  });
  await page.goto('/unsubscribe#bm8tZXMtZGUtbmFkaWU');
  await expect(h1(page, 'Invitaciones a donar')).toBeVisible();
  await expect(page).toHaveURL(/\/unsubscribe$/);
  expect(posts).toEqual([]);

  await page.getByRole('button', { name: 'No recibir más invitaciones' }).click();

  await expect(page.getByText('Listo. No te enviaremos más invitaciones a donar.')).toBeVisible();
  expect(posts).toEqual([{ status: 204, authorized: false }]);
  await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
  await shot(page, 'baja-de-invitaciones');
});
