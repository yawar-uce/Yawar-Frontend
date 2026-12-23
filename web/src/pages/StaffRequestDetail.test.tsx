import { createDistributionBackend, type ServeDistribution } from '@yawar/shared/testing/distributionBackend';
import {
  DISTRIBUTION_NOW,
  HOSPITAL_QUITO,
  REQUEST_ABANDONED,
  REQUEST_DELIVERED,
  REQUEST_DISPATCHED,
  REQUEST_EXPIRING,
  REQUEST_PENDING,
  REQUEST_REJECTED,
  REQUEST_RESERVED,
  requestChange,
  requestHistoryPageOf,
} from '@yawar/shared/testing/distribution';
import { gateway } from '@yawar/shared/testing/inventoryBackend';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffRequestDetail } from './StaffRequestDetail';
import { StaffRequestForm } from './StaffRequestForm';

type StaffRole = 'hospital' | 'logistics' | 'administrator' | 'auditor';
const ROUTES = [
  { path: '/staff/requests/new', element: <StaffRequestForm /> },
  { path: '/staff/requests/:id', element: <StaffRequestDetail /> },
];

function open(role: StaffRole, id: string, serve: Partial<ServeDistribution> = {}) {
  const backend = createDistributionBackend({ caller: { roles: [role], site: HOSPITAL_QUITO }, ...serve });
  return { ...backend, ...renderScreens(ROUTES, `/staff/requests/${id}`, backend.fetch, [role]) };
}
const heading = (id: string) => screen.findByRole('heading', { level: 2, name: `Solicitud ${id.slice(0, 8)}` });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const confirm = async (name: string) => fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name }));
const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const reads = (log: string[], id: string) => log.filter((line) => line === `GET /requests/${id}`).length;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(DISTRIBUTION_NOW));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('StaffRequestDetail', () => {
  it('shows the request and its reserved units', async () => {
    open('hospital', REQUEST_RESERVED.id);

    await heading(REQUEST_RESERVED.id);
    for (const text of ['A+', 'Plasma', '1 unidad', 'Urgente', 'Hospital Carlos Andrade Marín (Quito)', '14 de diciembre de 2026, 10:25']) expect(screen.getAllByText(text).length, text).toBeGreaterThan(0);
    expect(screen.getAllByText('Reservada').length).toBeGreaterThan(0);
    expect(screen.getByText(/Unidad c1000002/)).toBeDefined();
  });

  it('says in Spanish why a request was rejected or failed, also for a reason this version does not know', async () => {
    open('hospital', REQUEST_REJECTED.id);
    expect(await screen.findByText('No hay unidades suficientes en el inventario.')).toBeDefined();
    cleanup();

    open('hospital', REQUEST_ABANDONED.id);
    expect(await screen.findByText(/La reserva venció varias veces sin que nadie la despachara/)).toBeDefined();
    cleanup();

    open('hospital', REQUEST_REJECTED.id, { requests: [{ ...REQUEST_REJECTED, statusReason: 'NEW_REASON' as never }] });
    expect(await screen.findByText(/Motivo no reconocido por esta versión de la aplicación/)).toBeDefined();
  });

  it('says a PENDING request without a step waits its turn', async () => {
    open('hospital', REQUEST_PENDING.id);

    expect(await screen.findByText('En espera de su turno para reservar unidades.')).toBeDefined();
  });

  it('shows the 404 of the request of another hospital', async () => {
    open('hospital', REQUEST_EXPIRING.id);

    await screen.findByText('No pudimos cargar la solicitud');
    expect(screen.getByText('Solicitud no encontrada. No existe una solicitud con ese id.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Cancelar solicitud' })).toBeNull();
  });
});

