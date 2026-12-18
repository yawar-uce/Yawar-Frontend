import type { Role } from '@yawar/shared';
import type { Unit } from '@yawar/shared/inventory';
import { INVENTORY_NOW, UNIT_AVAILABLE, UNIT_DISCARDED, UNIT_EXPIRED, UNIT_RESERVED, UNIT_UNTYPED } from '@yawar/shared/testing/inventory';
import { createInventoryBackend, gateway, type Serve } from '@yawar/shared/testing/inventoryBackend';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffUnitDetail } from './StaffUnitDetail';

function open(unit: Pick<Unit, 'id'>, serve: Serve = {}, roles: readonly Role[] = ['logistics']) {
  const backend = createInventoryBackend(serve);
  const path = `/staff/inventory/units/${unit.id}`;
  return { ...backend, path, ...renderScreens([{ path: '/staff/inventory/units/:id', element: <StaffUnitDetail /> }], path, backend.fetch, roles) };
}

/** The value next to a label of the data list. */
const value = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling as HTMLElement;
const ready = (unit: Pick<Unit, 'id'>) => screen.findByRole('heading', { level: 2, name: `Unidad ${unit.id.slice(0, 8)}` });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(INVENTORY_NOW));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('StaffUnitDetail: reading a unit', () => {
  it('titles the screen «Detalle de unidad», focuses the title and links back to the units', async () => {
    open(UNIT_AVAILABLE);

    const heading = screen.getByRole('heading', { level: 1, name: 'Detalle de unidad' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByRole('link', { name: 'Volver a las unidades' }).getAttribute('href')).toBe('/staff/inventory/units');
    expect(screen.getByText('Cargando la unidad…')).toBeDefined();
    await ready(UNIT_AVAILABLE);
  });

  it('reads the unit by its id and shows its data, with the status as words', async () => {
    const { requests } = open(UNIT_AVAILABLE);
    await ready(UNIT_AVAILABLE);

    expect(requests()).toEqual([`GET /units/${UNIT_AVAILABLE.id}`]);
    expect(value('Identificador').textContent).toBe(UNIT_AVAILABLE.id);
    expect(value('Tipo de sangre').textContent).toBe('O-');
    expect(value('Componente').textContent).toBe('Glóbulos rojos');
    expect(value('Estado').textContent).toBe('Disponible');
    expect(await within(value('Banco')).findByText('Cruz Roja Quito')).toBeDefined();
    expect(value('Extracción').textContent).toBe('6 de noviembre de 2026, 10:00');
    expect(value('Donación').textContent).toBe(UNIT_AVAILABLE.donationId);
    expect(value('Refrigerador').textContent).toBe('f1000000');
  });

  it('shows a unit without a blood type as «Sin tipificar» and one without a fridge as «Sin asignar»', async () => {
    open(UNIT_UNTYPED);
    await ready(UNIT_UNTYPED);

    expect(value('Tipo de sangre').textContent).toBe('Sin tipificar');
    expect(value('Estado').textContent).toBe('En cuarentena');
    expect(value('Refrigerador').textContent).toBe('Sin asignar');
  });

  it('highlights the expiry of a unit with fewer than 7 days left', async () => {
    open(UNIT_AVAILABLE);
    await ready(UNIT_AVAILABLE);

    expect(within(value('Caducidad')).getByText('18 de diciembre de 2026')).toBeDefined();
    expect(within(value('Caducidad')).getByText('Caduca en 4 días')).toBeDefined();
    expect(screen.getByText('Esta unidad está por caducar.')).toBeDefined();
  });

  it('does not warn about the expiry of a unit with time left', async () => {
    open(UNIT_RESERVED);
    await ready(UNIT_RESERVED);

    expect(screen.queryByText('Esta unidad está por caducar.')).toBeNull();
    expect(value('Reserva').textContent).toBe(UNIT_RESERVED.reservationId);
  });

  it('says a unit is expired when the server says so', async () => {
    open(UNIT_EXPIRED);
    await ready(UNIT_EXPIRED);

    expect(within(value('Caducidad')).getByText('Caducada')).toBeDefined();
    expect(screen.getByText('Esta unidad está caducada.')).toBeDefined();
    expect(within(value('Banco')).getByText('Banco 9a000000')).toBeDefined();
  });

  it('shows the reason and the note of a discarded unit, and no expiry warning', async () => {
    open(UNIT_DISCARDED);
    await ready(UNIT_DISCARDED);

    expect(value('Estado').textContent).toBe('Descartada');
    expect(value('Motivo del descarte').textContent).toBe('Bolsa dañada');
    expect(value('Nota del descarte').textContent).toBe('Bolsa rota durante el traslado');
    expect(screen.queryByText(/Esta unidad está/)).toBeNull();
  });

  it('says the unit does not exist after a 404, with the text of the service and no retry', async () => {
    open({ id: 'c1000099-0000-4000-8000-000000000099' });

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('No pudimos cargar la unidad')).toBeDefined();
    expect(within(alert).getByText('Unidad no encontrada No existe una unidad con ese identificador.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });

  it('shows the error with «Reintentar» when the service is unavailable, and reads again on it', async () => {
    let down = true;
    open(UNIT_AVAILABLE, { intercept: (sent) => (sent.path.startsWith('/api/v1/units/') && down ? gateway(503) : undefined) });

    const alert = await screen.findByRole('alert');
    down = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));

    await ready(UNIT_AVAILABLE);
  });

  it('reads the unit again on «Actualizar» and shows what changed', async () => {
    const backend = open(UNIT_AVAILABLE);
    await ready(UNIT_AVAILABLE);
    backend.change(UNIT_AVAILABLE.id, { status: 'RESERVED' });

    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));

    await waitFor(() => expect(value('Estado').textContent).toBe('Reservada'));
  });
});
