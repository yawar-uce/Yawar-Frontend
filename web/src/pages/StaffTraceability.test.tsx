import type { Role } from '@yawar/shared';
import { CHAIN_DELIVERED, CHAIN_DISCARDED, CHAIN_INCOMPLETE, DONATION_ID, DONOR_ID, TRACE_CHAINS, TRACE_NOW, TRACE_REQUEST_ID } from '@yawar/shared/testing/traceability';
import { createTraceabilityBackend, type ServeTraceability } from '@yawar/shared/testing/traceabilityBackend';
import { gateway } from '@yawar/shared/testing/inventoryBackend';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Link } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffTraceability } from './StaffTraceability';

/** The link stands for whatever changes the address from outside the form, such as the back button. */
const screenWithLink = (
  <>
    <Link to={`/staff/traceability?donacion=${DONATION_ID}`}>Otra búsqueda</Link>
    <StaffTraceability />
  </>
);

function open(entry = '/staff/traceability', { roles = ['logistics'], ...serve }: Partial<ServeTraceability> & { roles?: readonly Role[] } = {}) {
  const backend = createTraceabilityBackend({ roles, ...serve });
  return { ...backend, ...renderScreens([{ path: '/staff/traceability', element: screenWithLink }], entry, backend.fetch, roles as readonly Role[]) };
}