describe('cancelling', () => {
  it('is offered only while the request is PENDING or RESERVED', async () => {
    for (const [request, offered] of [[REQUEST_PENDING, true], [REQUEST_RESERVED, true], [REQUEST_DISPATCHED, false], [REQUEST_DELIVERED, false], [REQUEST_REJECTED, false]] as const) {
      open('hospital', request.id);
      await heading(request.id);
      expect(screen.queryByRole('button', { name: 'Cancelar solicitud' }) !== null, request.status).toBe(offered);
      cleanup();
    }
  });

  it('asks first, then sends If-Match and shows the new status', async () => {
    const { writes } = open('hospital', REQUEST_RESERVED.id);
    await heading(REQUEST_RESERVED.id);

    press('Cancelar solicitud');
    const dialog = await screen.findByRole('dialog');
    expect(writes()).toEqual([]);
    expect(within(dialog).getByText('Las unidades reservadas volverán al inventario. No se puede deshacer.')).toBeDefined();
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Volver' })));
    await confirm('Cancelar solicitud');

    await screen.findByText('Solicitud cancelada.');
    expect(writes()).toMatchObject([{ path: `/api/v1/requests/${REQUEST_RESERVED.id}/cancel`, ifMatch: '"2"' }]);
    expect(screen.getAllByText('Cancelada').length).toBeGreaterThan(0);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('reloads after a 412 and lets the hospital repeat with the new version', async () => {
    const { writes, change } = open('hospital', REQUEST_RESERVED.id);
    await heading(REQUEST_RESERVED.id);
    change(REQUEST_RESERVED.id, { reservedUntil: '2026-12-14T15:40:00Z' });

    press('Cancelar solicitud');
    await confirm('Cancelar solicitud');
    await screen.findByText('La solicitud cambió, se recargaron los datos.');
    await confirm('Cancelar solicitud');

    await screen.findByText('Solicitud cancelada.');
    expect(writes().map((write) => write.ifMatch)).toEqual(['"2"', '"3"']);
  });

  it('closes the dialog and explains when the request can no longer be cancelled', async () => {
    const { change } = open('hospital', REQUEST_RESERVED.id);
    await heading(REQUEST_RESERVED.id);
    change(REQUEST_RESERVED.id, { pendingStep: 'DISPATCH' });
    // The screen holds the old version: the service answers 412, and the fresh request has a step in progress.
    press('Cancelar solicitud');
    await confirm('Cancelar solicitud');

    await screen.findByText('La solicitud cambió, se recargaron los datos.');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancelar solicitud' })).toBeNull();
    expect(screen.getByText('En proceso')).toBeDefined();
  });

  it('keeps the dialog after a 503 and offers to sign in again after a 401', async () => {
    let status = 503;
    const { auth } = open('hospital', REQUEST_RESERVED.id, { intercept: ({ method }) => (method === 'POST' ? gateway(status) : undefined) });
    await heading(REQUEST_RESERVED.id);
    press('Cancelar solicitud');
    await confirm('Cancelar solicitud');
    await screen.findByText('El servicio no está disponible.');

    status = 401;
    await confirm('Cancelar solicitud');
    fireEvent.click(await screen.findByRole('button', { name: 'Ingresar de nuevo' }));
    expect(auth.login).toHaveBeenCalledWith(`/staff/requests/${REQUEST_RESERVED.id}`);
  });
});

describe('the bounded re-read after creating', () => {
  const create = async (saga: ServeDistribution['saga']) => {
    const view = open('hospital', 'new', { saga });
    for (const [label, value] of [[/^Tipo de sangre/, 'O_NEG'], [/^Componente/, 'RBC'], [/^Cantidad/, '2'], [/^Prioridad/, 'URGENT']] as const) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    press('Enviar solicitud');
    const { id } = await waitFor(() => {
      const created = view.all().find((request) => request.id.startsWith('b1'));
      expect(created).toBeDefined();
      return created!;
    });
    await heading(id);
    return { ...view, id };
  };

  it('reads until the request is RESERVED, then stops', async () => {
    const { id, log } = await create('answers');
    expect(screen.getByText('Solicitud registrada. Esperando la respuesta del inventario…')).toBeDefined();

    await later(4000);
    expect(screen.getAllByText('Reservada').length).toBeGreaterThan(0);
    const before = reads(log(), id);
    await later(60_000);
    expect(reads(log(), id)).toBe(before);
  });

  it('gives up after about ten seconds: «En proceso» and «Actualizar»', async () => {
    const { id, log } = await create('silent');

    await later(12_000);
    expect(screen.getByText('En proceso')).toBeDefined();
    expect(screen.getByText(/Se están reservando las unidades\. Pulsa Actualizar/)).toBeDefined();
    const before = reads(log(), id);
    expect(before).toBeLessThanOrEqual(6);
    await later(60_000);
    expect(reads(log(), id)).toBe(before);
    press('Actualizar');
    await waitFor(() => expect(reads(log(), id)).toBe(before + 1));
  });

  it('a request that waits its turn is not in process', async () => {
    const { id, log } = await create('queued');

    await later(12_000);
    expect(screen.getByText('En espera de su turno para reservar unidades.')).toBeDefined();
    expect(screen.queryByText('En proceso')).toBeNull();
    expect(reads(log(), id)).toBeLessThanOrEqual(2);
  });

  it('opening a request from the list reads it once', async () => {
    const { log } = open('hospital', REQUEST_PENDING.id);
    await heading(REQUEST_PENDING.id);

    await later(20_000);
    expect(reads(log(), REQUEST_PENDING.id)).toBe(1);
  });
});

describe('dispatch and delivery, for logistics', () => {
  it('dispatches a RESERVED request with If-Match and reads it until it is DISPATCHED', async () => {
    const { writes } = open('logistics', REQUEST_RESERVED.id);
    await heading(REQUEST_RESERVED.id);
    expect(screen.queryByRole('button', { name: 'Cancelar solicitud' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirmar entrega' })).toBeNull();

    press('Despachar');
    await confirm('Despachar');
    await screen.findByText('Despacho enviado. Esperando la respuesta del inventario…');
    expect(writes()).toMatchObject([{ path: `/api/v1/requests/${REQUEST_RESERVED.id}/dispatch`, ifMatch: '"2"' }]);
    expect(screen.queryByRole('button', { name: 'Despachar' })).toBeNull();

    await later(2000);
    expect(screen.getAllByText('Despachada').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Confirmar entrega' })).toBeDefined();
  });

  it('confirms the delivery of a DISPATCHED request', async () => {
    const { writes } = open('logistics', REQUEST_DISPATCHED.id);
    await heading(REQUEST_DISPATCHED.id);

    press('Confirmar entrega');
    await confirm('Confirmar entrega');
    await screen.findByText(/^Entrega enviada\./);
    await later(2000);

    expect(screen.getAllByText('Entregada').length).toBeGreaterThan(0);
    expect(writes()).toMatchObject([{ path: `/api/v1/requests/${REQUEST_DISPATCHED.id}/deliver`, ifMatch: '"4"' }]);
  });

  it('shows «En proceso» when ms-inventory does not answer in time', async () => {
    open('logistics', REQUEST_RESERVED.id, { saga: 'silent' });
    await heading(REQUEST_RESERVED.id);
    press('Despachar');
    await confirm('Despachar');
    await screen.findByText(/^Despacho enviado\./);

    await later(12_000);

    expect(screen.getByText('En proceso')).toBeDefined();
    expect(screen.getByText(/Se está confirmando el despacho\. Pulsa Actualizar/)).toBeDefined();
  });

  it('says there is an action in progress after a 409 saga-step-in-progress', async () => {
    const problem = { type: 'https://yawar.ec/problems/saga-step-in-progress', title: 'Paso en curso', status: 409, detail: 'x', pendingStep: 'DISPATCH' };
    open('logistics', REQUEST_RESERVED.id, {
      intercept: ({ method }) => (method === 'POST' ? new Response(JSON.stringify(problem), { status: 409, headers: { 'Content-Type': 'application/problem+json' } }) : undefined),
    });
    await heading(REQUEST_RESERVED.id);
    press('Despachar');
    await confirm('Despachar');

    expect(await screen.findByText('Hay una acción en curso, espera un momento.')).toBeDefined();
  });

  it('warns that the reservation is about to run out', async () => {
    open('logistics', REQUEST_EXPIRING.id);
    await heading(REQUEST_EXPIRING.id);

    expect(screen.getByText('La reserva vence pronto')).toBeDefined();
  });

  it('administrator and auditor see no write button', async () => {
    for (const role of ['administrator', 'auditor'] as const) {
      for (const request of [REQUEST_PENDING, REQUEST_RESERVED, REQUEST_DISPATCHED]) {
        open(role, request.id);
        await heading(request.id);
        expect(screen.queryByRole('button', { name: /^(Despachar|Confirmar entrega|Cancelar solicitud)$/ })).toBeNull();
        expect(screen.getByText('Tu rol solo permite consultar las solicitudes.')).toBeDefined();
        cleanup();
      }
    }
  });
});

describe('the history', () => {
  const timeline = () => screen.findByRole('list', { name: 'Historial' });

  it('tells every change, the oldest first, with its date, who made it and the reason', async () => {
    open('hospital', REQUEST_ABANDONED.id);

    const entries = within(await timeline()).getAllByRole('listitem').map((entry) => entry.textContent!);
    expect(entries).toHaveLength(3);
    expect(entries[0]).toContain('Estado inicial: Pendiente');
    expect(entries[0]).toContain('13 de diciembre de 2026, 06:00');
    expect(entries[1]).toMatch(/Pendiente.*pasa a.*Reservada/);
    expect(entries[2]).toContain('Fallida');
    expect(entries[2]).toContain('Motivo: La reserva venció varias veces');
    expect(new Set([entries[0], entries[1]].map((entry) => entry.split(' · ')[1])).size).toBe(2);
  });

  it('turns the pages, ten changes each', async () => {
    const changes = Array.from({ length: 11 }, (_, index) => requestChange(index % 2 ? 'RESERVED' : 'PENDING', DISTRIBUTION_NOW));
    open('hospital', REQUEST_RESERVED.id, {
      intercept: ({ path, query }) =>
        path.endsWith('/history') ? new Response(JSON.stringify(requestHistoryPageOf(REQUEST_RESERVED.id, changes, Number(query.get('page')), Number(query.get('size')))), { headers: { 'Content-Type': 'application/json' } }) : undefined,
    });
    expect(within(await timeline()).getAllByRole('listitem')).toHaveLength(10);

    press('Siguiente');

    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Historial' })).getAllByRole('listitem')).toHaveLength(1));
  });

  it('a failed history leaves the request on screen and can be repeated', async () => {
    let broken = true;
    open('hospital', REQUEST_RESERVED.id, { intercept: ({ path }) => (broken && path.endsWith('/history') ? gateway(503) : undefined) });
    await heading(REQUEST_RESERVED.id);
    await later(3000);
    await screen.findByText('No pudimos cargar el historial');

    broken = false;
    press('Reintentar');

    expect(await timeline()).toBeDefined();
  });

  it('gains an entry after a write', async () => {
    open('hospital', REQUEST_PENDING.id);
    expect(within(await timeline()).getAllByRole('listitem')).toHaveLength(1);

    press('Cancelar solicitud');
    await confirm('Cancelar solicitud');

    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Historial' })).getAllByRole('listitem')).toHaveLength(2));
  });
});
