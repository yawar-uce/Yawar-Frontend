import type { Role } from '@yawar/shared';
import { gateway } from '@yawar/shared/testing/inventoryBackend';
import { DELIVERIES, NOTIFICATIONS_NOW } from '@yawar/shared/testing/notifications';
import { DONOR_ID, tracePageOf } from '@yawar/shared/testing/traceability';
import { createNotificationsBackend, type ServeNotifications } from '@yawar/shared/testing/notificationsBackend';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Link } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffDeliveries } from './StaffDeliveries';

const PATH = '/staff/notifications/deliveries';
/** The link stands for whatever changes the address from outside the form, such as the back button. */
const screenWithLink = (
  <>
    <Link to={`${PATH}?canal=EMAIL`}>Otro filtro</Link>
    <StaffDeliveries />
  </>
);
function open(serve: Partial<ServeNotifications> = {}, entry = PATH, role: Role = 'auditor') {
  const backend = createNotificationsBackend({ roles: [role], ...serve });
  return { ...backend, ...renderScreens([{ path: PATH, element: screenWithLink }], entry, backend.fetch, [role]) };
}
const ready = () => screen.findByText('Mostrando 1–4 de 4 envíos');
const items = () => within(screen.getByRole('list', { name: 'Envíos' })).getAllByRole('listitem');
const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const address = () => screen.getByText(/^Dirección: /).textContent;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOTIFICATIONS_NOW));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('StaffDeliveries', () => {
  it.each(['administrator', 'auditor'] as const)('shows the %s what was sent, by which channel and how it went', async (role) => {
    const { log } = open({}, PATH, role);
    expect(screen.getByRole('heading', { level: 1, name: 'Envíos de mensajes' })).toBeDefined();
    await ready();

    expect(log()).toEqual(['GET /deliveries?page=0&size=20']);
    const [sent, pending, failed, cancelled] = items().map((item) => item.textContent);
    expect(sent).toContain('Cita reservada');
    expect(sent).toContain('Enviado');
    expect(sent).toContain('Telegram');
    expect(sent).toContain('1 intento');
    expect(sent).toContain(`Donante ${DONOR_ID}`);
    expect(cancelled).not.toContain('Donante');
    expect(pending).toMatch(/Pendiente.*Correo electrónico.*2 intentos.*El canal tardó demasiado en responder.*Próximo intento: 23 de diciembre de 2026, 10:10/);
    expect(failed).toMatch(/Fallido.*La persona bloqueó el bot/);
    expect(cancelled).toMatch(/Cancelado/);
  });

  it('never shows an address, a chat nor the text of a message, even if they came', async () => {
    const leaky = { items: [{ id: 'f1', notificationId: 'n1', kind: 'APPOINTMENT_BOOKED', channel: 'EMAIL', status: 'SENT', attempts: 1, createdAt: '2026-12-23T14:00:00Z', email: 'persona@example.com', chatId: '123456789', body: 'Te esperamos' }], page: 0, size: 20, totalItems: 1, totalPages: 1 };
    open({ intercept: () => Response.json(leaky) });
    await screen.findByText('Mostrando 1–1 de 1 envío');

    expect(document.body.textContent).not.toMatch(/persona@example|123456789|Te esperamos/);
  });

  it('filters by status, channel and dates, and keeps the filters in the address', async () => {
    const { log } = open();
    await ready();
    set('Estado', 'FAILED');
    set('Canal', 'TELEGRAM');
    set('Desde', '2026-12-22');
    set('Hasta', '2026-12-22');
    press('Filtrar');

    await screen.findByText('Mostrando 1–1 de 1 envío');
    expect(log().at(-1)).toBe('GET /deliveries?status=FAILED&channel=TELEGRAM&from=2026-12-22&to=2026-12-22&page=0&size=20');
    expect(address()).toBe(`Dirección: ${PATH}?estado=FAILED&canal=TELEGRAM&desde=2026-12-22&hasta=2026-12-22`);

    press('Limpiar');
    await ready();
    expect(address()).toBe(`Dirección: ${PATH}`);
  });

  it('opens on the filters of the address and ignores the ones that do not exist', async () => {
    const { log } = open({}, `${PATH}?estado=OTRO&canal=EMAIL&desde=ayer`);
    await screen.findByText('Mostrando 1–2 de 2 envíos');
    expect(log()).toEqual(['GET /deliveries?channel=EMAIL&page=0&size=20']);
    expect((screen.getByLabelText('Canal') as HTMLSelectElement).value).toBe('EMAIL');
  });

  it('does not ask for dates the wrong way round', async () => {
    const { log } = open();
    await ready();
    set('Desde', '2026-12-23');
    set('Hasta', '2026-12-22');
    press('Filtrar');

    expect(screen.getByText('La fecha final no puede ser anterior a la inicial.')).toBeDefined();
    expect(address()).toBe(`Dirección: ${PATH}`);
    expect(log()).toHaveLength(1);
  });

  it('reads again on «Actualizar»', async () => {
    const { log } = open();
    await ready();
    press('Actualizar');
    await waitFor(() => expect(log()).toHaveLength(2));
  });

  it('says so when nothing matches', async () => {
    open({}, `${PATH}?estado=SENT&canal=EMAIL`);
    expect(await screen.findByText('No hay envíos')).toBeDefined();
  });

  it.each([
    [401, 'Ingresar de nuevo'],
    [403, null],
    [404, null],
    [429, null],
    [503, 'Reintentar'],
  ])('explains a %i', async (status, name) => {
    open({ intercept: () => gateway(status, status === 429 ? { 'Retry-After': '42' } : {}) });
    expect(await screen.findByText('No pudimos cargar los envíos')).toBeDefined();
    for (const button of ['Ingresar de nuevo', 'Reintentar']) expect(screen.queryByRole('button', { name: button }) !== null, button).toBe(button === name);
  });

  it('moves through the pages without losing the filters', async () => {
    const { log } = open({ intercept: ({ query }) => Response.json({ items: [], page: Number(query.get('page')), size: 20, totalItems: 25, totalPages: 2 }) }, `${PATH}?canal=EMAIL&pagina=2`);
    await waitFor(() => expect(log()).toEqual(['GET /deliveries?channel=EMAIL&page=1&size=20']));
  });

  it('goes to the next page with its button', async () => {
    const { log } = open({ intercept: ({ query }) => Response.json({ ...tracePageOf(DELIVERIES), page: Number(query.get('page')), totalItems: 24, totalPages: 2 }) }, `${PATH}?canal=EMAIL`);
    await screen.findByRole('list', { name: 'Envíos' });
    press('Siguiente');
    await waitFor(() => expect(log().at(-1)).toBe('GET /deliveries?channel=EMAIL&page=1&size=20'));
    expect(address()).toBe(`Dirección: ${PATH}?canal=EMAIL&pagina=2`);
  });

  it('follows an address that changes by itself: the form says what is on screen', async () => {
    open();
    await ready();
    set('Estado', 'FAILED');
    fireEvent.click(screen.getByRole('link', { name: 'Otro filtro' }));

    await screen.findByText('Mostrando 1–2 de 2 envíos');
    expect((screen.getByLabelText('Canal') as HTMLSelectElement).value).toBe('EMAIL');
    expect((screen.getByLabelText('Estado') as HTMLSelectElement).value).toBe('');
  });
});
