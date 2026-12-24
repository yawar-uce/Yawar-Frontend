import type { Role } from '@yawar/shared';
import type { Unit } from '@yawar/shared/inventory';
import { FRIDGE_RED } from '@yawar/shared/testing/coldChain';
import {
  EXCURSION_ID,
  FRIDGE_ID,
  HISTORY_EXCURSION,
  INVENTORY_NOW,
  PROBLEM_IF_MATCH_REQUIRED_UNIT,
  PROBLEM_INVALID_NOTE,
  PROBLEM_INVALID_TRANSITION,
  PROBLEM_INVENTORY_CONCURRENT_CHANGE,
  PROBLEM_UNIT_EXPIRED,
  STAFF_ACTOR,
  statusChange,
  UNIT_AVAILABLE, UNIT_DISCARDED, UNIT_EXPIRED, UNIT_QUARANTINE_TYPED, UNIT_RESERVED,
  UNIT_UNTYPED,
} from '@yawar/shared/testing/inventory';
import { createInventoryBackend, gateway, problem, type Sent, type Serve } from '@yawar/shared/testing/inventoryBackend';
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
    // The chain of the unit in the traceability is for the same three roles (HU-38).
    expect((await screen.findByRole('link', { name: 'Ver la trazabilidad de la unidad' })).getAttribute('href')).toBe(`/staff/traceability/units/${UNIT_AVAILABLE.id}`);
    expect(screen.getByRole('link', { name: 'Volver a las unidades' }).getAttribute('href')).toBe('/staff/inventory/units');
    expect(screen.getByText('Cargando la unidad…')).toBeDefined();
    await ready(UNIT_AVAILABLE);
  });

  it('reads the unit by its id and shows its data, with the status as words', async () => {
    const { requests } = open(UNIT_AVAILABLE);
    await ready(UNIT_AVAILABLE);

    // The unit first; its history is a read of its own, made once the unit is on screen.
    await waitFor(() => expect(requests()).toEqual([`GET /units/${UNIT_AVAILABLE.id}`, `GET /units/${UNIT_AVAILABLE.id}/history?page=0&size=10`]));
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
    expect(within(alert).getByText('Unidad no encontrada. No existe una unidad de sangre con ese id.')).toBeDefined();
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

/** The names of the buttons of the actions section (the ones that write). */
const actionButtons = () => within(screen.getByRole('region', { name: 'Acciones' })).queryAllByRole('button').map((button) => button.textContent);

describe('StaffUnitDetail: who may change a unit', () => {
  it('offers logistics to quarantine or discard an available unit, not to release it', async () => {
    open(UNIT_AVAILABLE);
    await ready(UNIT_AVAILABLE);

    expect(actionButtons()).toEqual(['Poner en cuarentena', 'Descartar unidad']);
  });

  it('offers logistics to release or discard a unit in quarantine', async () => {
    open(UNIT_UNTYPED);
    await ready(UNIT_UNTYPED);

    expect(actionButtons()).toEqual(['Liberar unidad', 'Descartar unidad']);
  });

  it('does not offer to release a unit in quarantine that is past its expiry', async () => {
    open(UNIT_EXPIRED, { units: [{ ...UNIT_EXPIRED, status: 'QUARANTINE' }] });
    await ready(UNIT_EXPIRED);

    expect(actionButtons()).toEqual(['Descartar unidad']);
    expect(screen.getByText('Una unidad caducada no se puede liberar.')).toBeDefined();
  });

  it('offers nothing for a unit that left the stock, and says why', async () => {
    open(UNIT_DISCARDED);
    await ready(UNIT_DISCARDED);

    expect(actionButtons()).toEqual([]);
    expect(screen.getByText('Esta unidad ya no admite cambios de estado.')).toBeDefined();
  });

  it.each([['administrator'], ['auditor']] as const)('hides every write from %s and says the role only reads', async (role) => {
    open(UNIT_UNTYPED, {}, [role]);
    await ready(UNIT_UNTYPED);

    expect(screen.queryByRole('region', { name: 'Acciones' })).toBeNull();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Actualizar']);
    expect(screen.getByText('Tu rol solo permite consultar: no puedes cambiar el estado de las unidades.')).toBeDefined();
  });

  it('shows the actions to an account that is both auditor and logistics', async () => {
    open(UNIT_AVAILABLE, {}, ['auditor', 'logistics']);
    await ready(UNIT_AVAILABLE);

    expect(actionButtons()).toEqual(['Poner en cuarentena', 'Descartar unidad']);
  });
});

const pressAction = (name: string) => fireEvent.click(within(screen.getByRole('region', { name: 'Acciones' })).getByRole('button', { name }));
/** The dialog of an action and its confirm button (the button of the dialog, not the one of the page). */
const dialog = () => screen.findByRole('dialog');
const confirmIn = (box: HTMLElement, name: string) => fireEvent.click(within(box).getByRole('button', { name }));

describe('StaffUnitDetail: quarantine', () => {
  it('asks for confirmation first: the dialog says what will happen and nothing is sent yet', async () => {
    const { writes } = open(UNIT_AVAILABLE);
    await ready(UNIT_AVAILABLE);

    pressAction('Poner en cuarentena');

    const box = await dialog();
    expect(within(box).getByRole('heading', { name: 'Poner en cuarentena c1000002' })).toBeDefined();
    expect(within(box).getByText('La unidad quedará bloqueada: no se podrá reservar ni despachar hasta que se libere.')).toBeDefined();
    expect(writes()).toEqual([]);
  });

  it('sends nothing when the dialog is cancelled', async () => {
    const { writes } = open(UNIT_AVAILABLE);
    await ready(UNIT_AVAILABLE);
    pressAction('Poner en cuarentena');

    confirmIn(await dialog(), 'Cancelar');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(writes()).toEqual([]);
    expect(value('Estado').textContent).toBe('Disponible');
  });

  it('sends the PATCH with the ETag of the read in If-Match, then shows the new status and says it worked', async () => {
    const { writes, requests } = open(UNIT_AVAILABLE);
    await ready(UNIT_AVAILABLE);
    pressAction('Poner en cuarentena');

    confirmIn(await dialog(), 'Poner en cuarentena');

    expect(await screen.findByText('Unidad puesta en cuarentena.')).toBeDefined();
    expect(writes()).toEqual([expect.objectContaining({ method: 'PATCH', path: `/api/v1/units/${UNIT_AVAILABLE.id}/state`, body: { status: 'QUARANTINE' }, ifMatch: '"3"' })]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(value('Estado').textContent).toBe('En cuarentena');
    expect(actionButtons()).toEqual(['Liberar unidad', 'Descartar unidad']);
    // The answer of the write is the new state of the unit: it is not read again.
    expect(requests().filter((line) => line === `GET /units/${UNIT_AVAILABLE.id}`)).toHaveLength(1);
  });

  it('ignores a second press while the request is out, and cannot be dismissed meanwhile', async () => {
    let answer: (() => void) | undefined;
    const held = new Promise<undefined>((resolve) => {
      answer = () => resolve(undefined);
    });
    const { writes } = open(UNIT_AVAILABLE, { intercept: (sent) => (sent.method === 'PATCH' ? held : undefined) });
    await ready(UNIT_AVAILABLE);
    pressAction('Poner en cuarentena');
    const box = await dialog();

    confirmIn(box, 'Poner en cuarentena');
    const busy = await within(box).findByRole('button', { name: 'Guardando…' });
    fireEvent.click(busy);
    fireEvent.click(within(box).getByRole('button', { name: 'Cancelar' }));

    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect((within(box).getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(box).getByRole('button', { name: 'Cerrar diálogo' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('dialog')).toBeDefined();
    answer?.();
    await screen.findByText('Unidad puesta en cuarentena.');
    expect(writes()).toHaveLength(1);
  });
});

describe('StaffUnitDetail: discard', () => {
  const openDiscard = async (serve: Serve = {}) => {
    const backend = open(UNIT_AVAILABLE, serve);
    await ready(UNIT_AVAILABLE);
    pressAction('Descartar unidad');
    return { ...backend, box: await dialog() };
  };

  it('warns that it cannot be undone and offers the five reasons in Spanish, never «Caducada»', async () => {
    const { box } = await openDiscard();

    expect(within(box).getByText('Descartar una unidad es definitivo: no se puede deshacer.')).toBeDefined();
    const options = within(within(box).getByLabelText(/^Motivo del descarte/)).getAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual(['Elige un motivo', 'Ruptura de la cadena de frío', 'Bolsa dañada', 'Contaminada', 'No superó el tamizaje', 'Otro motivo']);
    expect(within(box).getByLabelText('Nota')).toBeDefined();
  });

  it('requires the reason: without one it says so and sends nothing', async () => {
    const { box, writes } = await openDiscard();

    confirmIn(box, 'Descartar unidad');

    expect(await within(box).findByText('Elige el motivo del descarte.')).toBeDefined();
    expect(within(box).getByLabelText(/^Motivo del descarte/).getAttribute('aria-invalid')).toBe('true');
    expect(writes()).toEqual([]);
  });

  it('refuses a note longer than 200 characters without sending it', async () => {
    const { box, writes } = await openDiscard();
    fireEvent.change(within(box).getByLabelText(/^Motivo del descarte/), { target: { value: 'OTHER' } });
    fireEvent.change(within(box).getByLabelText('Nota'), { target: { value: 'x'.repeat(201) } });

    confirmIn(box, 'Descartar unidad');

    expect(await within(box).findByText('La nota admite como máximo 200 caracteres.')).toBeDefined();
    expect(writes()).toEqual([]);
  });

  it('sends the reason and the note with If-Match, then shows the unit discarded with no action left', async () => {
    const { box, writes } = await openDiscard();
    fireEvent.change(within(box).getByLabelText(/^Motivo del descarte/), { target: { value: 'DAMAGED' } });
    fireEvent.change(within(box).getByLabelText('Nota'), { target: { value: '  Bolsa rota  ' } });

    confirmIn(box, 'Descartar unidad');

    expect(await screen.findByText('Unidad descartada.')).toBeDefined();
    expect(writes()).toEqual([
      expect.objectContaining({ method: 'PATCH', path: `/api/v1/units/${UNIT_AVAILABLE.id}/state`, body: { status: 'DISCARDED', reason: 'DAMAGED', note: 'Bolsa rota' }, ifMatch: '"3"' }),
    ]);
    expect(value('Estado').textContent).toBe('Descartada');
    expect(value('Motivo del descarte').textContent).toBe('Bolsa dañada');
    expect(value('Nota del descarte').textContent).toBe('Bolsa rota');
    expect(actionButtons()).toEqual([]);
  });

  it('leaves an empty note out of the request', async () => {
    const { box, writes } = await openDiscard();
    fireEvent.change(within(box).getByLabelText(/^Motivo del descarte/), { target: { value: 'CONTAMINATED' } });

    confirmIn(box, 'Descartar unidad');

    await screen.findByText('Unidad descartada.');
    expect(writes()[0].body).toEqual({ status: 'DISCARDED', reason: 'CONTAMINATED' });
  });

  it('uses the NEW ETag of the last write: quarantine first ("3"), then discard with "4"', async () => {
    const { writes } = open(UNIT_AVAILABLE);
    await ready(UNIT_AVAILABLE);
    pressAction('Poner en cuarentena');
    confirmIn(await dialog(), 'Poner en cuarentena');
    await screen.findByText('Unidad puesta en cuarentena.');

    pressAction('Descartar unidad');
    const box = await dialog();
    fireEvent.change(within(box).getByLabelText(/^Motivo del descarte/), { target: { value: 'COLD_CHAIN_BREACH' } });
    confirmIn(box, 'Descartar unidad');

    await screen.findByText('Unidad descartada.');
    expect(writes().map((write) => write.ifMatch)).toEqual(['"3"', '"4"']);
  });
});

describe('StaffUnitDetail: release', () => {
  const openRelease = async (unit: Unit, serve: Serve = {}) => {
    const backend = open(unit, serve);
    await ready(unit);
    pressAction('Liberar unidad');
    return { ...backend, box: await dialog() };
  };

  it('asks for the blood type of a unit that has none, and offers the fridges of the cold chain', async () => {
    const { box } = await openRelease(UNIT_UNTYPED);

    const type = within(box).getByLabelText(/^Tipo de sangre/);
    expect(type.hasAttribute('required')).toBe(true);
    expect(within(type).getAllByRole('option').map((option) => option.textContent)).toEqual(['Elige el tipo de sangre', 'O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+']);
    expect(await within(box).findByRole('option', { name: FRIDGE_RED.label })).toBeDefined();
    expect(within(box).getByText('La unidad saldrá de cuarentena y contará como disponible.')).toBeDefined();
  });

  it('requires the blood type the first time: without it nothing is sent', async () => {
    const { box, writes } = await openRelease(UNIT_UNTYPED);

    confirmIn(box, 'Liberar unidad');

    expect(await within(box).findByText('Confirma el tipo de sangre: la unidad aún no lo tiene.')).toBeDefined();
    expect(writes()).toEqual([]);
  });

  it('sends the blood type and the fridge with If-Match, then shows the unit available and typed', async () => {
    const { box, writes } = await openRelease(UNIT_UNTYPED);
    await within(box).findByRole('option', { name: FRIDGE_RED.label });
    fireEvent.change(within(box).getByLabelText(/^Tipo de sangre/), { target: { value: 'O_NEG' } });
    fireEvent.change(within(box).getByLabelText('Refrigerador'), { target: { value: FRIDGE_RED.id } });

    confirmIn(box, 'Liberar unidad');

    expect(await screen.findByText('Unidad liberada: ya está disponible.')).toBeDefined();
    expect(writes()).toEqual([
      expect.objectContaining({ method: 'POST', path: `/api/v1/units/${UNIT_UNTYPED.id}/release`, body: { bloodType: 'O_NEG', fridgeId: FRIDGE_RED.id }, ifMatch: '"1"' }),
    ]);
    expect(value('Estado').textContent).toBe('Disponible');
    expect(value('Tipo de sangre').textContent).toBe('O-');
    expect(actionButtons()).toEqual(['Poner en cuarentena', 'Descartar unidad']);
  });

  it('sends {} for a unit that already has its blood type when nothing is changed', async () => {
    const { box, writes } = await openRelease(UNIT_QUARANTINE_TYPED);

    expect(within(box).getByLabelText(/^Tipo de sangre/).hasAttribute('required')).toBe(false);
    expect(within(box).getByText('Tipo actual: B+. Déjalo así para mantenerlo.')).toBeDefined();
    confirmIn(box, 'Liberar unidad');

    await screen.findByText('Unidad liberada: ya está disponible.');
    expect(writes()[0]).toMatchObject({ method: 'POST', body: {}, ifMatch: '"2"' });
    expect(value('Tipo de sangre').textContent).toBe('B+');
  });

  it('still releases when the fridges cannot be read: the fridge is optional', async () => {
    const { box, writes } = await openRelease(UNIT_UNTYPED, { intercept: (sent) => (sent.path === '/api/v1/fridges' ? gateway(403) : undefined) });

    expect(await within(box).findByText('No pudimos leer los refrigeradores. Puedes liberar la unidad sin indicar uno.')).toBeDefined();
    fireEvent.change(within(box).getByLabelText(/^Tipo de sangre/), { target: { value: 'A_POS' } });
    confirmIn(box, 'Liberar unidad');

    await screen.findByText('Unidad liberada: ya está disponible.');
    expect(writes()[0].body).toEqual({ bloodType: 'A_POS' });
  });
});

/** Answers every write with `response`; the reads go to the simulated API. */
const rejectWrites = (response: () => Response) => ({ intercept: (sent: Sent) => (sent.method === 'GET' ? undefined : response()) });

describe('StaffUnitDetail: a write the service rejects', () => {
  it('shows an invalid-unit-transition with the title and the detail of the service, and keeps the dialog open', async () => {
    const { writes } = open(UNIT_AVAILABLE, rejectWrites(() => problem(PROBLEM_INVALID_TRANSITION)));
    await ready(UNIT_AVAILABLE);
    pressAction('Poner en cuarentena');
    const box = await dialog();

    confirmIn(box, 'Poner en cuarentena');

    const alert = await within(box).findByRole('alert');
    expect(within(alert).getByText('Cambio de estado no permitido')).toBeDefined();
    expect(within(alert).getByText('La unidad no puede pasar a ese estado desde su estado actual.')).toBeDefined();
    expect(writes()).toHaveLength(1);
    expect(screen.queryByText('Unidad puesta en cuarentena.')).toBeNull();
    // The button is back: the request is over.
    expect(within(box).getByRole('button', { name: 'Poner en cuarentena' }).getAttribute('aria-busy')).not.toBe('true');
    expect(value('Estado').textContent).toBe('Disponible');
  });

  it('shows a unit-expired rejection on the page, reads the unit again and withdraws the release', async () => {
    const backend = open(UNIT_UNTYPED, rejectWrites(() => problem(PROBLEM_UNIT_EXPIRED)));
    await ready(UNIT_UNTYPED);
    pressAction('Liberar unidad');
    const box = await dialog();
    fireEvent.change(within(box).getByLabelText(/^Tipo de sangre/), { target: { value: 'O_NEG' } });
    // The unit expired while the dialog was open: the server knows, the screen does not yet.
    backend.change(UNIT_UNTYPED.id, { expired: true });

    confirmIn(box, 'Liberar unidad');

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Unidad caducada')).toBeDefined();
    expect(within(alert).getByText(/La unidad ya caducó y no se puede liberar ni entregar\./)).toBeDefined();
    expect(within(alert).getByText(/La acción ya no está disponible para esta unidad\./)).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(backend.requests().filter((line) => line === `GET /units/${UNIT_UNTYPED.id}`)).toHaveLength(2);
    expect(screen.getByText('Esta unidad está caducada.')).toBeDefined();
    expect(actionButtons()).toEqual(['Descartar unidad']);
    expect(screen.queryByText('Unidad liberada: ya está disponible.')).toBeNull();
  });

  it('shows a generic message for a code this version does not know, not the text it cannot vouch for', async () => {
    const unknown = { type: 'https://yawar.ec/problems/unit-recalled', title: 'Unit recalled', status: 422, detail: 'Batch 7 was recalled.' };
    open(UNIT_AVAILABLE, rejectWrites(() => problem(unknown)));
    await ready(UNIT_AVAILABLE);
    pressAction('Poner en cuarentena');
    const box = await dialog();

    confirmIn(box, 'Poner en cuarentena');

    const alert = await within(box).findByRole('alert');
    expect(within(alert).getByText('No se pudo completar la acción.')).toBeDefined();
    expect(within(alert).getByText('El servicio respondió algo que esta versión de la aplicación no reconoce (código unit-recalled). Recarga la página e inténtalo de nuevo.')).toBeDefined();
    expect(within(alert).queryByText(/recalled\./)).toBeNull();
    expect(value('Estado').textContent).toBe('Disponible');
  });
});

describe('StaffUnitDetail: null or missing fields never break the screen', () => {
  const reject = async (response: () => Response) => {
    const backend = open(UNIT_AVAILABLE, rejectWrites(response));
    await ready(UNIT_AVAILABLE);
    pressAction('Poner en cuarentena');
    const box = await dialog();
    confirmIn(box, 'Poner en cuarentena');
    return { ...backend, alert: await within(box).findByRole('alert') };
  };
  const raw = (body: string, status: number, type = 'application/problem+json') => new Response(body, { status, headers: { 'Content-Type': type } });

  it('shows a fixed text for a known code whose title, detail, fields, from and to are null', async () => {
    const { alert } = await reject(() =>
      raw(JSON.stringify({ type: 'https://yawar.ec/problems/invalid-unit-transition', title: null, status: 409, detail: null, instance: null, fields: null, from: null, to: null, reason: null }), 409),
    );

    expect(within(alert).getByText('No se pudo completar la acción.')).toBeDefined();
    expect(alert.textContent).not.toMatch(/null|undefined/);
    expect(value('Estado').textContent).toBe('Disponible');
  });

  it('shows a fixed text when every member of the problem is null', async () => {
    const { alert } = await reject(() => raw(JSON.stringify({ type: null, title: null, status: null, detail: null }), 422));

    expect(within(alert).getByText('No se pudo completar la acción.')).toBeDefined();
    expect(alert.textContent).not.toMatch(/null|undefined/);
  });

  it.each([
    ['an empty object', '{}', 'application/problem+json'],
    ['the JSON null', 'null', 'application/problem+json'],
    ['an empty body', '', 'application/problem+json'],
    ['a page that is not JSON', '<html><body>Bad Gateway</body></html>', 'text/html'],
  ])('shows a fixed text when the body of the rejection is %s', async (_label, body, type) => {
    const { alert } = await reject(() => raw(body, 422, type));

    expect(within(alert).getByText('No se pudo completar la acción.')).toBeDefined();
    expect(alert.textContent).not.toMatch(/null|undefined|html/);
  });

  it('marks no field and shows the text of the service when an invalid request names no fields (null)', async () => {
    const { alert } = await reject(() => raw(JSON.stringify({ type: 'https://yawar.ec/problems/invalid-request', title: 'Datos no válidos', status: 400, detail: 'Revisa los datos enviados.', fields: null }), 400));

    expect(within(alert).getByText('Datos no válidos')).toBeDefined();
    expect(within(alert).getByText('Revisa los datos enviados.')).toBeDefined();
  });

  it('reads a unit whose nullable members are absent instead of null', async () => {
    const { id, donationId, bankId, component, status, collectedAt, expiresAt, expired, version } = UNIT_UNTYPED;
    const bare = { id, donationId, bankId, component, status, collectedAt, expiresAt, expired, version } as Unit;
    open(UNIT_UNTYPED, { units: [bare] });
    await ready(UNIT_UNTYPED);

    expect(value('Tipo de sangre').textContent).toBe('Sin tipificar');
    expect(value('Refrigerador').textContent).toBe('Sin asignar');
    expect(screen.queryByText('Reserva')).toBeNull();
    expect(screen.queryByText('Motivo del descarte')).toBeNull();
    expect(actionButtons()).toEqual(['Liberar unidad', 'Descartar unidad']);
  });

  it('reads a unit whose ETag header the browser cannot see: the version of the body is sent in If-Match', async () => {
    const { writes } = open(UNIT_AVAILABLE, {
      intercept: (sent) => (sent.method === 'GET' && sent.path === `/api/v1/units/${UNIT_AVAILABLE.id}` ? Response.json(UNIT_AVAILABLE) : undefined),
    });
    await ready(UNIT_AVAILABLE);
    pressAction('Poner en cuarentena');

    confirmIn(await dialog(), 'Poner en cuarentena');

    await screen.findByText('Unidad puesta en cuarentena.');
    expect(writes()[0].ifMatch).toBe('"3"');
  });
});

describe('StaffUnitDetail: concurrency', () => {
  const unitReads = (requests: () => string[]) => requests().filter((line) => line === `GET /units/${UNIT_AVAILABLE.id}`).length;

  it('after a 412 says «La unidad cambió, se recargaron los datos.», reads the unit again and lets the action be repeated with the new ETag', async () => {
    const backend = open(UNIT_AVAILABLE);
    await ready(UNIT_AVAILABLE);
    pressAction('Poner en cuarentena');
    const box = await dialog();
    // Somebody else moved the unit to another fridge: its version is 4 now, the screen still holds "3".
    backend.change(UNIT_AVAILABLE.id, { fridgeId: null });

    confirmIn(box, 'Poner en cuarentena');

    const alert = await within(box).findByRole('alert');
    expect(within(alert).getByText('La unidad cambió, se recargaron los datos.')).toBeDefined();
    expect(unitReads(backend.requests)).toBe(2);
    expect(value('Refrigerador').textContent).toBe('Sin asignar');
    expect(value('Estado').textContent).toBe('Disponible');

    confirmIn(box, 'Poner en cuarentena');

    await screen.findByText('Unidad puesta en cuarentena.');
    expect(backend.writes().map((write) => write.ifMatch)).toEqual(['"3"', '"4"']);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('after a 412 closes the dialog and says so on the page when the fresh unit no longer admits the action', async () => {
    const backend = open(UNIT_AVAILABLE);
    await ready(UNIT_AVAILABLE);
    pressAction('Poner en cuarentena');
    const box = await dialog();
    backend.change(UNIT_AVAILABLE.id, { status: 'DISCARDED', discardReason: 'DAMAGED' });

    confirmIn(box, 'Poner en cuarentena');

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('La unidad cambió, se recargaron los datos.')).toBeDefined();
    expect(within(alert).getByText(/La acción ya no está disponible para esta unidad\./)).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(value('Estado').textContent).toBe('Descartada');
    expect(backend.writes()).toHaveLength(1);
  });

  it('after a 409 concurrent-change shows the text of the service and repeats the same request, without reading again', async () => {
    let first = true;
    const backend = open(UNIT_AVAILABLE, {
      intercept: (sent) => {
        if (sent.method === 'GET' || !first) return undefined;
        first = false;
        return problem(PROBLEM_INVENTORY_CONCURRENT_CHANGE);
      },
    });
    await ready(UNIT_AVAILABLE);
    pressAction('Poner en cuarentena');
    const box = await dialog();

    confirmIn(box, 'Poner en cuarentena');
    const alert = await within(box).findByRole('alert');
    expect(within(alert).getByText('Cambio simultáneo')).toBeDefined();
    expect(within(alert).getByText('Los datos cambiaban al mismo tiempo y no se guardó nada. Repite la operación.')).toBeDefined();
    confirmIn(box, 'Poner en cuarentena');

    await screen.findByText('Unidad puesta en cuarentena.');
    expect(backend.writes().map((write) => write.ifMatch)).toEqual(['"3"', '"3"']);
    expect(unitReads(backend.requests)).toBe(1);
  });

  it('treats a 428 as a bug of the client: it is logged for developers and the person gets a plain text', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    open(UNIT_AVAILABLE, rejectWrites(() => problem(PROBLEM_IF_MATCH_REQUIRED_UNIT)));
    await ready(UNIT_AVAILABLE);
    pressAction('Poner en cuarentena');
    const box = await dialog();

    confirmIn(box, 'Poner en cuarentena');

    const alert = await within(box).findByRole('alert');
    expect(within(alert).getByText('No pudimos enviar la solicitud.')).toBeDefined();
    expect(within(alert).queryByText(/If-Match|versión/)).toBeNull();
    expect(log).toHaveBeenCalledWith('[inventory] client bug in PATCH /units/{id}/state (QUARANTINE): status 428, code if-match-required');
    log.mockRestore();
  });
});

describe('StaffUnitDetail: the gateway refuses or loses a write', () => {
  /** Opens the quarantine dialog over an API whose FIRST write gets `response`; later writes reach the simulated API. */
  const failOnce = async (response: () => Response, before?: (backend: ReturnType<typeof open>) => void) => {
    let first = true;
    const backend = open(UNIT_AVAILABLE, {
      intercept: (sent) => {
        if (sent.method === 'GET' || !first) return undefined;
        first = false;
        return response();
      },
    });
    await ready(UNIT_AVAILABLE);
    pressAction('Poner en cuarentena');
    const box = await dialog();
    before?.(backend);
    confirmIn(box, 'Poner en cuarentena');
    return { ...backend, box };
  };
  const unitReads = (requests: () => string[]) => requests().filter((line) => line === `GET /units/${UNIT_AVAILABLE.id}`).length;

  it('401: says the session expired and offers to sign in again, coming back to this unit', async () => {
    const { box, auth } = await failOnce(() => gateway(401));

    const alert = await within(box).findByRole('alert');
    expect(within(alert).getByText('Tu sesión expiró.')).toBeDefined();
    fireEvent.click(within(box).getByRole('button', { name: 'Ingresar de nuevo' }));

    expect(auth.login).toHaveBeenCalledWith(`/staff/inventory/units/${UNIT_AVAILABLE.id}`);
    expect(within(box).queryByRole('button', { name: 'Poner en cuarentena' })).toBeNull();
  });

  it('403: says there is no permission and offers no way to repeat', async () => {
    const { box, writes } = await failOnce(() => gateway(403));

    const alert = await within(box).findByRole('alert');
    expect(within(alert).getByText('Sin permiso')).toBeDefined();
    expect(within(box).queryByRole('button', { name: 'Poner en cuarentena' })).toBeNull();
    expect(within(box).getByRole('button', { name: 'Cerrar' })).toBeDefined();
    expect(writes()).toHaveLength(1);
  });

  it('429: respects Retry-After: the button is disabled and counts down until the wait is over', async () => {
    const { box, writes } = await failOnce(() => gateway(429, { 'Retry-After': '2' }));

    const alert = await within(box).findByRole('alert');
    expect(within(alert).getByText('Demasiadas solicitudes en poco tiempo.')).toBeDefined();
    const waiting = within(box).getByRole('button', { name: 'Reintentar en 2 s' }) as HTMLButtonElement;
    expect(waiting.disabled).toBe(true);
    fireEvent.click(waiting);
    expect(writes()).toHaveLength(1);

    const again = await within(box).findByRole('button', { name: 'Poner en cuarentena' }, { timeout: 4000 });
    fireEvent.click(again);
    await screen.findByText('Unidad puesta en cuarentena.');
    expect(writes()).toHaveLength(2);
  });

  it('503: says the service is unavailable and nothing changed, and the same button retries', async () => {
    const { box, writes, requests } = await failOnce(() => gateway(503));

    const alert = await within(box).findByRole('alert');
    expect(within(alert).getByText('El servicio no está disponible.')).toBeDefined();
    expect(within(alert).getByText('No se hizo ningún cambio. Inténtalo de nuevo.')).toBeDefined();
    expect(unitReads(requests)).toBe(1);
    confirmIn(box, 'Poner en cuarentena');

    await screen.findByText('Unidad puesta en cuarentena.');
    expect(writes().map((write) => write.ifMatch)).toEqual(['"3"', '"3"']);
  });

  it('504: reads the unit again before letting the action be repeated; unchanged, the dialog stays', async () => {
    const { box, writes, requests } = await failOnce(() => gateway(504));

    const alert = await within(box).findByRole('alert');
    expect(within(alert).getByText('No sabemos si el cambio se guardó.')).toBeDefined();
    expect(unitReads(requests)).toBe(2);
    expect(value('Estado').textContent).toBe('Disponible');
    confirmIn(box, 'Poner en cuarentena');

    await screen.findByText('Unidad puesta en cuarentena.');
    expect(writes()).toHaveLength(2);
  });

  it('504 after the service DID apply the change: the reload shows it and the action is withdrawn, not repeated', async () => {
    const { writes } = await failOnce(
      () => gateway(504),
      (backend) => backend.change(UNIT_AVAILABLE.id, { status: 'QUARANTINE' }),
    );

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('No sabemos si el cambio se guardó.')).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(value('Estado').textContent).toBe('En cuarentena');
    expect(actionButtons()).toEqual(['Liberar unidad', 'Descartar unidad']);
    expect(writes()).toHaveLength(1);
  });

  it('marks the field an invalid-request names (fields[]) and shows the text of the service', async () => {
    open(UNIT_AVAILABLE, rejectWrites(() => problem(PROBLEM_INVALID_NOTE)));
    await ready(UNIT_AVAILABLE);
    pressAction('Descartar unidad');
    const box = await dialog();
    fireEvent.change(within(box).getByLabelText(/^Motivo del descarte/), { target: { value: 'OTHER' } });
    fireEvent.change(within(box).getByLabelText('Nota'), { target: { value: 'Nota' } });

    confirmIn(box, 'Descartar unidad');

    // Two alerts now: the summary of the rejection and the message under the field.
    expect(await within(box).findByText('Datos no válidos')).toBeDefined();
    expect(within(box).getByText('Revisa los datos enviados.')).toBeDefined();
    expect(within(box).getByLabelText('Nota').getAttribute('aria-invalid')).toBe('true');
    expect(within(box).getByText('El servicio no aceptó este dato. Revísalo.')).toBeDefined();
    expect(within(box).getByLabelText(/^Motivo del descarte/).getAttribute('aria-invalid')).not.toBe('true');
  });
});

/** The entries of the «Historial» section, once they are on screen. */
const historyItems = async () => within(await screen.findByRole('region', { name: 'Historial' })).findAllByRole('listitem');

describe('StaffUnitDetail: the history of a unit', () => {
  it('lists the changes oldest first: from which status to which, when in Ecuador time and who', async () => {
    open(UNIT_DISCARDED);
    await ready(UNIT_DISCARDED);

    const items = await historyItems();
    expect(items).toHaveLength(3);
    // The creation has no status before it.
    expect(items[0].textContent).toMatch(/^Estado inicial: En cuarentena/);
    expect(within(items[0]).getByText('25 de noviembre de 2026, 10:00').getAttribute('datetime')).toBe('2026-11-25T15:00:00Z');
    expect(within(items[0]).getByText('Sistema')).toBeDefined();
    // Never an arrow alone: the words «pasa a» are there for a screen reader.
    expect(items[1].textContent).toMatch(/^En cuarentena.*pasa a.*Disponible/);
    expect(within(items[1]).getByText('25 de noviembre de 2026, 12:00')).toBeDefined();
    expect(within(items[1]).getByText(`Personal · ${STAFF_ACTOR.slice(0, 8)}`)).toBeDefined();
    expect(items[2].textContent).toMatch(/^Disponible.*pasa a.*Descartada/);
  });

  it('shows the reason in Spanish and the note of a discard', async () => {
    open(UNIT_DISCARDED);
    await ready(UNIT_DISCARDED);

    const discard = (await historyItems())[2];
    expect(within(discard).getByText('Motivo: Bolsa dañada')).toBeDefined();
    expect(within(discard).getByText('Nota: Bolsa rota durante el traslado')).toBeDefined();
    // The changes without a reason or a note say nothing about them.
    expect(within(screen.getByRole('region', { name: 'Historial' })).getAllByText(/^(Motivo|Nota):/)).toHaveLength(2);
  });

  it('names a manual quarantine «Manual», with its note', async () => {
    open(UNIT_QUARANTINE_TYPED);
    await ready(UNIT_QUARANTINE_TYPED);

    const quarantine = (await historyItems())[2];
    expect(within(quarantine).getByText('Motivo: Manual')).toBeDefined();
    expect(within(quarantine).getByText('Nota: Revisión del etiquetado')).toBeDefined();
  });

  it('names a cold-chain excursion and links it to the refrigerator of the unit in the cold chain, for logistics', async () => {
    open(UNIT_AVAILABLE, { histories: { [UNIT_AVAILABLE.id]: HISTORY_EXCURSION } });
    await ready(UNIT_AVAILABLE);

    const items = await historyItems();
    expect(within(items[2]).getByText('Motivo: Excursión de cadena de frío')).toBeDefined();
    expect(within(items[3]).getByText('Motivo: Ruptura de la cadena de frío')).toBeDefined();
    expect(within(items[3]).getByText('Sistema')).toBeDefined();
    const links = within(screen.getByRole('region', { name: 'Historial' })).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(Array(2).fill(`Excursión ${EXCURSION_ID.slice(0, 8)} (ver en la cadena de frío)`));
    expect(links.map((link) => link.getAttribute('href'))).toEqual(Array(2).fill(`/staff/cold-chain?unidad=${FRIDGE_ID}`));
  });

  it.each([['administrator'], ['auditor']] as const)('names the excursion without a link for %s, who cannot open the cold chain', async (role) => {
    open(UNIT_AVAILABLE, { histories: { [UNIT_AVAILABLE.id]: HISTORY_EXCURSION } }, [role]);
    await ready(UNIT_AVAILABLE);

    const items = await historyItems();
    expect(within(items[3]).getByText(`Excursión ${EXCURSION_ID.slice(0, 8)}`)).toBeDefined();
    expect(within(screen.getByRole('region', { name: 'Historial' })).queryAllByRole('link')).toEqual([]);
  });

  it('names the excursion without a link when the unit has no refrigerator', async () => {
    open(UNIT_AVAILABLE, { units: [{ ...UNIT_AVAILABLE, fridgeId: null }], histories: { [UNIT_AVAILABLE.id]: HISTORY_EXCURSION } });
    await ready(UNIT_AVAILABLE);

    await historyItems();
    expect(within(screen.getByRole('region', { name: 'Historial' })).queryAllByRole('link')).toEqual([]);
  });

  it('names the entry written when the history began «Migración», and shows a reason it does not know as it came', async () => {
    const migrated = [
      statusChange('AVAILABLE', '2026-12-01T15:00:00Z', { actor: 'migration' }),
      statusChange('QUARANTINE', '2026-12-02T15:00:00Z', { from: 'AVAILABLE', reason: 'RECALLED' as never }),
    ];
    open(UNIT_AVAILABLE, { histories: { [UNIT_AVAILABLE.id]: migrated } });
    await ready(UNIT_AVAILABLE);

    const items = await historyItems();
    expect(items[0].textContent).toMatch(/^Estado inicial: Disponible/);
    expect(within(items[0]).getByText('Migración')).toBeDefined();
    expect(within(items[1]).getByText('Motivo: RECALLED')).toBeDefined();
  });

  it.each([['hospital'], ['donor'], ['recruitment']] as const)('neither reads nor shows the history to %s', async (role) => {
    const { requests } = open(UNIT_AVAILABLE, {}, [role]);
    await ready(UNIT_AVAILABLE);

    // Long enough for the section to have been loaded, had it been asked for.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('heading', { name: 'Historial' })).toBeNull();
    expect(requests()).toEqual([`GET /units/${UNIT_AVAILABLE.id}`]);
  });
});

describe('StaffUnitDetail: the pages and the states of the history', () => {
  /** Twelve changes: a unit that went in and out of quarantine. */
  const LONG = Array.from({ length: 12 }, (_unused, index) =>
    statusChange(index % 2 === 0 ? 'QUARANTINE' : 'AVAILABLE', `2026-12-${String(index + 1).padStart(2, '0')}T15:00:00Z`, index === 0 ? {} : { from: index % 2 === 0 ? 'AVAILABLE' : 'QUARANTINE' }),
  );
  const pager = () => within(screen.getByRole('navigation', { name: 'Páginas del historial' }));

  it('shows ten changes a page and asks the server for the next one', async () => {
    const { requests } = open(UNIT_AVAILABLE, { histories: { [UNIT_AVAILABLE.id]: LONG } }, ['auditor']);
    await ready(UNIT_AVAILABLE);

    expect(await historyItems()).toHaveLength(10);
    expect(pager().getByText('Página 1 de 2')).toBeDefined();
    expect((pager().getByRole('button', { name: 'Anterior' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(pager().getByRole('button', { name: 'Siguiente' }));

    await waitFor(() => expect(pager().getByText('Página 2 de 2')).toBeDefined());
    const items = await historyItems();
    expect(items).toHaveLength(2);
    expect(within(items[1]).getByText('12 de diciembre de 2026, 10:00')).toBeDefined();
    expect((pager().getByRole('button', { name: 'Siguiente' }) as HTMLButtonElement).disabled).toBe(true);
    expect(requests().filter((line) => line.includes('/history'))).toEqual([
      `GET /units/${UNIT_AVAILABLE.id}/history?page=0&size=10`,
      `GET /units/${UNIT_AVAILABLE.id}/history?page=1&size=10`,
    ]);

    fireEvent.click(pager().getByRole('button', { name: 'Anterior' }));
    await waitFor(() => expect(pager().getByText('Página 1 de 2')).toBeDefined());
  });

  it('shows no pager for a history of one page', async () => {
    open(UNIT_DISCARDED, {}, ['auditor']);
    await ready(UNIT_DISCARDED);

    await historyItems();
    expect(screen.queryByRole('navigation', { name: 'Páginas del historial' })).toBeNull();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Actualizar']);
  });

  it('says it is loading while the history is on its way', async () => {
    let answer: (response: undefined) => void = () => undefined;
    const held = new Promise<undefined>((resolve) => {
      answer = resolve;
    });
    open(UNIT_DISCARDED, { intercept: (sent) => (sent.path.endsWith('/history') ? held : undefined) });
    await ready(UNIT_DISCARDED);

    expect(await screen.findByText('Cargando el historial…')).toBeDefined();
    answer(undefined);

    expect(await historyItems()).toHaveLength(3);
    expect(screen.queryByText('Cargando el historial…')).toBeNull();
  });

  it('says so when the unit has no change recorded', async () => {
    open(UNIT_AVAILABLE, { histories: { [UNIT_AVAILABLE.id]: [] } });
    await ready(UNIT_AVAILABLE);

    const section = await screen.findByRole('region', { name: 'Historial' });
    expect(await within(section).findByText('Esta unidad aún no tiene cambios de estado registrados.')).toBeDefined();
    expect(within(section).queryByRole('list')).toBeNull();
  });

  it('keeps the unit on screen when the history cannot be read, and reads it again on «Reintentar»', async () => {
    let down = true;
    open(UNIT_AVAILABLE, { intercept: (sent) => (sent.path.endsWith('/history') && down ? gateway(503) : undefined) });
    await ready(UNIT_AVAILABLE);

    const section = await screen.findByRole('region', { name: 'Historial' });
    const alert = await within(section).findByRole('alert');
    expect(within(alert).getByText('No pudimos cargar el historial')).toBeDefined();
    expect(value('Estado').textContent).toBe('Disponible');
    down = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));

    expect(await historyItems()).toHaveLength(2);
    expect(within(section).queryByRole('alert')).toBeNull();
  });

  it('says there is no permission after a 403 of the history, without a retry', async () => {
    open(UNIT_AVAILABLE, { intercept: (sent) => (sent.path.endsWith('/history') ? gateway(403) : undefined) });
    await ready(UNIT_AVAILABLE);

    const alert = await within(await screen.findByRole('region', { name: 'Historial' })).findByRole('alert');
    expect(within(alert).getByText('Sin permiso. Tu cuenta no tiene permiso para esta acción.')).toBeDefined();
    expect(within(alert).queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });

  it('adds the change to the history after a write, with the reason the service recorded', async () => {
    open(UNIT_AVAILABLE);
    await ready(UNIT_AVAILABLE);
    expect(await historyItems()).toHaveLength(2);

    pressAction('Poner en cuarentena');
    confirmIn(await dialog(), 'Poner en cuarentena');

    await screen.findByText('Unidad puesta en cuarentena.');
    await waitFor(async () => expect(await historyItems()).toHaveLength(3));
    const last = (await historyItems())[2];
    expect(last.textContent).toMatch(/^Disponible.*pasa a.*En cuarentena/);
    expect(within(last).getByText('Motivo: Manual')).toBeDefined();
  });

  it('reads the history again on «Actualizar»', async () => {
    const { requests } = open(UNIT_AVAILABLE, {}, ['auditor']);
    await ready(UNIT_AVAILABLE);
    await historyItems();

    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));

    await waitFor(() => expect(requests().filter((line) => line.includes('/history'))).toHaveLength(2));
  });
});
