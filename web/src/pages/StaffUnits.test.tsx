import type { Role } from '@yawar/shared';
import type { Unit } from '@yawar/shared/inventory';
import { BANK_QUITO, INVENTORY_NOW, INVENTORY_UNITS, UNIT_AVAILABLE, UNIT_UNTYPED } from '@yawar/shared/testing/inventory';
import { createInventoryBackend, gateway, type Serve } from '@yawar/shared/testing/inventoryBackend';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffUnits } from './StaffUnits';

function open(serve: Serve = {}, entry = '/staff/inventory/units', roles: readonly Role[] = ['logistics']) {
  const backend = createInventoryBackend(serve);
  return { ...backend, ...renderScreens([{ path: '/staff/inventory/units', element: <StaffUnits /> }], entry, backend.fetch, roles) };
}

/** `count` available units that expire one day apart, so the list takes several pages. */
function manyUnits(count: number): Unit[] {
  return Array.from({ length: count }, (_, index) => ({
    ...UNIT_AVAILABLE,
    id: `c2${String(index).padStart(6, '0')}-0000-4000-8000-${String(index).padStart(12, '0')}`,
    expiresAt: new Date(Date.parse('2027-01-01T15:00:00Z') + index * 86_400_000).toISOString(),
  }));
}

const address = () => screen.getByText(/^Dirección: /).textContent;
const rowOf = (unit: Unit) => screen.getByRole('rowheader', { name: `Unidad ${unit.id.slice(0, 8)}` }).closest('tr') as HTMLElement;
const narrowScreen = () => {
  window.matchMedia = vi.fn((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(INVENTORY_NOW));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  // @ts-expect-error jsdom has no matchMedia: remove what a test installed
  delete window.matchMedia;
});

