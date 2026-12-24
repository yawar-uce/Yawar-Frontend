import type { Role } from '@yawar/shared';
import type { UnitChain } from '@yawar/shared/traceability';
import { gateway } from '@yawar/shared/testing/inventoryBackend';
import { CHAIN_DELIVERED, CHAIN_DISCARDED, CHAIN_INCOMPLETE, DONATION_ID, DONOR_ID, RELEASED_REQUEST_ID, TRACE_NOW, TRACE_REQUEST_ID } from '@yawar/shared/testing/traceability';
import { createTraceabilityBackend, type ServeTraceability } from '@yawar/shared/testing/traceabilityBackend';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffTraceUnit } from './StaffTraceUnit';

function open(unitId = CHAIN_DELIVERED.unitId, role: Role = 'logistics', serve: Partial<ServeTraceability> = {}) {
  const backend = createTraceabilityBackend({ roles: [role], ...serve });
  return { ...backend, ...renderScreens([{ path: '/staff/traceability/units/:id', element: <StaffTraceUnit /> }], `/staff/traceability/units/${unitId}`, backend.fetch, [role]) };
}
const region = (name: string) => within(screen.getByRole('region', { name }));
const loaded = () => screen.findByRole('region', { name: 'Línea de tiempo' });
const steps = () => region('Línea de tiempo').getAllByRole('listitem').map((item) => item.textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(TRACE_NOW));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('StaffTraceUnit', () => {
  it('reads one chain, titles the screen and links back to the search and to the unit in the inventory', async () => {
    const { log } = open();
    expect(screen.getByRole('heading', { level: 1, name: 'Trazabilidad de la unidad' })).toBeDefined();
    expect(screen.getByText('Cargando la cadena…')).toBeDefined();
    await loaded();

    expect(log()).toEqual([`/units/${CHAIN_DELIVERED.unitId}`]);
    expect(screen.getByRole('link', { name: 'Volver a la búsqueda' }).getAttribute('href')).toBe('/staff/traceability');
    expect(screen.getByRole('link', { name: 'Ver la unidad en el inventario' }).getAttribute('href')).toBe(`/staff/inventory/units/${CHAIN_DELIVERED.unitId}`);
    expect(screen.getByText('Entregada', { selector: 'dd *' })).toBeDefined();
    expect(screen.getByText('La cadena está completa.')).toBeDefined();
  });

  it('draws the timeline in order, with the Ecuador time of each step', async () => {
    open();
    await loaded();

    expect(steps()).toHaveLength(8);
    expect(steps()[0]).toContain('Donación registrada');
    expect(steps()[0]).toContain('09:10');
    expect(steps()[7]).toContain('Unidad entregada al hospital');
  });

  it('shows an incomplete chain as incomplete and says what is missing, in its place, not as an error', async () => {
    open(CHAIN_INCOMPLETE.unitId);
    await loaded();

    expect(screen.getByText('La cadena está incompleta')).toBeDefined();
    expect(screen.getByText('Falta el registro de la donación. Falta el ingreso de la unidad al inventario.')).toBeDefined();
    expect(steps()).toEqual(['Falta el registro de la donación', 'Falta el ingreso de la unidad al inventario', expect.stringContaining('Unidad liberada y disponible')]);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(region('Donación').getByText('No hay registro de la donación.')).toBeDefined();
    expect(region('Reservas y destino').getByText('No hay reservas registradas.')).toBeDefined();
    expect(region('Excursiones de temperatura').getByText('No hay excursiones registradas.')).toBeDefined();
  });

  it('says that an excursion blocked or discarded the unit when it did', async () => {
    const excursions = CHAIN_DELIVERED.excursions.map((excursion) => ({ ...excursion, exceededAllowedTime: true, affectedUnit: true }));
    open(CHAIN_DELIVERED.unitId, 'logistics', { chains: [{ ...CHAIN_DELIVERED, excursions }] });
    await loaded();

    const shown = region('Excursiones de temperatura');
    expect(shown.getByText('De 6,2 °C a 6,8 °C. Bloqueó o descartó la unidad.')).toBeDefined();
    expect(shown.queryByText(/No afectó a la unidad/)).toBeNull();
  });

  it('shows the excursion, both reservations with a link to their request, and only the real destination', async () => {
    open();
    await loaded();

    const excursions = region('Excursiones de temperatura');
    expect(excursions.getByText('Refrigerador 1')).toBeDefined();
    expect(excursions.getByText('De 6,2 °C a 6,8 °C. No afectó a la unidad.')).toBeDefined();
    const reservations = region('Reservas y destino');
    expect(reservations.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([`/staff/requests/${RELEASED_REQUEST_ID}`, `/staff/requests/${TRACE_REQUEST_ID}`]);
    expect(reservations.getByText('Liberada')).toBeDefined();
    expect(reservations.getByText('Venció el plazo de la reserva.')).toBeDefined();
    // Only the dates it has: a released reservation was never dispatched.
    const dates = reservations.getAllByText(/^Reservada: /).map((element) => element.textContent!.split(' · ').map((date) => date.split(': ')[0]));
    expect(dates).toEqual([['Reservada', 'Liberada'], ['Reservada', 'Despachada', 'Entregada']]);
    expect(reservations.getByText(/^Destino: /).textContent).toContain('Hospital Carlos Andrade Marín');
  });

  it('says why a unit was discarded', async () => {
    open(CHAIN_DISCARDED.unitId);
    await loaded();

    expect(screen.getByText('Bolsa dañada')).toBeDefined();
  });

  it('never shows logistics anything about the donor, nor asks for it', async () => {
    const { log } = open();
    await loaded();

    expect(region('Donación').getByText(DONATION_ID)).toBeDefined();
    expect(document.body.textContent).not.toContain(DONOR_ID);
    expect(document.body.textContent).not.toMatch(/donante/i);
    expect(log().join()).not.toContain('donorId');
  });

  it('does not show logistics a donor the service sent by mistake', async () => {
    open(undefined, 'logistics', { intercept: () => Response.json(CHAIN_DELIVERED) });
    await loaded();

    expect(document.body.textContent).not.toContain(DONOR_ID);
  });

  it.each(['auditor', 'administrator'] as const)('shows the %s the donor and the other units of that donor', async (role) => {
    const { log } = open(undefined, role);
    await loaded();

    expect(region('Donación').getByText(DONOR_ID)).toBeDefined();
    const link = await region('Otras unidades del donante').findByRole('link', { name: `Unidad ${CHAIN_DISCARDED.unitId.slice(0, 8)}` });
    expect(link.getAttribute('href')).toBe(`/staff/traceability/units/${CHAIN_DISCARDED.unitId}`);
    expect(region('Otras unidades del donante').getAllByRole('link')).toHaveLength(1);
    expect(log()).toEqual([`/units/${CHAIN_DELIVERED.unitId}`, `/units?donorId=${DONOR_ID}&page=0&size=50`]);
    // The id of the donor is never in the address.
    expect(screen.getByText(/^Dirección: /).textContent).not.toContain(DONOR_ID);
  });

  it('says when the donor has no other unit, and when there are more than one read brings', async () => {
    open(undefined, 'auditor', { chains: [CHAIN_DELIVERED] });
    expect(await screen.findByText('No hay otras unidades de este donante.')).toBeDefined();
    cleanup();

    const chains: UnitChain[] = [CHAIN_DELIVERED, ...Array.from({ length: 60 }, (_, index) => ({ ...CHAIN_DISCARDED, unitId: `d2000000-0000-4000-8000-${String(index).padStart(12, '0')}` }))];
    open(undefined, 'auditor', { chains });
    expect(await screen.findByText('Se muestran las 50 unidades con eventos más recientes, de 61.')).toBeDefined();
  });

  it('keeps the chain on screen when the units of the donor cannot be read', async () => {
    open(undefined, 'auditor', { intercept: (path) => (path.endsWith('/units') ? gateway(403) : undefined) });
    await loaded();

    expect(await screen.findByText('No pudimos cargar las otras unidades')).toBeDefined();
    expect(steps()).toHaveLength(8);
  });

  it('copes with a chain that only has what the contract requires', async () => {
    const { unitId, state, timeline } = { ...CHAIN_INCOMPLETE, state: 'UNKNOWN' as const, timeline: [] };
    open(unitId, 'logistics', { chains: [{ unitId, state, complete: false, missingLinks: ['DONATION'], excursions: [], reservations: [], timeline }] });
    await loaded();

    expect(screen.getAllByText('Sin datos').length).toBeGreaterThan(1);
    expect(steps()).toEqual(['Falta el registro de la donación']);
  });

  it('says that no event names the unit after a 404, with nothing to repeat', async () => {
    open(DONOR_ID);

    expect(await screen.findByText('No pudimos cargar la cadena')).toBeDefined();
    expect(screen.getByText('Unidad no encontrada. No hay ningún registro de esa unidad.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });

  it.each([
    [401, 'Ingresar de nuevo'],
    [403, null],
    [429, null],
    [503, 'Reintentar'],
  ])('explains a %i and offers what helps', async (status, button) => {
    open(undefined, 'logistics', { intercept: () => gateway(status, status === 429 ? { 'Retry-After': '42' } : {}) });

    expect(await screen.findByText('No pudimos cargar la cadena')).toBeDefined();
    for (const name of ['Ingresar de nuevo', 'Reintentar']) expect(screen.queryByRole('button', { name }) !== null, name).toBe(name === button);
  });

  it('reads everything again on «Actualizar»', async () => {
    const { log } = open(undefined, 'auditor');
    await screen.findByRole('link', { name: `Unidad ${CHAIN_DISCARDED.unitId.slice(0, 8)}` });

    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));

    await waitFor(() => expect(log()).toHaveLength(4));
  });
});
