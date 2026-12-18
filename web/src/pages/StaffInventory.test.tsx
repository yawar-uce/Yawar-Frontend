import type { Role } from '@yawar/shared';
import { BANK_QUITO, INVENTORY_NOW, UNIT_AVAILABLE } from '@yawar/shared/testing/inventory';
import { createInventoryBackend, gateway, type Serve } from '@yawar/shared/testing/inventoryBackend';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffInventory } from './StaffInventory';

function open(serve: Serve = {}, roles: readonly Role[] = ['logistics']) {
  const backend = createInventoryBackend(serve);
  return { ...backend, ...renderScreens([{ path: '/staff/inventory', element: <StaffInventory /> }], '/staff/inventory', backend.fetch, roles) };
}

/** The number under a label of the tiles. */
const tile = (label: string) => screen.getByText(label).nextElementSibling?.textContent;
const ready = () => screen.findByText('1 disponibles, 2 en cuarentena, 1 por vencer.');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(INVENTORY_NOW));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('StaffInventory', () => {
  it('titles the screen «Resumen de inventario», focuses the title and links back to the staff portal', async () => {
    open();

    const heading = screen.getByRole('heading', { level: 1, name: 'Resumen de inventario' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByRole('link', { name: 'Volver al portal del personal' }).getAttribute('href')).toBe('/staff');
    expect(screen.getByText('Cargando el resumen…')).toBeDefined();
    await ready();
  });

  it('shows the counts of the server: available, in quarantine, expiring soon, reserved and in transit', async () => {
    open();
    await ready();

    expect(tile('Disponibles')).toBe('1');
    expect(tile('En cuarentena')).toBe('2');
    expect(tile('Por vencer en 7 días')).toBe('1');
    expect(tile('Reservadas')).toBe('1');
    expect(tile('En tránsito')).toBe('0');
  });

  it('shows the available units of the eight blood types, zero included', async () => {
    open();
    await ready();

    const section = screen.getByRole('region', { name: 'Disponibles por tipo de sangre' });
    expect(within(section).getAllByRole('term').map((term) => term.textContent)).toEqual(['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+']);
    expect(within(section).getAllByRole('definition').map((value) => value.textContent)).toEqual(['1', '0', '0', '0', '0', '0', '0', '0']);
  });

  it('lists the stocks below their minimum with the name of the bank', async () => {
    open();
    await ready();

    const table = within(screen.getByRole('region', { name: 'Existencias bajo el mínimo' })).getByRole('table');
    const row = within(table).getByRole('rowheader', { name: 'O-' }).closest('tr') as HTMLElement;
    expect(within(row).getByRole('cell', { name: 'Glóbulos rojos' })).toBeDefined();
    expect(await within(row).findByRole('cell', { name: 'Cruz Roja Quito' })).toBeDefined();
  });

  it('marks every stock below its minimum with «Stock crítico», an icon and the words, the ones that ran out included', async () => {
    open();
    await ready();

    const table = within(screen.getByRole('region', { name: 'Existencias bajo el mínimo' })).getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Estado' })).toBeDefined();
    const rows = within(table).getAllByRole('row').slice(1);
    // The O- red cells of Quito (1 of 15) and the five combinations that ran out.
    expect(rows.map((line) => within(line).getByRole('rowheader').textContent)).toEqual(['O-', 'AB-', 'A-', 'A+', 'B+', 'O+']);
    for (const line of rows) {
      // Never colour alone: a decorative icon next to the words.
      expect(within(line).getByText('Stock crítico').querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    }
  });

  it('says so when no stock is below its minimum', async () => {
    open({ units: [] });

    expect(await screen.findByText('Ninguna existencia está por debajo de su mínimo.')).toBeDefined();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('links to the units, to the ones in quarantine, to the ones that expire soon and to the thresholds', async () => {
    open();
    await ready();

    const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href');
    expect(href('Ver unidades')).toBe('/staff/inventory/units');
    expect(href('Ver unidades en cuarentena')).toBe('/staff/inventory/units?estado=QUARANTINE');
    expect(href('Ver unidades por vencer')).toBe('/staff/inventory/units?dias=7');
    expect(href('Umbrales de existencias')).toBe('/staff/inventory/thresholds');
  });

  it('asks the server for the summary of one bank, and keeps the bank in the links', async () => {
    const { requests } = open();
    await ready();
    await screen.findByRole('option', { name: 'Cruz Roja Quito' });

    fireEvent.change(screen.getByLabelText('Banco'), { target: { value: BANK_QUITO } });

    await screen.findByText('1 disponibles, 1 en cuarentena, 1 por vencer.');
    expect(requests()).toEqual(['GET /stock/summary', `GET /stock/summary?bankId=${BANK_QUITO}`]);
    expect(screen.getByRole('link', { name: 'Ver unidades en cuarentena' }).getAttribute('href')).toBe(`/staff/inventory/units?estado=QUARANTINE&banco=${BANK_QUITO}`);
  });

  it.each([['administrator'], ['auditor']] as const)('shows the same summary to %s, with no button that writes', async (role) => {
    open({}, [role]);
    await ready();

    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Actualizar']);
  });

  it('shows the error with «Reintentar» when the service is unavailable, and reads again on it', async () => {
    let down = true;
    open({ intercept: (sent) => (sent.path === '/api/v1/stock/summary' && down ? gateway(503) : undefined) });

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('No pudimos cargar el resumen')).toBeDefined();
    down = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));

    await ready();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the last summary on screen and says so when «Actualizar» fails', async () => {
    let down = false;
    open({ intercept: (sent) => (sent.path === '/api/v1/stock/summary' && down ? gateway(503) : undefined) });
    await ready();
    down = true;

    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));

    expect(await screen.findByText('No pudimos actualizar los datos')).toBeDefined();
    expect(tile('Disponibles')).toBe('1');
  });

  it('counts a unit released elsewhere after «Actualizar»', async () => {
    const backend = open();
    await ready();
    backend.change(UNIT_AVAILABLE.id, { status: 'QUARANTINE' });

    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));

    await screen.findByText('0 disponibles, 3 en cuarentena, 0 por vencer.');
  });
});
