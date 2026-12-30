import { POINT_FIXED } from '@yawar/shared/testing';
import { PENDING_CORRECTIONS, PROBLEM_BLOOD_TYPE_CONFLICT, PROBLEM_CONFIRM_DONOR_NOT_FOUND } from '@yawar/shared/testing/donors';
import { expect, type Page, type Route } from '@playwright/test';
import { test } from './fixtures';
import { expectNoSeriousA11yViolations } from './a11y';
import { appointmentsBackend } from './appointmentsBackend';
import { mockBackend } from './mockBackend';

// Recruitment confirms the blood type of a donor (YAW-431), from the line of the reception and from the list of the donors
// who asked to correct theirs, against a simulated ms-donors written from contracts/ms-donors.openapi.yaml: PUT
// /donors/{donorId}/blood-type (204, 404, 409) and GET /donors/blood-type-corrections. The type is health data: it is on
// screen only while it is chosen and confirmed, and never in the address nor in the storage of the browser.

/** Monday 14 December 2026, 07:30 in Ecuador: the 08:00 slot of the fixture is today. */
const MONDAY = '2026-12-14T12:30:00Z';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const CONFIRMED = 'Tipo de sangre confirmado. Desde ahora el donante no puede cambiarlo.';

interface Put {
  donorId: string;
  body: string;
}

/** The simulated ms-donors: each answer of `answers` serves one PUT, then 204; a confirmation closes the request of its donor. */
async function donors(page: Page, answers: Array<(route: Route) => Promise<void>> = []) {
  const puts: Put[] = [];
  let open = [...PENDING_CORRECTIONS];
  await page.route(new RegExp(`/api/v1/donors/${UUID}/blood-type$`), async (route) => {
    const request = route.request();
    const donorId = new URL(request.url()).pathname.split('/')[4];
    puts.push({ donorId, body: request.postData() ?? '' });
    const answer = answers.shift();
    if (answer) return answer(route);
    open = open.filter((correction) => correction.donorId !== donorId);
    return route.fulfill({ status: 204 });
  });
  await page.route(/\/api\/v1\/donors\/blood-type-corrections$/, (route) => route.fulfill({ json: open }));
  return { puts };
}

const problem = (body: { status: number }) => (route: Route) =>
  route.fulfill({ status: body.status, contentType: 'application/problem+json', body: JSON.stringify(body) });

async function setup(page: Page, answers?: Array<(route: Route) => Promise<void>>) {
  await page.clock.setFixedTime(MONDAY);
  await mockBackend(page, ['recruitment']);
  const appointments = await appointmentsBackend(page, { now: MONDAY, points: [POINT_FIXED] });
  appointments.seed(POINT_FIXED.freeSlots[0].id);
  return donors(page, answers);
}

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Confirmar tipo de sangre' });

/** Chooses a type, reads it back and confirms it. */
async function confirm(page: Page, type: string) {
  await dialog(page).getByRole('radio', { name: new RegExp(`^${type.replace('+', '\\+')} `) }).check();
  await dialog(page).getByRole('button', { name: 'Continuar' }).click();
  await expect(dialog(page)).toContainText(`Vas a confirmar ${type}. Después el donante no podrá cambiarlo.`);
  await dialog(page).getByRole('button', { name: `Sí, confirmar ${type}` }).click();
}

/** Nothing of the browser keeps the type once the dialog is closed. */
async function expectKeptNowhere(page: Page, type: string, path: string) {
  expect(new URL(page.url()).pathname + new URL(page.url()).search + new URL(page.url()).hash).toBe(path);
  const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state]));
  expect(kept).not.toContain(type);
  await expect(page.locator('body')).not.toContainText(type);
}

