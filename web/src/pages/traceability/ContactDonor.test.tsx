import type { Role } from '@yawar/shared';
import { gateway, problem } from '@yawar/shared/testing/inventoryBackend';
import { NOTIFICATION_PROBLEMS, NOTIFICATIONS_NOW } from '@yawar/shared/testing/notifications';
import { createNotificationsBackend, type ServeNotifications } from '@yawar/shared/testing/notificationsBackend';
import { CHAIN_DELIVERED, CHAIN_INCOMPLETE, DONOR_ID } from '@yawar/shared/testing/traceability';
import { createTraceabilityBackend } from '@yawar/shared/testing/traceabilityBackend';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from '../inventory/inventoryHarness';
import { StaffTraceUnit } from '../StaffTraceUnit';

const ASK = 'Pedir al donante que nos contacte';

/** The detail of a unit, with ms-traceability and ms-notifications behind the same gateway. */
function open(serve: Partial<ServeNotifications> = {}, role: Role = 'administrator', unitId = CHAIN_DELIVERED.unitId) {
  const trace = createTraceabilityBackend({ roles: [role] });
  const backend = createNotificationsBackend({ roles: [role], next: trace.fetch, ...serve });
  return { ...backend, ...renderScreens([{ path: '/staff/traceability/units/:id', element: <StaffTraceUnit /> }], `/staff/traceability/units/${unitId}`, backend.fetch, [role]) };
}
const section = async () => within(await screen.findByRole('region', { name: 'Contactar al donante' }));
const ask = async () => fireEvent.click(await screen.findByRole('button', { name: ASK }));
const dialog = () => within(screen.getByRole('dialog'));
const send = () => fireEvent.click(dialog().getByRole('button', { name: 'Enviar mensaje' }));
const posts = (calls: ReturnType<typeof open>['calls']) => calls.filter(({ method }) => method === 'POST');

/**
 * Draws the section once for who may see it. From then on its chunk is there and it is drawn at once, so its absence means
 * something: React holds a part that has just arrived back for up to 300 ms, and a short wait would prove nothing.
 */
async function sectionIsReady() {
  open();
  await section();
  cleanup();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOTIFICATIONS_NOW));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('who can ask', () => {
  it.each(['logistics', 'auditor'] as const)('the %s role sees nothing of it, and nothing is asked for', async (role) => {
    await sectionIsReady();
    const { log } = open({}, role);
    await screen.findByRole('region', { name: 'Línea de tiempo' });

    expect(screen.queryByText('Contactar al donante')).toBeNull();
    expect(log()).toEqual([]);
  });

  it('the administrator sees nothing either when the donation is not known', async () => {
    await sectionIsReady();
    const { log } = open({}, 'administrator', CHAIN_INCOMPLETE.unitId);
    await screen.findByRole('region', { name: 'Línea de tiempo' });

    expect(screen.queryByText('Contactar al donante')).toBeNull();
    expect(log()).toEqual([]);
  });
});

