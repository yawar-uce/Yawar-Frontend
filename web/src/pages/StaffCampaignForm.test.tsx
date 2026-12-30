import type { Role } from '@yawar/shared';
import { POINT_FIXED, POINT_SECOND_PAGE } from '@yawar/shared/testing';
import { CAMPAIGN_PROBLEMS, CAMPAIGN_READY, CAMPAIGNS_NOW, TEMPLATES } from '@yawar/shared/testing/campaigns';
import { createCampaignsBackend, type CampaignCall, type ServeCampaigns } from '@yawar/shared/testing/campaignsBackend';
import { gateway } from '@yawar/shared/testing/inventoryBackend';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pointCatalog } from './campaigns/campaignsHarness';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffCampaignForm } from './StaffCampaignForm';

const PATH = '/staff/campaigns/new';
const [TEMPLATE] = TEMPLATES;
const SECOND = { id: 'REMINDER', version: 2, name: 'Recordatorio', subject: 'Te esperamos para donar', body: 'Hola. Hace tiempo que no donas. Si puedes, reserva tu cita. Gracias.' };
const problem = (body: { status: number }, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status: body.status, headers: { 'Content-Type': 'application/problem+json', ...headers } });
type Serve = Partial<ServeCampaigns> & { pointsDown?: boolean };