test.describe('confirm a blood type', () => {
  test('from the reception: choose, read it back, confirm; the type goes in the body of the request and stays nowhere', async ({ page }) => {
    const { puts } = await setup(page);
    const logged: string[] = [];
    page.on('console', (message) => logged.push(message.text()));

    await page.goto('/staff/intake');
    await page.getByRole('row').filter({ hasText: '000 001' }).getByRole('button', { name: /^Confirmar tipo de sangre de la cita de las 08:00/ }).click();
    await expect(dialog(page)).toContainText('Cita de las 08:00');
    await expect(dialog(page).getByRole('radio')).toHaveCount(8);
    await expect(dialog(page).getByRole('button', { name: 'Continuar' })).toBeDisabled();
    await expectNoSeriousA11yViolations(page);
    expect(puts).toHaveLength(0);

    await confirm(page, 'B+');

    await expect(dialog(page).getByRole('status')).toHaveText(CONFIRMED);
    expect(puts).toHaveLength(1);
    expect(puts[0].donorId).toMatch(new RegExp(`^${UUID}$`));
    expect(puts[0].body).toBe('{"bloodType":"B+"}');
    await dialog(page).getByRole('button', { name: 'Cerrar', exact: true }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText(CONFIRMED)).toBeVisible();
    await expectKeptNowhere(page, 'B+', '/staff/intake');
    expect(logged.join('\n')).not.toContain('B+');
  });

  test('from the list of corrections: the oldest request first, and a confirmation closes it', async ({ page }) => {
    const { puts } = await setup(page);

    await page.goto('/staff');
    await page.getByRole('link', { name: /Correcciones de tipo de sangre/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Correcciones de tipo de sangre' })).toBeFocused();
    const requests = page.getByRole('list', { name: 'Solicitudes de corrección' }).getByRole('listitem');
    await expect(requests).toHaveCount(2);
    await expect(requests.first()).toContainText('Pedida el 13 de diciembre de 2026, 10:00');
    await expectNoSeriousA11yViolations(page);

    await requests.first().getByRole('button', { name: /^Revisar el tipo de sangre de la solicitud del 13 de diciembre de 2026/ }).click();
    await expect(dialog(page)).toContainText('Solicitud del 13 de diciembre de 2026, 10:00');
    await confirm(page, 'O-');
    await expect(dialog(page).getByRole('status')).toHaveText(CONFIRMED);
    await dialog(page).getByRole('button', { name: 'Cerrar', exact: true }).click();

    expect(puts).toEqual([{ donorId: PENDING_CORRECTIONS[0].donorId, body: '{"bloodType":"O-"}' }]);
    await expect(requests).toHaveCount(1);
    await expect(requests.first()).toContainText('Pedida el 14 de diciembre de 2026, 08:30');
    await expectKeptNowhere(page, 'O-', '/staff/blood-type-corrections');
  });

  test('a donor who no longer exists (404) is explained, and nothing can be sent again', async ({ page }) => {
    const { puts } = await setup(page, [problem(PROBLEM_CONFIRM_DONOR_NOT_FOUND)]);

    await page.goto('/staff/blood-type-corrections');
    await page.getByRole('button', { name: /^Revisar el tipo de sangre de la solicitud del 13/ }).click();
    await confirm(page, 'A+');

    await expect(dialog(page)).toContainText('No existe un donante con ese identificador: la cita o la solicitud puede ser de una cuenta eliminada. No se guardó nada.');
    await expect(dialog(page).getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    await expect(dialog(page)).not.toContainText('A+');
    await dialog(page).getByRole('button', { name: 'Cerrar', exact: true }).click();
    expect(puts).toHaveLength(1);
    await expect(page.getByText(CONFIRMED)).toHaveCount(0);
  });

  test('a change at the same time (409) is explained, and «Reintentar» sends the same choice again', async ({ page }) => {
    const { puts } = await setup(page, [problem(PROBLEM_BLOOD_TYPE_CONFLICT)]);

    await page.goto('/staff/blood-type-corrections');
    await page.getByRole('button', { name: /^Revisar el tipo de sangre de la solicitud del 13/ }).click();
    await confirm(page, 'AB+');

    await expect(dialog(page)).toContainText('El perfil del donante cambió al mismo tiempo y no se guardó nada. Vuelve a intentarlo.');
    await expect(dialog(page)).toContainText('Vas a confirmar AB+.');
    await dialog(page).getByRole('button', { name: 'Reintentar' }).click();

    await expect(dialog(page).getByRole('status')).toHaveText(CONFIRMED);
    expect(puts.map((put) => put.body)).toEqual(['{"bloodType":"AB+"}', '{"bloodType":"AB+"}']);
  });
});
