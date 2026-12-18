import type { Role } from '@yawar/shared';
import { INVENTORY_NOW, THRESHOLDS_EMPTY } from '@yawar/shared/testing/inventory';
import { createInventoryBackend, gateway, type Serve } from '@yawar/shared/testing/inventoryBackend';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffThresholds } from './StaffThresholds';

const PATH = '/staff/inventory/thresholds';

function open(serve: Serve = {}, roles: readonly Role[] = ['logistics']) {
  const backend = createInventoryBackend(serve);
  return { ...backend, ...renderScreens([{ path: PATH, element: <StaffThresholds /> }], PATH, backend.fetch, roles) };
}

/** The value next to a label of the data list. */
const value = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling as HTMLElement;
const ready = () => screen.findByText('Mínimo general', { selector: 'dt' });
const rules = () => within(screen.getByRole('region', { name: 'Reglas por banco y tipo de sangre' })).getByRole('table');
const thresholdReads = (requests: () => string[]) => requests().filter((line) => line === 'GET /thresholds').length;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(INVENTORY_NOW));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('StaffThresholds: reading the thresholds', () => {
  it('titles the screen «Umbrales de existencias», focuses the title and links back to the summary', async () => {
    open();

    const heading = screen.getByRole('heading', { level: 1, name: 'Umbrales de existencias' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByRole('link', { name: 'Volver al resumen de inventario' }).getAttribute('href')).toBe('/staff/inventory');
    expect(screen.getByText('Cargando los umbrales…')).toBeDefined();
    await ready();
  });

  it('explains what a minimum means and shows the general minimum', async () => {
    open();
    await ready();

    expect(screen.getByText('Una existencia es crítica cuando sus unidades disponibles son menos que su mínimo.')).toBeDefined();
    expect(value('Mínimo general').textContent).toBe('5');
    expect(screen.getByText('Mínimo general 5, 2 reglas.')).toBeDefined();
  });

  it('lists the rules in the order of the service: the bank by its name, or «Todos los bancos», the blood type and the minimum', async () => {
    open();
    await ready();
    await within(rules()).findByRole('rowheader', { name: 'Cruz Roja Quito' });

    const rows = within(rules())
      .getAllByRole('row')
      .slice(1)
      .map((row) => [within(row).getByRole('rowheader'), ...within(row).getAllByRole('cell')].map((cell) => cell.textContent));
    expect(rows).toEqual([
      ['Todos los bancos', 'O-', '10'],
      ['Cruz Roja Quito', 'O-', '15'],
    ]);
    expect(within(rules()).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Banco', 'Tipo de sangre', 'Mínimo']);
  });

  it('says there are no rules when the configuration has none', async () => {
    open({ thresholds: THRESHOLDS_EMPTY });
    await ready();

    expect(value('Mínimo general').textContent).toBe('0');
    expect(screen.getByText('No hay reglas: todas las existencias usan el mínimo general.')).toBeDefined();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it.each([['logistics'], ['auditor']] as const)('is read only for %s: it says so and offers nothing to edit', async (role) => {
    const { writes } = open({}, [role]);
    await ready();

    expect(screen.getByText('Tu rol solo permite consultar los umbrales: los cambia la administración.')).toBeDefined();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Actualizar']);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(writes()).toEqual([]);
  });

  it('reads the thresholds again with «Actualizar»', async () => {
    const { requests } = open();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));

    await waitFor(() => expect(thresholdReads(requests)).toBe(2));
  });

  it('shows an error with «Reintentar» when the thresholds cannot be read, and reads them on retry', async () => {
    let fail = true;
    const { requests } = open({ intercept: (sent) => (fail && sent.path === '/api/v1/thresholds' ? gateway(503) : undefined) });

    const alert = await screen.findByRole('alert', {}, { timeout: 4000 });
    expect(within(alert).getByText('No pudimos cargar los umbrales')).toBeDefined();
    expect(screen.queryByText('Mínimo general')).toBeNull();
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));

    await ready();
    expect(thresholdReads(requests)).toBeGreaterThan(1);
  });

  it('says there is no permission on a 403, with nothing to retry', async () => {
    open({ intercept: (sent) => (sent.path === '/api/v1/thresholds' ? gateway(403) : undefined) });

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/Sin permiso/)).toBeDefined();
    expect(within(alert).queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });
});