const address = () => screen.getByText(/^Dirección: /).textContent;
const search = (by: string, id: string) => {
  fireEvent.change(screen.getByLabelText('Buscar por'), { target: { value: by } });
  fireEvent.change(screen.getByLabelText('Identificador'), { target: { value: id } });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
};
const wideScreen = (matches: boolean) => {
  window.matchMedia = vi.fn((query: string) => ({ matches, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(TRACE_NOW));
  wideScreen(true);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  // @ts-expect-error jsdom has no matchMedia: remove what a test installed
  delete window.matchMedia;
});

describe('StaffTraceability', () => {
  it('lists the units with the latest event first, each one with a link to its chain', async () => {
    const { log } = open();
    expect(screen.getByRole('heading', { level: 1, name: 'Trazabilidad de unidades' })).toBeDefined();
    expect(screen.getByText('Buscando unidades…')).toBeDefined();
    await screen.findByText('Mostrando 1–3 de 3 unidades');

    expect(log()).toEqual(['/units?page=0&size=20']);
    const links = screen.getAllByRole('rowheader').map((cell) => within(cell).getByRole('link').getAttribute('href'));
    expect(links).toEqual(TRACE_CHAINS.map(({ unitId }) => `/staff/traceability/units/${unitId}`));
  });

  it('says in words the state of each unit and whether its chain is complete, and what it lacks', async () => {
    open();
    await screen.findByText('Mostrando 1–3 de 3 unidades');

    const rowOf = (id: string) => within(screen.getByRole('rowheader', { name: `Unidad ${id.slice(0, 8)}` }).closest('tr') as HTMLElement);
    const delivered = rowOf(CHAIN_DELIVERED.unitId);
    expect(delivered.getByText('O-')).toBeDefined();
    expect(delivered.getByText('Glóbulos rojos')).toBeDefined();
    expect(delivered.getByText('Entregada')).toBeDefined();
    expect(delivered.getByText('Completa')).toBeDefined();
    const incomplete = rowOf(CHAIN_INCOMPLETE.unitId);
    expect(incomplete.getByText('Incompleta')).toBeDefined();
    expect(incomplete.getByText('Falta el registro de la donación. Falta el ingreso de la unidad al inventario.')).toBeDefined();
    // An incomplete chain is a result like any other, not a failure.
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['unidad', 'unitId', CHAIN_INCOMPLETE.unitId, 1],
    ['donacion', 'donationId', DONATION_ID, 2],
    ['solicitud', 'requestId', TRACE_REQUEST_ID, 1],
  ])('searches by %s and keeps the search in the address', async (by, parameter, id, count) => {
    const { log } = open();
    await screen.findByText('Mostrando 1–3 de 3 unidades');

    // A pasted id often brings spaces or capitals.
    search(by, `  ${id.toUpperCase()} `);

    await screen.findByText(count === 1 ? 'Mostrando 1–1 de 1 unidad' : 'Mostrando 1–2 de 2 unidades');
    expect(log().at(-1)).toBe(`/units?${parameter}=${id}&page=0&size=20`);
    expect(address()).toBe(`Dirección: /staff/traceability?${by}=${id}`);
  });

  it('opens with the search of the address, and «Limpiar» goes back to every unit', async () => {
    const { log } = open(`/staff/traceability?solicitud=${TRACE_REQUEST_ID}`);
    await screen.findByText('Mostrando 1–1 de 1 unidad');
    expect((screen.getByLabelText('Buscar por') as HTMLSelectElement).value).toBe('solicitud');
    expect((screen.getByLabelText('Identificador') as HTMLInputElement).value).toBe(TRACE_REQUEST_ID);

    fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));

    await screen.findByText('Mostrando 1–3 de 3 unidades');
    expect(log()).toHaveLength(2);
    expect(address()).toBe('Dirección: /staff/traceability');
    expect((screen.getByLabelText('Identificador') as HTMLInputElement).value).toBe('');
  });

  it('follows an address that changes by itself: the form says what is on screen', async () => {
    open(`/staff/traceability?solicitud=${TRACE_REQUEST_ID}`);
    await screen.findByText('Mostrando 1–1 de 1 unidad');

    fireEvent.click(screen.getByRole('link', { name: 'Otra búsqueda' }));

    await screen.findByText('Mostrando 1–2 de 2 unidades');
    expect((screen.getByLabelText('Buscar por') as HTMLSelectElement).value).toBe('donacion');
    expect((screen.getByLabelText('Identificador') as HTMLInputElement).value).toBe(DONATION_ID);
  });

  it('says «Sin datos» for a unit whose state no event tells', async () => {
    open(undefined, { chains: [{ ...CHAIN_INCOMPLETE, state: 'UNKNOWN' }] });
    await screen.findByText('Mostrando 1–1 de 1 unidad');

    expect(within(screen.getByRole('table')).getByText('Sin datos')).toBeDefined();
  });

  it('asks for a whole id before calling the service', async () => {
    const { log } = open();
    await screen.findByText('Mostrando 1–3 de 3 unidades');

    search('unidad', 'd1000001');

    expect(screen.getByText('Pega el identificador completo: 36 caracteres con guiones.')).toBeDefined();
    expect(log()).toHaveLength(1);
  });

  it('never offers a search by donor, and never puts one of the address in a call', async () => {
    const { log } = open(`/staff/traceability?donorId=${DONOR_ID}`, { roles: ['auditor'] });
    await screen.findByText('Mostrando 1–3 de 3 unidades');

    expect(within(screen.getByLabelText('Buscar por')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Unidad', 'Donación', 'Solicitud']);
    expect(log()).toEqual(['/units?page=0&size=20']);
  });

  it('says so when nothing matches', async () => {
    open(`/staff/traceability?unidad=${DONOR_ID}`);

    expect(await screen.findByText('No encontramos ninguna unidad')).toBeDefined();
  });

  it('moves through the pages, counted from 1 in the address', async () => {
    const chains = Array.from({ length: 25 }, (_, index) => ({ ...CHAIN_DISCARDED, unitId: `d2000000-0000-4000-8000-${String(index).padStart(12, '0')}` }));
    const { log } = open(undefined, { chains });
    await screen.findByText('Mostrando 1–20 de 25 unidades');

    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));

    await screen.findByText('Mostrando 21–25 de 25 unidades');
    expect(log().at(-1)).toBe('/units?page=1&size=20');
    expect(address()).toBe('Dirección: /staff/traceability?pagina=2');
    expect((screen.getByRole('button', { name: 'Siguiente' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows cards in place of the table on a phone', async () => {
    wideScreen(false);
    open();
    await screen.findByText('Mostrando 1–3 de 3 unidades');

    expect(screen.queryByRole('table')).toBeNull();
    const cards = within(screen.getByRole('list', { name: 'Unidades' })).getAllByRole('article');
    expect(cards).toHaveLength(3);
    expect(within(cards[1]).getByText('Incompleta')).toBeDefined();
  });

  it('reads again on «Actualizar»', async () => {
    const { log } = open();
    await screen.findByText('Mostrando 1–3 de 3 unidades');

    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));

    await waitFor(() => expect(log()).toHaveLength(2));
  });

  it.each([
    [401, 'Ingresar de nuevo'],
    [403, null],
    [429, null],
    [503, 'Reintentar'],
  ])('explains a %i and offers what helps', async (status, button) => {
    open(undefined, { intercept: () => gateway(status, status === 429 ? { 'Retry-After': '42' } : {}) });

    expect(await screen.findByText('No pudimos buscar las unidades')).toBeDefined();
    for (const name of ['Ingresar de nuevo', 'Reintentar']) expect(screen.queryByRole('button', { name }) !== null, name).toBe(name === button);
    if (status === 429) expect(screen.getByText('Podrás reintentar en 42 s.')).toBeDefined();
  });

  it('links the ledger for those who may read it only', async () => {
    for (const [role, linked] of [['logistics', false], ['auditor', true], ['administrator', true]] as const) {
      open(undefined, { roles: [role] });
      await screen.findByText('Mostrando 1–3 de 3 unidades');
      expect(screen.queryByRole('link', { name: 'Ver el registro de eventos' }) !== null, role).toBe(linked);
      cleanup();
    }
  });
});
