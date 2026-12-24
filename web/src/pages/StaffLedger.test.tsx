import type { Role } from '@yawar/shared';
import { gateway } from '@yawar/shared/testing/inventoryBackend';
import { CHAIN_DISCARDED, LEDGER_EVENTS, TRACE_NOW } from '@yawar/shared/testing/traceability';
import { createTraceabilityBackend, type ServeTraceability } from '@yawar/shared/testing/traceabilityBackend';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Link } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffLedger } from './StaffLedger';

const saveFile = vi.hoisted(() => vi.fn());
vi.mock('./saveFile', () => ({ saveFile }));

/** The link stands for whatever changes the address from outside the form, such as the back button. */
const screenWithLink = (
  <>
    <Link to="/staff/traceability/events?tipo=inventory.unit.discarded&desde=2026-12-13">Otro filtro</Link>
    <StaffLedger />
  </>
);

function open(serve: Partial<ServeTraceability> = {}, entry = '/staff/traceability/events', role: Role = 'auditor') {
  const backend = createTraceabilityBackend({ roles: [role], ...serve });
  return { ...backend, ...renderScreens([{ path: '/staff/traceability/events', element: screenWithLink }], entry, backend.fetch, [role]) };
}
const address = () => screen.getByText(/^Dirección: /).textContent;
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const ready = () => screen.findByText('Mostrando 1–4 de 4 eventos');
/** An export that wrongly started would be over by the time a check of the whole ledger is, so its absence means something. */
async function nothingExported(log: () => readonly string[]) {
  await import('./saveFile');
  press('Verificar integridad');
  await screen.findByText('El registro está íntegro');
  expect(log().filter((call) => call.startsWith('/events/export'))).toEqual([]);
  expect(saveFile).not.toHaveBeenCalled();
}
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(TRACE_NOW));
  saveFile.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('StaffLedger', () => {
  it('lists the events, the last one recorded first, in words and with their position', async () => {
    const { log } = open();
    expect(screen.getByRole('heading', { level: 1, name: 'Registro de eventos' })).toBeDefined();
    await ready();

    expect(log()).toEqual(['/events?page=0&size=20']);
    const items = within(screen.getByRole('list', { name: 'Eventos' })).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(within(items[0]).getByText('Unidad descartada')).toBeDefined();
    expect(items[0].textContent).toContain('Posición 141');
    expect(items[0].textContent).toContain('inventory.unit.discarded');
    expect(items[0].textContent).toContain('ms-inventory');
    expect(screen.getByRole('link', { name: 'Volver a la trazabilidad' }).getAttribute('href')).toBe('/staff/traceability');
  });

  it('shows the content and the hashes of an event on demand', async () => {
    open();
    await ready();
    const item = within(screen.getByRole('list', { name: 'Eventos' })).getAllByRole('listitem')[0];

    const details = within(item).getByText('Ver contenido y huella').closest('details')!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain(LEDGER_EVENTS[0].hash);
    expect(details.textContent).toContain('"reason": "DAMAGED"');
  });

  it('filters by type, identifier and dates, and keeps in the address all but the identifier, which may be of a donor', async () => {
    const { log } = open();
    await ready();

    type('Tipo de evento', 'inventory.unit.discarded');
    type('Identificador de la entidad', ` ${CHAIN_DISCARDED.unitId} `);
    type('Desde', '2026-12-13');
    type('Hasta', '2026-12-14');
    expect(log()).toHaveLength(1);
    press('Filtrar');

    await screen.findByText('Mostrando 1–1 de 1 evento');
    expect(log().at(-1)).toBe(`/events?eventType=inventory.unit.discarded&aggregateId=${CHAIN_DISCARDED.unitId}&from=2026-12-13&to=2026-12-14&page=0&size=20`);
    expect(address()).toBe(`Dirección: /staff/traceability/events?tipo=inventory.unit.discarded&desde=2026-12-13&hasta=2026-12-14`);

    press('Limpiar');
    await ready();
    for (const label of ['Desde', 'Identificador de la entidad']) expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe('');
  });

  it('refuses dates in the wrong order before calling the service, and ignores an address that is not a date', async () => {
    const { log } = open({}, '/staff/traceability/events?desde=ayer');
    await ready();
    type('Desde', '2026-12-14');
    type('Hasta', '2026-12-13');
    press('Filtrar');

    expect(screen.getByText('La fecha final no puede ser anterior a la inicial.')).toBeDefined();
    expect(log()).toEqual(['/events?page=0&size=20']);
  });

  it('follows an address that changes by itself: the form says what is on screen', async () => {
    open();
    await ready();
    type('Desde', '2026-12-01');

    fireEvent.click(screen.getByRole('link', { name: 'Otro filtro' }));

    await screen.findByText('Mostrando 1–1 de 1 evento');
    expect((screen.getByLabelText('Tipo de evento') as HTMLSelectElement).value).toBe('inventory.unit.discarded');
    expect((screen.getByLabelText('Desde') as HTMLInputElement).value).toBe('2026-12-13');
  });

  it('moves through the pages without losing the filters', async () => {
    const page = (number: number) => ({ items: [{ ...LEDGER_EVENTS[0], position: 200 - number }], page: number, size: 20, totalItems: 21, totalPages: 2 });
    const { log } = open({ intercept: (path, query) => (path.endsWith('/events') ? Response.json(page(Number(query.get('page')))) : undefined) }, '/staff/traceability/events?desde=2026-12-13');
    await screen.findByText(/^Posición 200/);

    press('Siguiente');

    await screen.findByText(/^Posición 199/);
    expect(log().at(-1)).toBe('/events?from=2026-12-13&page=1&size=20');
    expect(address()).toBe('Dirección: /staff/traceability/events?desde=2026-12-13&pagina=2');
  });

  it('says when no event matches', async () => {
    open({}, '/staff/traceability/events?tipo=notifications.notification.sent');

    expect(await screen.findByText('No hay eventos')).toBeDefined();
  });

  it('checks the whole ledger and says in words that it is intact', async () => {
    const { log } = open();
    await ready();

    press('Verificar integridad');

    expect(await screen.findByText('El registro está íntegro')).toBeDefined();
    expect(screen.getByText(/Se revisaron 141 eventos/)).toBeDefined();
    expect(log().slice(1)).toEqual(['/integrity?fromPosition=1', '/integrity?fromPosition=101']);
  });

  it('shows the first altered position, announced, with why', async () => {
    open({ broken: true });
    await ready();

    press('Verificar integridad');

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('El registro fue alterado');
    expect(alert.textContent).toContain('Primera posición alterada: 132. El contenido del evento no coincide con su huella.');
    expect(alert.querySelector('svg')).not.toBeNull();
  });

  it('never calls an unfinished check intact', async () => {
    open({ intercept: (path) => (path.endsWith('/integrity') ? Response.json({ valid: true, finished: false, checkedRows: 100, lastPosition: 141, nextPosition: null, checkedAt: TRACE_NOW }) : undefined) });
    await ready();

    press('Verificar integridad');

    expect(await screen.findByText('La verificación no terminó')).toBeDefined();
    expect(screen.queryByText('El registro está íntegro')).toBeNull();
  });

  it('explains a check that failed and lets it be repeated', async () => {
    let down = true;
    open({ intercept: (path) => (path.endsWith('/integrity') && down ? gateway(503) : undefined) });
    await ready();

    press('Verificar integridad');
    expect(await screen.findByText('No pudimos verificar el registro')).toBeDefined();

    down = false;
    press('Verificar integridad');
    expect(await screen.findByText('El registro está íntegro')).toBeDefined();
    expect(screen.queryByText('No pudimos verificar el registro')).toBeNull();
  });

  it('exports the filtered events with both dates, and says so', async () => {
    const { log } = open({}, '/staff/traceability/events?tipo=inventory.unit.discarded&desde=2026-12-01&hasta=2026-12-14');
    await screen.findByText('Mostrando 1–1 de 1 evento');

    press('Exportar CSV');

    expect(await screen.findByText('Archivo descargado.')).toBeDefined();
    expect(log().at(-1)).toBe('/events/export?eventType=inventory.unit.discarded&from=2026-12-01&to=2026-12-14');
    expect(saveFile).toHaveBeenCalledTimes(1);
    expect(saveFile.mock.calls[0][0].fileName).toBe('yawar-events-2026-12-01-2026-12-14.csv');
  });

  it.each([
    ['', 'Elige las dos fechas para exportar.'],
    ['?desde=2026-11-01&hasta=2026-12-14', 'El rango no puede superar 31 días.'],
  ])('does not call the service to export with «%s»', async (query, text) => {
    const { log } = open({}, `/staff/traceability/events${query}`);
    await ready();

    press('Exportar CSV');

    expect(screen.getByText(text)).toBeDefined();
    await nothingExported(log);
  });

  it('asks to apply the dates that are typed but not applied, instead of exporting other ones', async () => {
    const { log } = open({}, '/staff/traceability/events?desde=2026-12-01&hasta=2026-12-14');
    await ready();
    type('Hasta', '2026-12-10');

    press('Exportar CSV');

    expect(screen.getByText('Pulsa Filtrar para aplicar los cambios antes de exportar.')).toBeDefined();
    await nothingExported(log);
  });

  it('exports once however many times the button is pressed', async () => {
    let answer: (response: Response) => void = () => {};
    const { log } = open({ intercept: (path) => (path.endsWith('/export') ? new Promise<Response>((resolve) => (answer = resolve)) : undefined) }, '/staff/traceability/events?desde=2026-12-01&hasta=2026-12-14');
    await ready();

    press('Exportar CSV');
    press('Exportar CSV');
    await waitFor(() => expect(log()).toHaveLength(2));
    answer(new Response('"position"'));

    await screen.findByText('Archivo descargado.');
    expect(log()).toHaveLength(2);
    expect(saveFile).toHaveBeenCalledTimes(1);
  });

  it('explains an export that failed', async () => {
    open({ intercept: (path) => (path.endsWith('/export') ? gateway(429, { 'Retry-After': '42' }) : undefined) }, '/staff/traceability/events?desde=2026-12-01&hasta=2026-12-14');
    await ready();

    press('Exportar CSV');

    expect(await screen.findByText('No pudimos exportar los eventos')).toBeDefined();
    expect(button('Exportar CSV').disabled).toBe(false);
  });

  it.each([
    [401, 'Ingresar de nuevo'],
    [403, null],
    [429, null],
    [503, 'Reintentar'],
  ])('explains a %i of the list and offers what helps', async (status, name) => {
    open({ intercept: () => gateway(status, status === 429 ? { 'Retry-After': '42' } : {}) });

    expect(await screen.findByText('No pudimos cargar los eventos')).toBeDefined();
    for (const option of ['Ingresar de nuevo', 'Reintentar']) expect(screen.queryByRole('button', { name: option }) !== null, option).toBe(option === name);
  });
});
