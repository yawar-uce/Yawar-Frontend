import type { Role } from '@yawar/shared';
import { POINT_FIXED, POINT_SECOND_PAGE } from '@yawar/shared/testing';
import {
  CAMPAIGN_ACTIVE, CAMPAIGN_CANCELLED, CAMPAIGN_CLOSED_EXPIRED, CAMPAIGN_CLOSED_MANUAL, CAMPAIGN_CLOSED_NO_RECIPIENTS, CAMPAIGN_DRAFT, CAMPAIGN_PROBLEMS, CAMPAIGN_READY, CAMPAIGN_READY_DEMO,
  CAMPAIGN_READY_EMPTY, CAMPAIGNS_NOW, TEMPLATES,
} from '@yawar/shared/testing/campaigns';
import { createCampaignsBackend, type ServeCampaigns } from '@yawar/shared/testing/campaignsBackend';
import { gateway } from '@yawar/shared/testing/inventoryBackend';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pointCatalog } from './campaigns/campaignsHarness';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffCampaignDetail } from './StaffCampaignDetail';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const [TEMPLATE] = TEMPLATES;
const problem = (body: { status: number }, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status: body.status, headers: { 'Content-Type': 'application/problem+json', ...headers } });

function open(id: string, role: Role = 'recruitment', serve: Partial<ServeCampaigns> = {}) {
  const points = pointCatalog([POINT_FIXED, POINT_SECOND_PAGE]);
  const backend = createCampaignsBackend({ roles: [role], next: points.next, ...serve });
  return { ...backend, ...renderScreens([{ path: '/staff/campaigns/:id', element: <StaffCampaignDetail /> }], `/staff/campaigns/${id}`, backend.fetch, [role]) };
}
const heading = (name: string) => screen.findByRole('heading', { level: 2, name });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const dialog = () => screen.findByRole('dialog');
const confirm = async (name: string) => fireEvent.click(within(await dialog()).getByRole('button', { name }));
const button = (name: string) => screen.queryByRole('button', { name });
const term = (name: string) => screen.getByText(name, { selector: 'dt' }).parentElement!.querySelector('dd')!.textContent;
const writes = (log: string[]) => log.filter((line) => !line.startsWith('GET'));
const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(CAMPAIGNS_NOW));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('StaffCampaignDetail: what a campaign is', () => {
  it('shows the campaign by its blood type and point, with its status and its data', async () => {
    const { log } = open(CAMPAIGN_READY.id);

    await heading('O- · Cruz Roja Quito');
    expect(screen.getByRole('heading', { level: 1, name: 'Detalle de la campaña' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Volver a las campañas' }).getAttribute('href')).toBe('/staff/campaigns');
    expect(screen.getAllByText('Lista para lanzar').length).toBeGreaterThan(0);
    expect(term('Tipo de sangre')).toBe('O-');
    expect(term('Punto')).toBe('Cruz Roja Quito');
    expect(term('Origen')).toBe('Stock crítico en Cruz Roja Quito');
    expect(term('Personas a invitar')).toBe('Hasta 128 personas');
    // Beside the number: it is a ceiling, and why.
    expect([...screen.getByText('Personas a invitar', { selector: 'dt' }).parentElement!.querySelectorAll('dd')].map((dd) => dd.textContent)).toEqual([
      'Hasta 128 personas',
      'Es el máximo. No recibirán la invitación quienes se dieron de baja de las invitaciones ni quienes ya recibieron una hace poco.',
    ]);
    expect(term('Días que estará abierta')).toBe('14 días');
    expect(term('Creada')).toContain('24 de diciembre de 2026');
    // Not launched: no results are asked for.
    expect(log().sort()).toEqual([`GET /${CAMPAIGN_READY.id}`, 'GET /templates']);
  });

  it('shows the message exactly as the donors will receive it', async () => {
    open(CAMPAIGN_READY.id);
    await heading('O- · Cruz Roja Quito');

    const message = await screen.findByRole('group', { name: 'Mensaje que recibirán' });
    expect(within(message).getByText(TEMPLATE.subject)).toBeDefined();
    expect(within(message).getByText(TEMPLATE.body)).toBeDefined();
    expect(within(message).getByText('Plantilla «Necesidad urgente». El texto es fijo: no se puede escribir otro.')).toBeDefined();
  });

  it('says so when the text of the message cannot be read, and keeps the launch away', async () => {
    open(CAMPAIGN_READY.id, 'recruitment', { intercept: ({ path }) => (path.endsWith('/templates') ? gateway(404) : undefined) });
    await heading('O- · Cruz Roja Quito');

    expect(await screen.findByText('No pudimos leer el texto del mensaje. Pulsa Actualizar para intentarlo de nuevo.')).toBeDefined();
    expect(button('Lanzar campaña')).toBeNull();
  });

  it('says where an automatic draft came from, and labels the one born from fictitious data', async () => {
    open(CAMPAIGN_READY_DEMO.id);
    await heading('B- · Todos los puntos');

    expect(term('Origen')).toBe('Escasez prevista para la semana del 18 de enero de 2027');
    expect(term('Punto')).toBe('Todos los puntos');
    expect(screen.getByText('Datos ficticios')).toBeDefined();
    expect(screen.getByText('Esta campaña nació de datos ficticios del pronóstico. Si la lanzas, las invitaciones son reales.')).toBeDefined();
  });

  it('names a point the catalog no longer lists as «Punto no disponible»', async () => {
    open(CAMPAIGN_CANCELLED.id);

    await heading('O- · Punto no disponible');
    expect(term('Punto')).toBe('Punto no disponible');
    expect(term('Cancelada')).toContain('16 de diciembre de 2026');
  });

  it('never shows an id, of the campaign or of anybody', async () => {
    open(CAMPAIGN_ACTIVE.id);
    await heading('O+ · Todos los puntos');
    await screen.findByRole('table', { name: 'Resultados de la campaña' });

    // The harness prints the address under the screen; the screen itself must not show the id.
    const address = screen.getByText(/^Dirección: /).textContent;
    expect(address).toMatch(UUID);
    expect(document.body.textContent.replace(address, '')).not.toMatch(UUID);
  });
});

describe('StaffCampaignDetail: the count of donors', () => {
  it('says that the donors are being counted and does not ask again by itself', async () => {
    const { log } = open(CAMPAIGN_DRAFT.id, 'recruitment', { countAfterReads: Infinity });
    await heading('A+ · Cruz Roja Quito');

    expect(term('Personas a invitar')).toBe('Contando donantes…');
    expect(screen.getByText('El número llega en unos segundos. Pulsa Actualizar para verlo.')).toBeDefined();
    expect(screen.getByText('Estamos contando a cuántas personas se puede invitar. Podrás lanzarla cuando termine el conteo.')).toBeDefined();
    expect(button('Lanzar campaña')).toBeNull();

    await later(120_000);
    expect(log().filter((line) => line === `GET /${CAMPAIGN_DRAFT.id}`)).toHaveLength(1);
  });

  it('shows the number after «Actualizar», and then offers the launch', async () => {
    open(CAMPAIGN_DRAFT.id, 'recruitment', { audience: 73 });
    await heading('A+ · Cruz Roja Quito');
    expect(term('Personas a invitar')).toBe('Contando donantes…');

    press('Actualizar');

    await waitFor(() => expect(term('Personas a invitar')).toBe('Hasta 73 personas'));
    expect(button('Lanzar campaña')).not.toBeNull();
  });

  it('shows «menos de 5» to the administrator when the service gave no number, and still lets them launch', async () => {
    open(CAMPAIGN_DRAFT.id, 'administrator', { audience: 3 });
    await heading('A+ · Cruz Roja Quito');

    press('Actualizar');

    await waitFor(() => expect(term('Personas a invitar')).toBe('Hasta menos de 5 personas'));
    expect(screen.getByText(/^Un total de 1 a 4 personas se muestra como «menos de 5» para no señalar a nadie\. Es el máximo\./)).toBeDefined();
    expect(document.body.textContent).not.toMatch(/Hasta 3 personas|hasta a 3 personas/);
    await screen.findByRole('group', { name: 'Mensaje que recibirán' });
    press('Lanzar campaña');
    expect(within(await dialog()).getByText('Se invitará hasta a menos de 5 personas. El número se vuelve a contar al lanzar y puede ser menor. Estará abierta 14 días.')).toBeDefined();
  });

  it('reads the campaign again when the window comes back while the count is pending, and not otherwise', async () => {
    const counting = open(CAMPAIGN_DRAFT.id, 'recruitment', { audience: 9 });
    await heading('A+ · Cruz Roja Quito');

    act(() => void window.dispatchEvent(new Event('visibilitychange')));

    await waitFor(() => expect(term('Personas a invitar')).toBe('Hasta 9 personas'));
    const reads = counting.log().length;
    // Counted: what was read is fresh for a while, coming back does not read again.
    act(() => void window.dispatchEvent(new Event('visibilitychange')));
    await later(50);
    expect(counting.log()).toHaveLength(reads);
  });

  it('explains why a campaign nobody can be invited to cannot be launched', async () => {
    open(CAMPAIGN_READY_EMPTY.id);
    await heading('AB- · Punto Sur Quitumbe');

    expect(term('Personas a invitar')).toBe('Nadie a quien invitar por ahora');
    expect(screen.getByText(/^No se puede lanzar: por ahora no hay donantes de ese tipo de sangre y ese punto/)).toBeDefined();
    expect(button('Lanzar campaña')).toBeNull();
    expect(button('Actualizar el conteo')).not.toBeNull();
  });

  it('asks for the count again once, however many times the button is pressed', async () => {
    const { log } = open(CAMPAIGN_READY_EMPTY.id, 'administrator', { audience: 6, countAfterReads: Infinity });
    await heading('AB- · Punto Sur Quitumbe');

    press('Actualizar el conteo');
    press('Actualizar el conteo');

    await waitFor(() => expect(term('Personas a invitar')).toBe('Contando donantes…'));
    expect(writes(log())).toEqual([`POST /${CAMPAIGN_READY_EMPTY.id}/audience`]);
    expect(within(screen.getByRole('status')).getByText('Contando donantes…')).toBeDefined();
    // While it counts there is nothing to ask again.
    expect(button('Actualizar el conteo')).toBeNull();
  });

  it('explains a count that the service refused', async () => {
    open(CAMPAIGN_READY.id, 'recruitment', { intercept: ({ method }) => (method === 'POST' ? gateway(503) : undefined) });
    await heading('O- · Cruz Roja Quito');

    press('Actualizar el conteo');

    expect(await screen.findByText('El servicio no está disponible.')).toBeDefined();
    expect(term('Personas a invitar')).toBe('Hasta 128 personas');
  });
});

describe('StaffCampaignDetail: the launch', () => {
  it('asks for a confirmation with the number of people and the exact message, and sends nothing before it', async () => {
    const { log } = open(CAMPAIGN_READY.id);
    await heading('O- · Cruz Roja Quito');
    await screen.findByRole('group', { name: 'Mensaje que recibirán' });

    press('Lanzar campaña');

    const box = await dialog();
    expect(within(box).getByRole('heading', { name: 'Lanzar campaña: O- · Cruz Roja Quito' })).toBeDefined();
    expect(within(box).getByText('Se invitará hasta a 128 personas. El número se vuelve a contar al lanzar y puede ser menor. Estará abierta 14 días.')).toBeDefined();
    expect(within(box).getByText(TEMPLATE.subject)).toBeDefined();
    expect(within(box).getByText(TEMPLATE.body)).toBeDefined();
    expect(writes(log())).toEqual([]);

    fireEvent.click(within(box).getByRole('button', { name: 'Volver' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(writes(log())).toEqual([]);
  });

  it('launches once with the version it read, however many times the button is pressed', async () => {
    const { log, calls } = open(CAMPAIGN_READY.id);
    await heading('O- · Cruz Roja Quito');
    await screen.findByRole('group', { name: 'Mensaje que recibirán' });
    press('Lanzar campaña');
    const send = within(await dialog()).getByRole('button', { name: 'Lanzar campaña' });

    fireEvent.click(send);
    fireEvent.click(send);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(writes(log())).toEqual([`POST /${CAMPAIGN_READY.id}/launch`]);
    expect(calls.find(({ method }) => method === 'POST')).toMatchObject({ ifMatch: '"2"', body: undefined });
    expect(within(screen.getByRole('status')).getByText('Campaña lanzada. Las invitaciones salen en segundo plano.')).toBeDefined();
    expect(screen.getAllByText('En curso').length).toBeGreaterThan(0);
    expect(term('Se cierra sola')).toContain('7 de enero de 2027');
    expect(button('Lanzar campaña')).toBeNull();
    // Launched: now its results are read.
    await screen.findByRole('table', { name: 'Resultados de la campaña' });
  });

  it('reads the campaign again and says so when somebody changed it first (412)', async () => {
    const backend = open(CAMPAIGN_READY.id);
    await heading('O- · Cruz Roja Quito');
    await screen.findByRole('group', { name: 'Mensaje que recibirán' });
    backend.touch(CAMPAIGN_READY.id);
    press('Lanzar campaña');

    await confirm('Lanzar campaña');

    expect(await screen.findByText('La campaña cambió, se recargó.')).toBeDefined();
    expect(screen.getByText('Revisa cómo quedó y repite la acción si aún la quieres.')).toBeDefined();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(backend.log().filter((line) => line === `GET /${CAMPAIGN_READY.id}`)).toHaveLength(2);
    // The copy on screen is the new one: the next launch goes with its version and is taken.
    press('Lanzar campaña');
    await confirm('Lanzar campaña');
    await waitFor(() => expect(backend.calls.at(-1)).toMatchObject({ method: 'POST', ifMatch: '"3"' }));
    expect(await screen.findByText('Campaña lanzada. Las invitaciones salen en segundo plano.')).toBeDefined();
  });

  it('reads again too when the campaign was launched from another tab (409), without showing the statuses in English', async () => {
    const refused = { ...CAMPAIGN_PROBLEMS.transition, detail: 'La campaña no puede pasar de CANCELLED a ACTIVE.', from: 'CANCELLED', to: 'ACTIVE' };
    const backend = open(CAMPAIGN_READY.id, 'recruitment', { intercept: ({ method }) => (method === 'POST' ? problem(refused) : undefined) });
    await heading('O- · Cruz Roja Quito');
    await screen.findByRole('group', { name: 'Mensaje que recibirán' });
    press('Lanzar campaña');
    const box = await dialog();
    backend.handle({ method: 'POST', path: `/api/v1/campaigns/${CAMPAIGN_READY.id}/cancel`, query: new URLSearchParams(), ifMatch: '"2"' }, ['administrator']);

    fireEvent.click(within(box).getByRole('button', { name: 'Lanzar campaña' }));

    expect(await screen.findByText('La campaña cambió, se recargó.')).toBeDefined();
    expect(document.body.textContent).not.toMatch(/READY|CANCELLED|ACTIVE/);
    await waitFor(() => expect(screen.getAllByText('Cancelada').length).toBeGreaterThan(0));
    expect(button('Lanzar campaña')).toBeNull();
  });

  it('explains in the dialog a launch nobody would receive, and keeps it open', async () => {
    open(CAMPAIGN_READY.id, 'recruitment', { intercept: ({ method }) => (method === 'POST' ? problem(CAMPAIGN_PROBLEMS.withoutRecipients) : undefined) });
    await heading('O- · Cruz Roja Quito');
    await screen.findByRole('group', { name: 'Mensaje que recibirán' });
    press('Lanzar campaña');

    await confirm('Lanzar campaña');

    const box = await dialog();
    expect(await within(box).findByText('Campaña sin destinatarios')).toBeDefined();
    expect(within(box).getByText('Por ahora no hay donantes a quienes invitar con esta campaña.')).toBeDefined();
  });

  it.each([
    [401, 'Tu sesión expiró.', 'Ingresar de nuevo'],
    [403, 'Sin permiso', null],
    [429, 'Demasiadas solicitudes en poco tiempo.', 'Lanzar campaña'],
    [503, 'El servicio no está disponible.', 'Lanzar campaña'],
  ])('explains a %i of the launch in the dialog', async (status, title, offered) => {
    const { auth } = open(CAMPAIGN_READY.id, 'recruitment', { intercept: ({ method }) => (method === 'POST' ? gateway(status, status === 429 ? { 'Retry-After': '0' } : {}) : undefined) });
    await heading('O- · Cruz Roja Quito');
    await screen.findByRole('group', { name: 'Mensaje que recibirán' });
    press('Lanzar campaña');

    await confirm('Lanzar campaña');

    const box = await dialog();
    expect(await within(box).findByText(title)).toBeDefined();
    for (const name of ['Ingresar de nuevo', 'Lanzar campaña']) expect(within(box).queryByRole('button', { name }) !== null, name).toBe(name === offered);
    if (status === 401) {
      fireEvent.click(within(box).getByRole('button', { name: 'Ingresar de nuevo' }));
      expect(auth.login).toHaveBeenCalledWith(`/staff/campaigns/${CAMPAIGN_READY.id}`);
    }
  });

  it('says that it does not know whether a launch without an answer was taken, and reads the campaign again', async () => {
    const backend = open(CAMPAIGN_READY.id, 'recruitment', { intercept: ({ method }) => (method === 'POST' ? gateway(504) : undefined) });
    await heading('O- · Cruz Roja Quito');
    await screen.findByRole('group', { name: 'Mensaje que recibirán' });
    press('Lanzar campaña');

    await confirm('Lanzar campaña');

    expect(await screen.findByText('No sabemos si el cambio se guardó.')).toBeDefined();
    await waitFor(() => expect(backend.log().filter((line) => line === `GET /${CAMPAIGN_READY.id}`)).toHaveLength(2));
  });

  it('closes by itself when nobody was left at the launch, and explains that it is not an error', async () => {
    const backend = open(CAMPAIGN_READY.id);
    backend.leaveNobody();
    await heading('O- · Cruz Roja Quito');
    await screen.findByRole('group', { name: 'Mensaje que recibirán' });
    press('Lanzar campaña');
    await confirm('Lanzar campaña');
    await screen.findByText('Campaña lanzada. Las invitaciones salen en segundo plano.');

    press('Actualizar');

    expect(await screen.findByText('Cerrada sin invitaciones')).toBeDefined();
    expect(screen.getByText(/No es un error\.$/)).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('StaffCampaignDetail: cancel and close', () => {
  it('cancels a campaign after a confirmation, with its version', async () => {
    const { log, calls } = open(CAMPAIGN_ACTIVE.id, 'administrator');
    await heading('O+ · Todos los puntos');

    press('Cancelar campaña');
    const box = await dialog();
    expect(within(box).getByText('Las invitaciones que aún no salieron se detienen; las que ya se enviaron quedan enviadas. No se puede deshacer.')).toBeDefined();
    expect(writes(log())).toEqual([]);
    fireEvent.click(within(box).getByRole('button', { name: 'Cancelar campaña' }));

    await waitFor(() => expect(screen.getAllByText('Cancelada').length).toBeGreaterThan(0));
    expect(writes(log())).toEqual([`POST /${CAMPAIGN_ACTIVE.id}/cancel`]);
    expect(calls.find(({ method }) => method === 'POST')).toMatchObject({ ifMatch: '"3"' });
    expect(within(screen.getByRole('status')).getByText('Campaña cancelada.')).toBeDefined();
    for (const name of ['Cancelar campaña', 'Cerrar campaña']) expect(button(name)).toBeNull();
  });

  it('closes an active campaign after a confirmation', async () => {
    const { log } = open(CAMPAIGN_ACTIVE.id);
    await heading('O+ · Todos los puntos');

    press('Cerrar campaña');
    expect(within(await dialog()).getByText('Las citas que se reserven desde ahora no se contarán en los resultados. No se puede deshacer.')).toBeDefined();
    await confirm('Cerrar campaña');

    expect(await screen.findByText('Cerrada por el personal')).toBeDefined();
    expect(writes(log())).toEqual([`POST /${CAMPAIGN_ACTIVE.id}/close`]);
    expect(within(screen.getByRole('status')).getByText('Campaña cerrada.')).toBeDefined();
  });

  it('offers a draft only what it admits', async () => {
    open(CAMPAIGN_DRAFT.id, 'recruitment', { countAfterReads: Infinity });
    await heading('A+ · Cruz Roja Quito');

    expect(['Lanzar campaña', 'Actualizar el conteo', 'Cancelar campaña', 'Cerrar campaña'].filter((name) => button(name) !== null)).toEqual(['Cancelar campaña']);
  });
});

describe('StaffCampaignDetail: why it closed and what it achieved', () => {
  it.each([
    [CAMPAIGN_CLOSED_MANUAL, 'A- · Cruz Roja Quito', 'Cerrada por el personal', 'Alguien del equipo la cerró antes de que se cumpliera su plazo.'],
    [CAMPAIGN_CLOSED_EXPIRED, 'B+ · Punto Sur Quitumbe', 'Cerrada al cumplirse su plazo', 'Pasaron los días que debía estar abierta.'],
    [CAMPAIGN_CLOSED_NO_RECIPIENTS, 'AB+ · Todos los puntos', 'Cerrada sin invitaciones', /No es un error\.$/],
  ])('says why a closed campaign is closed (%#)', async (campaign, name, title, detail) => {
    open(campaign.id);
    await heading(name);

    expect(screen.getByText(title)).toBeDefined();
    expect(screen.getByText(detail)).toBeDefined();
    // An explanation, not an error: nothing is announced as an alert.
    expect(screen.queryByRole('alert')).toBeNull();
    expect(['Lanzar campaña', 'Actualizar el conteo', 'Cancelar campaña', 'Cerrar campaña'].filter((offered) => button(offered) !== null)).toEqual([]);
  });

  it('shows the results with figure and words, and says them in one sentence', async () => {
    const { log } = open(CAMPAIGN_ACTIVE.id);
    await heading('O+ · Todos los puntos');

    const table = await screen.findByRole('table', { name: 'Resultados de la campaña' });
    const rows = within(table).getAllByRole('row').slice(1).map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));
    expect(rows).toEqual([
      ['Personas a invitar', '86'], ['Invitaciones enviadas', '64'], ['Invitaciones por enviar', '20'], ['Invitaciones no enviadas', '2'], ['Citas reservadas', '12'], ['Donaciones', '3'],
    ]);
    expect(screen.getByText('De 64 personas invitadas, 12 reservaron una cita y 3 donaron.')).toBeDefined();
    expect(log()).toContain(`GET /${CAMPAIGN_ACTIVE.id}/results`);
  });

  it('shows «Menos de 5» to the auditor as it came, and never a number in its place', async () => {
    open(CAMPAIGN_CLOSED_MANUAL.id, 'auditor');
    await heading('A- · Cruz Roja Quito');

    const table = await screen.findByRole('table', { name: 'Resultados de la campaña' });
    expect(within(table).getAllByText('Menos de 5')).toHaveLength(2);
    expect(screen.getByText('De 28 personas invitadas, 9 reservaron una cita y menos de 5 donaron.')).toBeDefined();
    expect(screen.getByText('Un total de 1 a 4 personas se muestra como «Menos de 5» para no señalar a nadie.')).toBeDefined();
  });

  it('keeps the campaign on screen when its results cannot be read', async () => {
    open(CAMPAIGN_ACTIVE.id, 'recruitment', { intercept: ({ path }) => (path.endsWith('/results') ? gateway(403) : undefined) });
    await heading('O+ · Todos los puntos');

    expect(await screen.findByText('No pudimos cargar los resultados')).toBeDefined();
    expect(term('Personas a invitar')).toBe('Hasta 86 personas');
  });
});

describe('StaffCampaignDetail: who may do what', () => {
  it.each<[Role, boolean]>([
    ['recruitment', true],
    ['administrator', true],
    ['auditor', false],
  ])('as %s the launch is offered: %s', async (role, offered) => {
    open(CAMPAIGN_READY.id, role);
    await heading('O- · Cruz Roja Quito');
    await screen.findByRole('group', { name: 'Mensaje que recibirán' });

    for (const name of ['Lanzar campaña', 'Actualizar el conteo', 'Cancelar campaña']) expect(button(name) !== null, name).toBe(offered);
    expect(screen.queryByText('Tu rol solo permite consultar las campañas.') !== null).toBe(!offered);
  });

  it.each<[Role]>([['logistics'], ['hospital'], ['donor']])('as %s the service refuses and nothing of the campaign is shown', async (role) => {
    open(CAMPAIGN_READY.id, role);

    expect(await screen.findByText('No pudimos cargar la campaña')).toBeDefined();
    expect(screen.getByText('Sin permiso. Tu cuenta no tiene permiso para esta acción.')).toBeDefined();
    expect(screen.queryByText('Hasta 128 personas')).toBeNull();
  });

  it.each([
    [401, 'Ingresar de nuevo', 'Tu sesión expiró. Vuelve a ingresar para continuar.'],
    [404, null, 'No encontramos esa campaña. Puede que el enlace esté incompleto.'],
    [429, null, 'Podrás reintentar en 42 s.'],
    [503, 'Reintentar', 'El servicio no está disponible. No se hizo ningún cambio. Inténtalo de nuevo.'],
  ])('explains a %i of the read', async (status, offered, text) => {
    open(CAMPAIGN_READY.id, 'recruitment', { intercept: ({ path }) => (path.endsWith(CAMPAIGN_READY.id) ? gateway(status, status === 429 ? { 'Retry-After': '42' } : {}) : undefined) });

    expect(await screen.findByText('No pudimos cargar la campaña')).toBeDefined();
    expect(screen.getByText(text)).toBeDefined();
    for (const name of ['Ingresar de nuevo', 'Reintentar']) expect(button(name) !== null, name).toBe(name === offered);
  });

  it('says with the words of the service that a campaign does not exist', async () => {
    open('c1000000-0000-4000-8000-000000000999');

    expect(await screen.findByText('Campaña no encontrada. No encontramos esa campaña.')).toBeDefined();
  });
});