describe('StaffUnits', () => {
  it('titles the screen «Unidades», focuses the title and links back to the summary', async () => {
    open();

    const heading = screen.getByRole('heading', { level: 1, name: 'Unidades' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByRole('link', { name: 'Volver al resumen de inventario' }).getAttribute('href')).toBe('/staff/inventory');
    expect(screen.getByText('Cargando las unidades…')).toBeDefined();
    await screen.findByText('Mostrando 1–7 de 7 unidades');
  });

  it('asks for the first page of 20 and shows the units in the order of the server', async () => {
    const { requests } = open();
    await screen.findByText('Mostrando 1–7 de 7 unidades');

    expect(requests()).toEqual(['GET /units?page=0&size=20']);
    const names = screen.getAllByRole('rowheader').map((cell) => cell.textContent);
    expect(names).toEqual(INVENTORY_UNITS.map((unit) => `Unidad ${unit.id.slice(0, 8)}`));
  });

  it('shows blood type, component, status, bank and expiry of each unit, with a link to its detail', async () => {
    open();
    await screen.findByText('Mostrando 1–7 de 7 unidades');
    await screen.findAllByRole('cell', { name: 'Cruz Roja Quito' });

    const row = within(rowOf(UNIT_AVAILABLE));
    expect(row.getByRole('cell', { name: 'O-' })).toBeDefined();
    expect(row.getByRole('cell', { name: 'Glóbulos rojos' })).toBeDefined();
    expect(row.getByRole('cell', { name: 'Disponible' })).toBeDefined();
    expect(row.getByRole('cell', { name: 'Cruz Roja Quito' })).toBeDefined();
    expect(row.getByText('18 de diciembre de 2026')).toBeDefined();
    expect(row.getByText('Caduca en 4 días')).toBeDefined();
    expect(row.getByRole('link', { name: `Unidad ${UNIT_AVAILABLE.id.slice(0, 8)}` }).getAttribute('href')).toBe(`/staff/inventory/units/${UNIT_AVAILABLE.id}`);
  });

  it('shows a unit without a blood type as «Sin tipificar» and an expired one as «Caducada»', async () => {
    open();
    await screen.findByText('Mostrando 1–7 de 7 unidades');

    expect(within(rowOf(UNIT_UNTYPED)).getByRole('cell', { name: 'Sin tipificar' })).toBeDefined();
    expect(screen.getByText('Caducada')).toBeDefined();
  });

  it('sends every filter to the server when «Filtrar» is pressed, and keeps them in the address', async () => {
    const { requests } = open();
    await screen.findByText('Mostrando 1–7 de 7 unidades');
    await screen.findByRole('option', { name: 'Cruz Roja Quito' });

    fireEvent.change(screen.getByLabelText('Tipo de sangre'), { target: { value: 'O_NEG' } });
    fireEvent.change(screen.getByLabelText('Componente'), { target: { value: 'RBC' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'AVAILABLE' } });
    fireEvent.change(screen.getByLabelText('Banco'), { target: { value: BANK_QUITO } });
    fireEvent.change(screen.getByLabelText('Por vencer en (días)'), { target: { value: '7' } });
    // Nothing is asked while the form is being filled in.
    expect(requests()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar' }));

    await screen.findByText('Mostrando 1–1 de 1 unidad');
    expect(requests()[1]).toBe(`GET /units?bloodType=O_NEG&component=RBC&status=AVAILABLE&bankId=${BANK_QUITO}&expiringWithinDays=7&page=0&size=20`);
    expect(address()).toBe(`Dirección: /staff/inventory/units?tipo=O_NEG&componente=RBC&estado=AVAILABLE&banco=${BANK_QUITO}&dias=7`);
  });

  it('opens with the filters of the address, as the links of the summary need', async () => {
    const { requests } = open({}, '/staff/inventory/units?estado=QUARANTINE');
    await screen.findByText('Mostrando 1–2 de 2 unidades');

    expect(requests()).toEqual(['GET /units?status=QUARANTINE&page=0&size=20']);
    expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('QUARANTINE');
  });

  it('refuses «por vencer» in more than 365 days without asking the server', async () => {
    const { requests } = open();
    await screen.findByText('Mostrando 1–7 de 7 unidades');

    fireEvent.change(screen.getByLabelText('Por vencer en (días)'), { target: { value: '400' } });
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar' }));

    expect(await screen.findByText('Escribe un número entero de 0 a 365.')).toBeDefined();
    expect(requests()).toHaveLength(1);
  });

  it('clears the filters with «Limpiar filtros»', async () => {
    open({}, '/staff/inventory/units?estado=QUARANTINE&dias=60');
    await screen.findByText('Mostrando 1–2 de 2 unidades');

    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }));

    await screen.findByText('Mostrando 1–7 de 7 unidades');
    expect(address()).toBe('Dirección: /staff/inventory/units');
    expect((screen.getByLabelText('Por vencer en (días)') as HTMLInputElement).value).toBe('');
  });

  it('pages 20 at a time: «Siguiente» asks for page 1 and «Anterior» is disabled on the first', async () => {
    const { requests } = open({ units: manyUnits(45) });
    await screen.findByText('Mostrando 1–20 de 45 unidades');

    expect(screen.getByText('Página 1 de 3')).toBeDefined();
    expect((screen.getByRole('button', { name: 'Anterior' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));

    await screen.findByText('Mostrando 21–40 de 45 unidades');
    expect(requests()).toEqual(['GET /units?page=0&size=20', 'GET /units?page=1&size=20']);
    expect(address()).toBe('Dirección: /staff/inventory/units?pagina=2');
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    await screen.findByText('Mostrando 41–45 de 45 unidades');
    expect((screen.getByRole('button', { name: 'Siguiente' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('says there are no units when nothing matches', async () => {
    open({}, '/staff/inventory/units?tipo=AB_POS');

    expect(await screen.findByText('No hay unidades')).toBeDefined();
    expect(screen.getByText('Ninguna unidad coincide con los filtros elegidos.')).toBeDefined();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows cards instead of the table on a narrow screen', async () => {
    narrowScreen();
    open();
    await screen.findByText('Mostrando 1–7 de 7 unidades');

    expect(screen.queryByRole('table')).toBeNull();
    const list = screen.getByRole('list', { name: 'Unidades de sangre' });
    expect(within(list).getAllByRole('article')).toHaveLength(7);
    expect(within(list).getByRole('link', { name: `Unidad ${UNIT_UNTYPED.id.slice(0, 8)}` })).toBeDefined();
  });

  it.each([['administrator'], ['auditor']] as const)('shows the list to %s without any button that writes', async (role) => {
    open({}, '/staff/inventory/units', [role]);
    await screen.findByText('Mostrando 1–7 de 7 unidades');

    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Actualizar', 'Filtrar', 'Limpiar filtros', 'Anterior', 'Siguiente']);
  });

  it('shows the error with «Reintentar» when the service is unavailable, and reads again on it', async () => {
    let down = true;
    open({ intercept: (sent) => (sent.path === '/api/v1/units' && down ? gateway(503) : undefined) });

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('No pudimos cargar las unidades')).toBeDefined();
    down = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));

    await screen.findByText('Mostrando 1–7 de 7 unidades');
  });

  it('shows the text of the service for a 400, as it comes', async () => {
    open({
      intercept: (sent) =>
        sent.path === '/api/v1/units'
          ? new Response(JSON.stringify({ type: 'https://yawar.ec/problems/invalid-request', title: 'Datos no válidos', status: 400, detail: 'Revisa los datos enviados.', fields: ['size'] }), {
              status: 400,
              headers: { 'Content-Type': 'application/problem+json' },
            })
          : undefined,
    });

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Datos no válidos. Revisa los datos enviados.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });
});