function open(role: Role = 'recruitment', { pointsDown = false, ...serve }: Serve = {}) {
  const points = pointCatalog([POINT_FIXED, POINT_SECOND_PAGE], pointsDown);
  const backend = createCampaignsBackend({ roles: [role], next: points.next, ...serve });
  const routes = [
    { path: PATH, element: <StaffCampaignForm /> },
    { path: '/staff/campaigns/:id', element: <p>Detalle abierto</p> },
  ];
  return { ...backend, ...renderScreens(routes, PATH, backend.fetch, [role]) };
}
const field = (name: string) => screen.findByLabelText(new RegExp(`^${name}`));
const choose = async (name: string, value: string) => fireEvent.change(await field(name), { target: { value } });
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Crear campaña' }));
const posts = (calls: readonly CampaignCall[]) => calls.filter(({ method }) => method === 'POST');
/** The form with a blood type chosen and its one message read: ready to send. */
async function ready(role: Role = 'recruitment', serve: Serve = {}) {
  const opened = open(role, serve);
  await choose('Tipo de sangre', 'A_NEG');
  await screen.findByRole('group', { name: 'Mensaje que recibirán' });
  return opened;
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(CAMPAIGNS_NOW));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('StaffCampaignForm', () => {
  it('asks for the blood type, the point, the message and the days, and nothing to write freely', async () => {
    open();

    expect(screen.getByRole('heading', { level: 1, name: 'Nueva campaña' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Volver a las campañas' }).getAttribute('href')).toBe('/staff/campaigns');
    expect(((await field('Tipo de sangre')) as HTMLSelectElement).value).toBe('');
    const point = (await field('Punto de donación')) as HTMLSelectElement;
    await within(point).findByRole('option', { name: 'Punto Sur Quitumbe' });
    expect([...point.options].map((option) => option.text)).toEqual(['Todos los puntos', 'Cruz Roja Quito', 'Punto Sur Quitumbe']);
    expect(point.value).toBe('');
    expect(((await field('Días que estará abierta')) as HTMLInputElement).value).toBe('14');
    expect(screen.getByText('De 1 a 60. Se cuentan desde el día en que la lances.')).toBeDefined();
    // The only thing a person types is a number of days.
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('shows the only message chosen, exactly as it will arrive', async () => {
    open();

    const message = await screen.findByRole('group', { name: 'Mensaje que recibirán' });
    expect(((await field('Plantilla del mensaje')) as HTMLSelectElement).value).toBe(TEMPLATE.id);
    expect(within(message).getByText(TEMPLATE.subject)).toBeDefined();
    expect(within(message).getByText(TEMPLATE.body)).toBeDefined();
    expect(screen.getByText('El texto es fijo: no se puede escribir otro.')).toBeDefined();
  });

  it('makes the person choose when there are several messages, and shows the one chosen', async () => {
    const { calls } = open('recruitment', { templates: [...TEMPLATES, SECOND] });
    await choose('Tipo de sangre', 'O_NEG');
    await within(await field('Plantilla del mensaje')).findByRole('option', { name: 'Recordatorio' });
    expect(((await field('Plantilla del mensaje')) as HTMLSelectElement).value).toBe('');
    expect(screen.queryByRole('group', { name: 'Mensaje que recibirán' })).toBeNull();

    send();
    expect(await screen.findByText('Elige el mensaje.')).toBeDefined();
    expect(posts(calls)).toHaveLength(0);

    await choose('Plantilla del mensaje', SECOND.id);
    const message = await screen.findByRole('group', { name: 'Mensaje que recibirán' });
    expect(within(message).getByText(SECOND.subject)).toBeDefined();
    expect(within(message).getByText(SECOND.body)).toBeDefined();
    send();
    await screen.findByText('Detalle abierto');
    expect(posts(calls)[0]).toMatchObject({ body: { templateId: 'REMINDER' } });
  });

  it('creates the campaign for all the points with an Idempotency-Key, and opens it', async () => {
    const { calls, log } = await ready();

    send();

    expect(await screen.findByText('Detalle abierto')).toBeDefined();
    const [post] = posts(calls);
    expect(post.body).toEqual({ bloodType: 'A_NEG', pointId: null, templateId: 'URGENT_NEED', durationDays: 14 });
    expect(post.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(log().filter((line) => line.startsWith('POST'))).toEqual(['POST ']);
    expect(screen.getByText(/^Dirección: \/staff\/campaigns\/c1000000-/)).toBeDefined();
  });

  it('creates it for one point and the days written', async () => {
    const { calls } = await ready();
    await within(await field('Punto de donación')).findByRole('option', { name: 'Punto Sur Quitumbe' });
    await choose('Punto de donación', POINT_SECOND_PAGE.id);
    await choose('Días que estará abierta', ' 30 ');

    send();

    await screen.findByText('Detalle abierto');
    expect(posts(calls)[0].body).toEqual({ bloodType: 'A_NEG', pointId: POINT_SECOND_PAGE.id, templateId: 'URGENT_NEED', durationDays: 30 });
  });

  it('sends once, however many times the button is pressed', async () => {
    const { calls } = await ready();

    send();
    send();

    await screen.findByText('Detalle abierto');
    expect(posts(calls)).toHaveLength(1);
  });

  it('asks for the blood type before sending anything', async () => {
    const { calls } = open();
    await screen.findByRole('group', { name: 'Mensaje que recibirán' });

    send();

    expect(await screen.findByText('Elige el tipo de sangre.')).toBeDefined();
    expect(posts(calls)).toHaveLength(0);
  });

  it.each([['0'], ['61'], ['7,5'], ['dos'], ['']])('does not send «%s» days', async (days) => {
    const { calls } = await ready();
    await choose('Días que estará abierta', days);

    send();

    expect(await screen.findByText('Escribe un número entero de 1 a 60.')).toBeDefined();
    expect(posts(calls)).toHaveLength(0);
  });

  it('still creates for all the points when the points cannot be read, and says so', async () => {
    const { calls } = await ready('administrator', { pointsDown: true });

    expect(await screen.findByText('No pudimos leer los puntos de donación. Puedes crear la campaña para todos los puntos.', {}, { timeout: 4000 })).toBeDefined();
    send();

    await screen.findByText('Detalle abierto');
    expect(posts(calls)[0].body).toMatchObject({ pointId: null });
  });

  it('cannot create without the messages, and offers to read them again', async () => {
    let down = true;
    open('recruitment', { intercept: ({ path }) => (down && path.endsWith('/templates') ? gateway(404) : undefined) });

    expect(await screen.findByText('No pudimos cargar los mensajes')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Crear campaña' })).toBeNull();

    down = false;
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    expect(await screen.findByRole('button', { name: 'Crear campaña' })).toBeDefined();
  });

  it('points to the campaign that is already open for that blood type and point (409)', async () => {
    const { calls } = open();
    await choose('Tipo de sangre', CAMPAIGN_READY.bloodType);
    await within(await field('Punto de donación')).findByRole('option', { name: 'Cruz Roja Quito' });
    await choose('Punto de donación', POINT_FIXED.id);
    await screen.findByRole('group', { name: 'Mensaje que recibirán' });

    send();

    expect(await screen.findByText('Ya hay una campaña abierta')).toBeDefined();
    expect(screen.getByText('Ya existe una campaña abierta para ese tipo de sangre y ese punto.')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Ver la campaña abierta' }).getAttribute('href')).toBe(`/staff/campaigns/${CAMPAIGN_READY.id}`);
    expect(posts(calls)).toHaveLength(1);
    // The form stays, to choose another blood type or point.
    expect(screen.getByRole('button', { name: 'Crear campaña' })).toBeDefined();
  });

  it('marks the field the service rejected (400)', async () => {
    await ready('recruitment', { intercept: ({ method }) => (method === 'POST' ? problem(CAMPAIGN_PROBLEMS.invalidRequest) : undefined) });

    send();

    expect(await screen.findByText('Datos no válidos')).toBeDefined();
    const days = (await field('Días que estará abierta')) as HTMLInputElement;
    expect(days.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getAllByText('Revisa los datos enviados.').length).toBeGreaterThan(0);
  });

  it.each([
    [401, 'Tu sesión expiró.', 'Ingresar de nuevo'],
    [403, 'Sin permiso', null],
    [429, 'Demasiadas solicitudes en poco tiempo.', 'Crear campaña'],
    [503, 'El servicio no está disponible.', 'Crear campaña'],
  ])('explains a %i of the creation', async (status, title, offered) => {
    const { auth } = await ready('recruitment', { intercept: ({ method }) => (method === 'POST' ? gateway(status, status === 429 ? { 'Retry-After': '0' } : {}) : undefined) });

    send();

    expect(await screen.findByText(title)).toBeDefined();
    for (const name of ['Ingresar de nuevo', 'Crear campaña']) expect(screen.queryByRole('button', { name }) !== null, name).toBe(name === offered);
    if (status === 401) {
      fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));
      expect(auth.login).toHaveBeenCalledWith(PATH);
    }
  });

  it('waits the time a 429 asks before offering to send again', async () => {
    await ready('recruitment', { intercept: ({ method }) => (method === 'POST' ? gateway(429, { 'Retry-After': '30' }) : undefined) });

    send();

    const button = await screen.findByRole('button', { name: /^Reintentar en \d+ s$/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it('repeats a creation without an answer with the same key, and a changed one with another', async () => {
    let lost = true;
    const { calls } = await ready('recruitment', { intercept: ({ method }) => (method === 'POST' && lost ? gateway(504) : undefined) });

    send();
    expect(await screen.findByText('No sabemos si la campaña se creó.')).toBeDefined();
    expect(screen.getByText('Si la envías de nuevo sin cambios, no se duplicará.')).toBeDefined();
    send();
    await waitFor(() => expect(posts(calls)).toHaveLength(2));
    await choose('Días que estará abierta', '21');
    lost = false;
    send();
    await screen.findByText('Detalle abierto');

    const keys = posts(calls).map(({ idempotencyKey }) => idempotencyKey);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it.each<[Role]>([['auditor'], ['logistics'], ['hospital'], ['donor']])('as %s there is no form and nothing is asked', async (role) => {
    const { calls } = open(role);

    expect(await screen.findByText('Tu rol solo permite consultar las campañas.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Crear campaña' })).toBeNull();
    expect(screen.queryByLabelText(/^Tipo de sangre/)).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('as administrator the form is offered', async () => {
    open('administrator');

    expect(await screen.findByRole('button', { name: 'Crear campaña' })).toBeDefined();
  });
});