describe('asking the donor to contact the blood bank', () => {
  it('confirms first, shows the fixed message and has no field to write in', async () => {
    const { calls } = open();
    await ask();

    expect(dialog().getByText('«Comunícate con el banco de sangre»')).toBeDefined();
    expect(dialog().getByText(/No se puede agregar texto ni el motivo/)).toBeDefined();
    expect(dialog().queryByRole('textbox')).toBeNull();
    expect(posts(calls)).toHaveLength(0);

    fireEvent.click(dialog().getByRole('button', { name: 'Volver' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(posts(calls)).toHaveLength(0);
  });

  it('sends only the donor, with one key, and then says whether it was delivered', async () => {
    const { calls } = open();
    await ask();
    send();

    const region = await section();
    expect(await region.findByText('Entregado')).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(posts(calls)).toHaveLength(1);
    expect(posts(calls)[0].body).toEqual({ donorId: DONOR_ID });
    expect(posts(calls)[0].idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(region.getByText(/23 de diciembre de 2026, 10:00/)).toBeDefined();
  });

  it('sends once however many times it is pressed', async () => {
    let answer: () => void = () => {};
    const backend = open({ intercept: ({ method }) => (method === 'POST' ? new Promise<undefined>((resolve) => (answer = () => resolve(undefined))) : undefined) });
    await ask();
    send();
    send();
    await waitFor(() => expect(posts(backend.calls)).toHaveLength(1));
    answer();
    await (await section()).findByText('Entregado');

    expect(posts(backend.calls)).toHaveLength(1);
  });

  it('repeats a lost answer with the same key, and uses another one for another message', async () => {
    let lost = true;
    const { calls } = open({ intercept: ({ method }) => (method === 'POST' && lost ? ((lost = false), gateway(504)) : undefined) });
    await ask();
    send();
    expect((await dialog().findByRole('alert')).textContent).toContain('No sabemos si el cambio se guardó.');
    send();
    await (await section()).findByText('Entregado');
    await ask();
    send();
    await waitFor(() => expect(posts(calls)).toHaveLength(3));

    const [first, second, third] = posts(calls).map(({ idempotencyKey }) => idempotencyKey);
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it.each([
    ['FAILED', 'No se pudo entregar'],
    ['PENDING', 'En camino'],
    ['IN_APP_ONLY', 'Solo en la aplicación'],
  ])('says how a message that is %s went', async (status, text) => {
    const request = { id: 'c1', donorId: DONOR_ID, requestedBy: 'x', requestedAt: '2026-12-23T15:00:00Z', status };
    open({ intercept: () => Response.json({ donorId: DONOR_ID, reachability: 'REACHABLE', items: [request], page: 0, size: 20, totalItems: 1, totalPages: 1 }) });
    expect(await (await section()).findByText(text)).toBeDefined();
  });

  it.each([
    ['UNREACHABLE', 'Ya no es posible contactar a esta persona: eliminó su cuenta.'],
    ['UNKNOWN', 'No tenemos datos de contacto de esta persona.'],
  ] as const)('offers nothing to send when the donor is %s', async (reachability, text) => {
    open({ reachability });
    expect(await (await section()).findByText(text)).toBeDefined();
    expect(screen.queryByRole('button', { name: ASK })).toBeNull();
  });

  it('says before sending that a donor without a channel only sees it in the app', async () => {
    open({ reachability: 'IN_APP_ONLY' });
    expect(await (await section()).findByText(/Solo lo verá en la aplicación/)).toBeDefined();
    expect(screen.getByRole('button', { name: ASK })).toBeDefined();
  });

  it.each([
    [() => problem(NOTIFICATION_PROBLEMS.notReachable), 'Donante no contactable'],
    [() => problem(NOTIFICATION_PROBLEMS.donorNotFound), 'Donante no encontrado'],
    [() => problem(NOTIFICATION_PROBLEMS.keyReused), 'Esta solicitud ya fue enviada.'],
    [() => gateway(401), 'Tu sesión expiró.'],
    [() => gateway(403), 'Sin permiso'],
    [() => gateway(429, { 'Retry-After': '42' }), 'Demasiadas solicitudes en poco tiempo.'],
    [() => gateway(503), 'El servicio no está disponible.'],
  ])('explains a message that was refused (%#)', async (answer, title) => {
    open({ intercept: ({ method }) => (method === 'POST' ? answer() : undefined) });
    await ask();
    send();
    expect((await dialog().findByRole('alert')).textContent).toContain(title);
  });

  it('explains a read that failed without hiding the chain', async () => {
    open({ intercept: () => gateway(503) });
    expect(await screen.findByText('No pudimos cargar los mensajes al donante')).toBeDefined();
    expect(screen.getByRole('region', { name: 'Línea de tiempo' })).toBeDefined();
  });

  it('never names a disease, a result or a reason', async () => {
    open();
    const region = await section();
    await ask();
    const words = `${(await region.findByRole('button', { name: ASK })).closest('section')!.textContent} ${screen.getByRole('dialog').textContent}`;
    expect(words).not.toMatch(/enferm|resultad|positiv|reactiv|infec|diagn|an[aá]lisis|salud|virus/i);
  });
});
