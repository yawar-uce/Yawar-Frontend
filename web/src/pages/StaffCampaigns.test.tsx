import type { Role } from '@yawar/shared';
import { POINT_FIXED, POINT_SECOND_PAGE } from '@yawar/shared/testing';
import {
  CAMPAIGN_ACTIVE, CAMPAIGN_CANCELLED, CAMPAIGN_DRAFT, CAMPAIGN_READY, CAMPAIGN_READY_DEMO, CAMPAIGN_READY_EMPTY, CAMPAIGNS,
} from '@yawar/shared/testing/campaigns';
import { createCampaignsBackend, type ServeCampaigns } from '@yawar/shared/testing/campaignsBackend';
import { gateway } from '@yawar/shared/testing/inventoryBackend';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pointCatalog } from './campaigns/campaignsHarness';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffCampaigns } from './StaffCampaigns';

const PATH = '/staff/campaigns';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** `pointsDown`: the catalog of points does not answer. */
type Serve = Partial<ServeCampaigns> & { pointsDown?: boolean };
/** A read that fails without a Retry-After is repeated once, a second later: its error takes that long to show. */
const AFTER_THE_REPEAT = { timeout: 4000 };

function open(role: Role = 'recruitment', { pointsDown = false, ...serve }: Serve = {}, entry = PATH) {
  const points = pointCatalog([POINT_FIXED, POINT_SECOND_PAGE], pointsDown);
  const backend = createCampaignsBackend({ roles: [role], next: points.next, ...serve });
  return { ...backend, pointReads: points.reads, ...renderScreens([{ path: PATH, element: <StaffCampaigns /> }], entry, backend.fetch, [role]) };
}
const ready = (text = 'Mostrando 1–9 de 9 campañas') => screen.findByText(text);
const names = () => screen.getAllByRole('link', { name: / · / }).map((link) => link.textContent);
const rowOf = (name: string) => screen.getByRole('link', { name }).closest('tr')!;
const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const address = () => screen.getByText(/^Dirección: /).textContent;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('StaffCampaigns', () => {
  it('lists the campaigns, the newest first, with the blood type and the point of each', async () => {
    const { log, pointReads } = open();

    await ready();
    expect(screen.getByRole('heading', { level: 1, name: 'Campañas de donación' })).toBeDefined();
    expect(screen.getByRole('table', { name: 'Campañas de donación' })).toBeDefined();
    await waitFor(() => expect(names().slice(0, 5)).toEqual(['A+ · Cruz Roja Quito', 'O- · Cruz Roja Quito', 'AB- · Punto Sur Quitumbe', 'B- · Todos los puntos', 'O+ · Todos los puntos']));
    expect(screen.getByRole('link', { name: 'O- · Cruz Roja Quito' }).getAttribute('href')).toBe(`${PATH}/${CAMPAIGN_READY.id}`);
    expect(log()).toEqual(['GET ?page=0&size=20']);
    // The names of the points come from the public catalog of ms-appointments, read once.
    expect(pointReads).toHaveLength(1);
  });

  it('says the status, where each campaign came from and how many people it could invite', async () => {
    open();
    await ready();
    await screen.findByRole('link', { name: 'O- · Cruz Roja Quito' });

    const cells = (name: string) => within(rowOf(name)).getAllByRole('cell').map((cell) => cell.textContent);
    expect(cells('A+ · Cruz Roja Quito')).toEqual(['Borrador', 'Creada por el personal', 'Contando donantes…', expect.stringContaining('24 de diciembre de 2026')]);
    expect(cells('O- · Cruz Roja Quito').slice(0, 3)).toEqual(['Lista para lanzar', 'Stock crítico en Cruz Roja Quito', 'Hasta 128 personas']);
    expect(cells('AB- · Punto Sur Quitumbe').slice(0, 3)).toEqual(['Lista para lanzar', 'Creada por el personal', 'Nadie a quien invitar por ahora']);
    expect(cells('O+ · Todos los puntos').slice(0, 3)).toEqual(['En curso', 'Escasez prevista para la semana del 4 de enero de 2027', 'Hasta 86 personas']);
    expect(cells('AB+ · Todos los puntos')[0]).toBe('Cerrada');
    expect(cells('O- · Punto no disponible')[0]).toBe('Cancelada');
  });

  it('labels the campaign born from fictitious data, and only that one', async () => {
    open();
    await ready();

    expect(screen.getAllByText('Datos ficticios')).toHaveLength(1);
    expect(within(rowOf('B- · Todos los puntos')).getByText('Datos ficticios')).toBeDefined();
    expect(rowOf('B- · Todos los puntos').textContent).toContain('Escasez prevista para la semana del 18 de enero de 2027');
  });

  it('never shows an id: a campaign is its blood type and its point, a point is its name', async () => {
    open();
    await ready();
    await screen.findByRole('link', { name: 'O- · Punto no disponible' });

    expect(document.body.textContent).not.toMatch(UUID);
    expect(document.body.textContent).not.toContain(CAMPAIGN_CANCELLED.pointId);
  });

  it.each<[Role, boolean]>([
    ['recruitment', false],
    ['administrator', false],
    ['auditor', true],
  ])('as %s it lists the campaigns, and says so when the role only reads', async (role, readOnly) => {
    open(role);

    await ready();
    expect(screen.queryByText('Tu rol solo permite consultar las campañas.') !== null).toBe(readOnly);
  });

  it.each<[Role]>([['logistics'], ['hospital'], ['donor']])('as %s the service refuses and the screen says why, without a retry', async (role) => {
    const { log } = open(role);

    expect(await screen.findByText('No pudimos cargar las campañas')).toBeDefined();
    expect(screen.getByText('Sin permiso. Tu cuenta no tiene permiso para esta acción.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect(log()).toEqual(['GET ?page=0&size=20']);
  });

  it('filters by status, blood type and point through the service, and keeps the filters in the address', async () => {
    const { log } = open();
    await ready();

    set('Estado', 'READY');
    await ready('Mostrando 1–3 de 3 campañas');
    expect(address()).toBe(`Dirección: ${PATH}?estado=READY`);
    expect(log().at(-1)).toBe('GET ?status=READY&page=0&size=20');

    set('Tipo de sangre', 'AB_NEG');
    await ready('Mostrando 1–1 de 1 campaña');
    expect(address()).toBe(`Dirección: ${PATH}?estado=READY&tipo=AB_NEG`);

    set('Tipo de sangre', '');
    await ready('Mostrando 1–3 de 3 campañas');
    await screen.findByRole('option', { name: 'Punto Sur Quitumbe' });
    set('Punto', POINT_SECOND_PAGE.id);
    await ready('Mostrando 1–1 de 1 campaña');
    expect(log().at(-1)).toBe(`GET ?status=READY&pointId=${POINT_SECOND_PAGE.id}&page=0&size=20`);
    expect(names()).toEqual(['AB- · Punto Sur Quitumbe']);
  });

  it('opens on the filters of the address and ignores the ones that do not exist', async () => {
    const { log } = open('auditor', {}, `${PATH}?estado=PAUSADA&tipo=O_NEG&punto=x`);

    await ready('Mostrando 1–2 de 2 campañas');
    expect(log()).toEqual(['GET ?bloodType=O_NEG&page=0&size=20']);
    expect((screen.getByLabelText('Tipo de sangre') as HTMLSelectElement).value).toBe('O_NEG');
    expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('');
  });

  it('turns the pages without losing the filters, and a new filter goes back to the first page', async () => {
    const campaigns = Array.from({ length: 21 }, (_, index) => ({ ...CAMPAIGN_ACTIVE, id: `c1000000-0000-4000-8000-0000000002${String(index).padStart(2, '0')}` }));
    const { log } = open('recruitment', { campaigns }, `${PATH}?tipo=O_POS`);
    await ready('Mostrando 1–20 de 21 campañas');

    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));

    await ready('Mostrando 21–21 de 21 campañas');
    expect(address()).toBe(`Dirección: ${PATH}?tipo=O_POS&pagina=2`);
    expect(log().at(-1)).toBe('GET ?bloodType=O_POS&page=1&size=20');

    set('Estado', 'ACTIVE');
    await ready('Mostrando 1–20 de 21 campañas');
    expect(address()).toBe(`Dirección: ${PATH}?tipo=O_POS&estado=ACTIVE`);
  });

  it('is a list of cards on a narrow screen, with the same words', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    open();

    const list = await screen.findByRole('list', { name: 'Campañas de donación' });
    expect(screen.queryByRole('table')).toBeNull();
    const cards = within(list).getAllByRole('listitem');
    expect(cards).toHaveLength(9);
    await within(cards[3]).findByRole('link', { name: 'B- · Todos los puntos' });
    for (const text of ['Lista para lanzar', 'Datos ficticios', 'Escasez prevista para la semana del 18 de enero de 2027', 'Hasta 40 personas']) expect(cards[3].textContent, text).toContain(text);
  });

  it('says so when there is no campaign, and when none matches the filters', async () => {
    open('recruitment', { campaigns: [] });
    expect(await screen.findByText('No hay campañas')).toBeDefined();
    expect(screen.getByText('Las campañas aparecen aquí cuando el personal crea una o cuando hay una escasez real o prevista.')).toBeDefined();
    cleanup();

    open('recruitment', {}, `${PATH}?estado=ACTIVE&tipo=A_POS`);
    expect(await screen.findByText('No hay campañas')).toBeDefined();
    expect(screen.getByText('Ninguna campaña coincide con los filtros elegidos.')).toBeDefined();
  });

  it('reads again on «Actualizar», the campaigns and nothing else', async () => {
    const { log, pointReads } = open();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));

    await waitFor(() => expect(log()).toEqual(['GET ?page=0&size=20', 'GET ?page=0&size=20']));
    expect(pointReads).toHaveLength(1);
  });

  it('still lists the campaigns when the catalog of points does not answer', async () => {
    open('recruitment', { pointsDown: true });
    await ready();

    expect((await screen.findAllByRole('link', { name: 'O- · Punto no disponible' })).length).toBe(2);
    expect(screen.getByRole('link', { name: 'O+ · Todos los puntos' })).toBeDefined();
    expect(rowOf('O+ · Todos los puntos').textContent).toContain('Escasez prevista');
  });

  it.each([
    [401, 'Ingresar de nuevo', 'Tu sesión expiró. Vuelve a ingresar para continuar.'],
    [403, null, 'Sin permiso. Tu cuenta no tiene permiso para esta acción.'],
    [404, null, 'No encontramos esa campaña. Puede que el enlace esté incompleto.'],
    [429, null, 'Podrás reintentar en 42 s.'],
    [503, 'Reintentar', 'El servicio no está disponible. No se hizo ningún cambio. Inténtalo de nuevo.'],
  ])('explains a %i', async (status, button, text) => {
    open('recruitment', { intercept: () => gateway(status, status === 429 ? { 'Retry-After': '42' } : {}) });

    expect(await screen.findByText('No pudimos cargar las campañas')).toBeDefined();
    expect(screen.getByText(text)).toBeDefined();
    for (const name of ['Ingresar de nuevo', 'Reintentar']) expect(screen.queryByRole('button', { name }) !== null, name).toBe(name === button);
  });

  it('says that the service is down with its own words, and reads again when it is back', async () => {
    const backend = open();
    backend.down(1);

    expect(await screen.findByText('El servicio no está disponible. No se hizo ningún cambio. Inténtalo de nuevo.', {}, AFTER_THE_REPEAT)).toBeDefined();
    backend.down(0);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    await ready();
  });

  it('explains a network failure', async () => {
    open('recruitment', { intercept: () => Promise.reject(new TypeError('Failed to fetch')) });

    expect(await screen.findByText('No pudimos conectar con el servicio. Revisa tu conexión e inténtalo de nuevo.', {}, AFTER_THE_REPEAT)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeDefined();
  });

  it('shows a status or an origin of a newer service as it came', async () => {
    const odd = { ...CAMPAIGN_DRAFT, status: 'PAUSED', origin: 'PARTNER' } as unknown as typeof CAMPAIGN_DRAFT;
    open('recruitment', { campaigns: [odd, ...CAMPAIGNS.slice(1)], intercept: ({ method, path }) => (method === 'GET' && path === '/api/v1/campaigns' ? Response.json({ items: [odd, CAMPAIGN_READY_EMPTY, CAMPAIGN_READY_DEMO], page: 0, size: 20, totalItems: 3, totalPages: 1 }) : undefined) });
    await ready('Mostrando 1–3 de 3 campañas');
    await screen.findByRole('link', { name: 'A+ · Cruz Roja Quito' });

    expect(within(rowOf('A+ · Cruz Roja Quito')).getAllByRole('cell').slice(0, 2).map((cell) => cell.textContent)).toEqual(['PAUSED', 'PARTNER']);
  });
});

describe('StaffCampaigns: the way to a new campaign', () => {
  it.each<[Role, boolean]>([
    ['recruitment', true],
    ['administrator', true],
    ['auditor', false],
  ])('as %s the link to create one is offered: %s', async (role, offered) => {
    open(role);
    await screen.findByText('Mostrando 1–9 de 9 campañas');

    const link = screen.queryByRole('link', { name: 'Nueva campaña' });
    expect(link?.getAttribute('href') ?? null).toBe(offered ? '/staff/campaigns/new' : null);
  });
});
