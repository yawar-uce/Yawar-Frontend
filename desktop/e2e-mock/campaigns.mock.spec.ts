import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CAMPAIGN_CLOSED_MANUAL, CAMPAIGN_READY, CAMPAIGNS_NOW } from '@yawar/shared/testing/campaigns';
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { campaignsBackend } from '../../web/e2e-mock/campaignsBackend';
import { test } from '../../web/e2e-mock/fixtures';
import { mockBackend } from '../../web/e2e-mock/mockBackend';
import { notificationsBackend } from '../../web/e2e-mock/notificationsBackend';

// The campaigns (ms-campaigns, HU-23) in the Electron window, against the simulated service written from the contract. The same
// flows run in the browser (web/e2e-mock/campaigns.mock.spec.ts) and in the phone profile (mobile/e2e-mock).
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
  await page.clock.setFixedTime(CAMPAIGNS_NOW);
  await mockBackend(app.context(), roles, APP);
  const api = await campaignsBackend(app.context(), { origin: APP });
  await page.goto(`${APP}${to}`);
  return api;
}

test('recruitment launches a counted campaign in the window, once and with its version', async () => {
  const api = await open(`/staff/campaigns/${CAMPAIGN_READY.id}`, ['recruitment']);
  await expect(page.getByRole('heading', { level: 2, name: 'O- · Cruz Roja Quito' })).toBeVisible();

  await page.getByRole('button', { name: 'Lanzar campaña' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Se invitará hasta a 128 personas.');
  expect(api.writes()).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Lanzar campaña' }).click();

  await expect(page.getByText('Campaña lanzada. Las invitaciones salen en segundo plano.')).toBeVisible();
  expect(api.writes().map(({ path: called, ifMatch }) => `${called} ${ifMatch}`)).toEqual([`/api/v1/campaigns/${CAMPAIGN_READY.id}/launch "2"`]);
});

test('the auditor reads the list and the results of a closed campaign, and has nothing to press', async () => {
  const api = await open('/staff/campaigns', ['auditor']);
  await expect(page.getByRole('table', { name: 'Campañas de donación' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nueva campaña' })).toHaveCount(0);
  await page.getByRole('link', { name: 'A- · Cruz Roja Quito' }).click();

  await expect(page).toHaveURL(`${APP}/staff/campaigns/${CAMPAIGN_CLOSED_MANUAL.id}`);
  await expect(page.getByRole('table', { name: 'Resultados de la campaña' }).getByText('Menos de 5')).toHaveCount(2);
  await expect(page.getByRole('main').getByRole('button')).toHaveText(['Actualizar']);
  expect(api.writes()).toHaveLength(0);
});

test('the donor turns the campaign invitations off in the window', async () => {
  await mockBackend(app.context(), ['donor'], APP);
  const api = await notificationsBackend(app.context(), { origin: APP });
  await page.goto(`${APP}/donor/notifications/settings`);
  const invitations = page.getByRole('switch', { name: 'Recibir invitaciones a donar' });
  await expect(invitations).toBeChecked();

  await invitations.click();

  await expect(page.getByText('Ya no recibirás invitaciones a donar. Los avisos de tus citas siguen llegando.')).toBeVisible();
  await expect(invitations).not.toBeChecked();
  expect(api.calls.filter((call) => call.startsWith('PUT'))).toEqual(['PUT /settings']);
});
