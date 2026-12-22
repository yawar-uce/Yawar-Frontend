import { BANK_QUITO, INVENTORY_NOW, UNIT_AVAILABLE, UNIT_RESERVED } from '@yawar/shared/testing/inventory';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HospitalStock } from './HospitalStock';
import { createInventoryBackend, gateway, type Serve } from '@yawar/shared/testing/inventoryBackend';
import { renderScreens } from './inventory/inventoryHarness';

function open(serve: Serve = {}) {
  const backend = createInventoryBackend(serve);
  return { ...backend, ...renderScreens([{ path: '/staff/stock', element: <HospitalStock /> }], '/staff/stock', backend.fetch, ['hospital']) };
}

/** Two more available units, so the stock has two blood types and two banks. */
const UNITS = [
  UNIT_AVAILABLE,
  { ...UNIT_AVAILABLE, id: 'c1000012-0000-4000-8000-000000000012', expiresAt: '2026-12-29T14:10:00Z' },
  { ...UNIT_RESERVED, id: 'c1000013-0000-4000-8000-000000000013', status: 'AVAILABLE' as const, reservationId: null },
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(INVENTORY_NOW));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('HospitalStock', () => {
  it('titles the screen «Disponibilidad de sangre», focuses the title and links back to the staff portal', async () => {
    open();

    const heading = screen.getByRole('heading', { level: 1, name: 'Disponibilidad de sangre' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByRole('link', { name: 'Volver al portal del personal' }).getAttribute('href')).toBe('/staff');
    expect(screen.getByRole('status').textContent).toBe('Cargando las existencias…');
    await screen.findByText('1 unidad disponible con estos filtros.');
  });

  it('shows one card per blood type with its total, and a line per component and bank with the earliest expiry', async () => {
    open({ units: UNITS });

    const negative = await screen.findByRole('region', { name: 'Tipo O-' });
    // The total of the card and the count of its one line.
    expect(within(negative).getAllByText('2 unidades')).toHaveLength(2);
    expect(within(negative).getByText('Glóbulos rojos · Cruz Roja Quito')).toBeDefined();
    expect(within(negative).getByText('La primera caduca el 18 de diciembre de 2026')).toBeDefined();
    const positive = screen.getByRole('region', { name: 'Tipo A+' });
    expect(within(positive).getByText('Plasma · Hospital Eugenio Espejo')).toBeDefined();
    expect(screen.getAllByRole('region')).toHaveLength(2);
  });

  it('marks a line below its minimum with «Stock crítico», an icon and the words, and leaves one at its minimum unmarked', async () => {
    // Two O- units where the minimum is 3; one A+ unit where it is 1.
    open({ units: UNITS, thresholds: { defaultMinimum: 1, rules: [{ bankId: null, bloodType: 'O_NEG', minimum: 3 }], version: 1 } });

    const negative = await screen.findByRole('region', { name: 'Tipo O-' });
    const mark = within(negative).getByText('Stock crítico');
    // Never colour alone: a decorative icon next to the words.
    expect(mark.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(within(screen.getByRole('region', { name: 'Tipo A+' })).queryByText('Stock crítico')).toBeNull();
  });

  it('shows a line that ran out as «Agotado», critical and with no expiry date', async () => {
    // The only A+ plasma of Espejo is reserved: the service lists the line with 0 available and a null earliest expiry.
    open();

    const card = await screen.findByRole('region', { name: 'Tipo A+' });
    const line = (await within(card).findByText('Plasma · Hospital Eugenio Espejo')).closest('li') as HTMLElement;
    expect(within(line).getByText('Agotado')).toBeDefined();
    expect(within(line).getByText('Stock crítico')).toBeDefined();
    expect(within(line).queryByText(/caduca/i)).toBeNull();
    expect(screen.queryByText(/1969|Invalid|null/)).toBeNull();
    // The lines that ran out add nothing to the count.
    expect(screen.getByRole('status').textContent).toBe('1 unidad disponible con estos filtros.');
  });

  it('reads only the aggregated stock: no unit is requested and no link leads to one', async () => {
    const { requests } = open({ units: UNITS });
    await screen.findByRole('region', { name: 'Tipo O-' });

    expect(requests()).toEqual(['GET /stock']);
    expect(screen.queryAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/staff']);
    expect(screen.queryByText(/Unidad c1/)).toBeNull();
  });

  it('asks the server to filter by blood type, component and bank', async () => {
    const { requests } = open({ units: UNITS });
    await screen.findByRole('region', { name: 'Tipo O-' });

    fireEvent.change(screen.getByLabelText('Tipo de sangre'), { target: { value: 'A_POS' } });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Tipo O-' })).toBeNull());
    fireEvent.change(screen.getByLabelText('Componente'), { target: { value: 'PLASMA' } });
    await screen.findByRole('option', { name: 'Cruz Roja Quito' });
    fireEvent.change(screen.getByLabelText('Banco'), { target: { value: BANK_QUITO } });

    await screen.findByText('No hay unidades disponibles');
    expect(requests()).toEqual(['GET /stock', 'GET /stock?bloodType=A_POS', 'GET /stock?bloodType=A_POS&component=PLASMA', `GET /stock?bankId=${BANK_QUITO}&bloodType=A_POS&component=PLASMA`]);
  });

  it('says there is nothing when no stock matches', async () => {
    open({ units: [] });

    expect(await screen.findByText('No hay unidades disponibles')).toBeDefined();
    expect(screen.getByText('Ninguna existencia coincide con los filtros elegidos.')).toBeDefined();
    expect(screen.getByRole('status').textContent).toBe('0 unidades disponibles con estos filtros.');
  });

  it('names a bank the catalogue does not list by the start of its id', async () => {
    open({ units: [{ ...UNIT_AVAILABLE, bankId: '9a000000-0000-4000-8000-000000000009' }] });

    expect(await screen.findByText('Glóbulos rojos · Banco 9a000000')).toBeDefined();
  });

  it('shows the error with «Reintentar» when the service is unavailable, and reads again on it', async () => {
    let down = true;
    const { requests } = open({ intercept: (sent) => (sent.path === '/api/v1/stock' && down ? gateway(503) : undefined) });

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('No pudimos cargar las existencias')).toBeDefined();
    expect(within(alert).getByText('El servicio no está disponible. No se hizo ningún cambio. Inténtalo de nuevo.')).toBeDefined();
    down = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));

    await screen.findByRole('region', { name: 'Tipo O-' });
    // The first read, its one automatic repeat, and the manual one.
    expect(requests()).toEqual(['GET /stock', 'GET /stock', 'GET /stock']);
  });

  it('says there is no permission after a 403, without a retry', async () => {
    open({ intercept: (sent) => (sent.path === '/api/v1/stock' ? gateway(403) : undefined) });

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Sin permiso. Tu cuenta no tiene permiso para esta acción.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });

  it('offers to sign in again after a 401 and returns to this screen', async () => {
    const { auth } = open({ intercept: (sent) => (sent.path === '/api/v1/stock' ? gateway(401) : undefined) });

    fireEvent.click(await screen.findByRole('button', { name: 'Ingresar de nuevo' }));

    expect(auth.login).toHaveBeenCalledWith('/staff/stock');
  });

  it('respects the Retry-After of a 429: no «Reintentar» until the wait is over', async () => {
    open({ intercept: (sent) => (sent.path === '/api/v1/stock' ? gateway(429, { 'Retry-After': '30' }) : undefined) });

    expect(await screen.findByText('Podrás reintentar en 30 s.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });

  it('reads again on «Actualizar»', async () => {
    const { requests } = open();
    await screen.findByRole('region', { name: 'Tipo O-' });

    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));

    await waitFor(() => expect(requests()).toEqual(['GET /stock', 'GET /stock']));
  });
});
