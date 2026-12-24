import type { Role } from '@yawar/shared';
import type { Notification } from '@yawar/shared/notifications';
import { gateway, problem } from '@yawar/shared/testing/inventoryBackend';
import { DONOR_MESSAGES, HOSPITAL_MESSAGES, NOTIFICATION_PROBLEMS, NOTIFICATIONS_NOW } from '@yawar/shared/testing/notifications';
import { createNotificationsBackend, type ServeNotifications } from '@yawar/shared/testing/notificationsBackend';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DonorInbox, StaffInbox } from './Inbox';
import { renderScreens } from './inventory/inventoryHarness';

function open(serve: Partial<ServeNotifications> = {}, role: Role = 'donor', entry?: string) {
  const backend = createNotificationsBackend({ roles: [role], ...serve });
  const routes = [
    { path: '/donor/notifications', element: <DonorInbox /> },
    { path: '/staff/notifications', element: <StaffInbox /> },
  ];
  return { ...backend, ...renderScreens(routes, entry ?? (role === 'donor' ? '/donor/notifications' : '/staff/notifications'), backend.fetch, [role]) };
}
const ready = () => screen.findByText(/^Mostrando/);
const item = (message: Notification) => within(screen.getByRole('heading', { level: 2, name: message.title }).closest('li')!);
const [booked, thanks, contact, reminder] = DONOR_MESSAGES;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOTIFICATIONS_NOW));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the inbox of the donor', () => {
  it('lists the messages, the newest first, with their text, their time and whether they are read', async () => {
    const { log } = open();
    expect(screen.getByRole('heading', { level: 1, name: 'Notificaciones' })).toBeDefined();
    expect(screen.getByText('Cargando los mensajes…')).toBeDefined();
    await ready();

    expect(log()).toEqual(['GET ?page=0&size=20']);
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(DONOR_MESSAGES.map(({ title }) => title));
    expect(item(booked).getByText(booked.body)).toBeDefined();
    expect(item(booked).getByText('Sin leer')).toBeDefined();
    expect(item(reminder).queryByText('Sin leer')).toBeNull();
    expect(item(booked).getByRole('button', { name: `Marcar como leído: ${booked.title}` })).toBeDefined();
    expect(item(reminder).queryByRole('button')).toBeNull();
    expect(item(booked).getByText(/23 de diciembre de 2026/)).toBeDefined();
    expect(screen.getByRole('link', { name: 'Volver al portal del donante' }).getAttribute('href')).toBe('/donor');
  });

  it('leads the donor, and only the donor, to the channel of the messages', async () => {
    open();
    expect(screen.getByRole('link', { name: 'Elegir por dónde te escribimos' }).getAttribute('href')).toBe('/donor/notifications/settings');
    cleanup();
    open({}, 'hospital');
    expect(screen.queryByRole('link', { name: 'Elegir por dónde te escribimos' })).toBeNull();
  });

  it('links a message to the appointments, and only to a path of the app', async () => {
    open({ messages: [booked, { ...thanks, link: 'https://evil.example/donor/x' }] });
    await ready();

    expect(item(booked).getByRole('link', { name: `Ver mis citas: ${booked.title}` }).getAttribute('href')).toBe('/donor/appointments');
    expect(item(thanks).queryByRole('link')).toBeNull();
  });

  it('writes the text of a message as text, never as markup', async () => {
    open({ messages: [{ ...thanks, body: '<img src=x onerror=alert(1)>' }] });
    await ready();

    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeDefined();
    expect(document.querySelector('img')).toBeNull();
  });

  it('marks one message as read, says so and keeps the focus on it', async () => {
    const { log } = open();
    await ready();

    fireEvent.click(item(booked).getByRole('button', { name: `Marcar como leído: ${booked.title}` }));

    await waitFor(() => expect(item(booked).queryByText('Sin leer')).toBeNull());
    expect(log()).toEqual(['GET ?page=0&size=20', `POST /${booked.id}/read`, 'GET ?page=0&size=20']);
    expect(screen.getByText('Mensaje marcado como leído.')).toBeDefined();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: booked.title }));
    expect(item(contact).getByText('Sin leer')).toBeDefined();
  });

  it('marks every message as read', async () => {
    const { log, unread } = open();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: 'Marcar todos como leídos' }));

    await waitFor(() => expect(screen.queryByText('Sin leer')).toBeNull());
    expect(log()[1]).toBe('POST /read-all');
    expect(unread()).toBe(0);
    expect(screen.getByText('Todos los mensajes están leídos.')).toBeDefined();
  });

  it('sends a mark once however many times it is pressed', async () => {
    let answer: (response: Response) => void = () => {};
    const { calls } = open({ intercept: ({ method }) => (method === 'POST' ? new Promise<Response>((resolve) => (answer = resolve)) : undefined) });
    await ready();
    const button = screen.getByRole('button', { name: 'Marcar todos como leídos' });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(item(booked).getByRole('button', { name: /^Marcar como leído/ }));
    await waitFor(() => expect(calls.filter(({ method }) => method === 'POST')).toHaveLength(1));
    answer(new Response(null, { status: 204 }));
    await screen.findByText('Todos los mensajes están leídos.');
    expect(calls.filter(({ method }) => method === 'POST')).toHaveLength(1);
  });

  it('marks a message as read when its link is followed', async () => {
    const { log } = open();
    await ready();

    fireEvent.click(item(booked).getByRole('link'));

    await waitFor(() => expect(log()).toContain(`POST /${booked.id}/read`));
    expect(screen.getByText('Dirección: /donor/appointments')).toBeDefined();
  });

  it.each([
    [404, 'Mensaje no encontrado'],
    [503, 'El servicio no está disponible.'],
    [401, 'Tu sesión expiró.'],
    [429, 'Demasiadas solicitudes en poco tiempo.'],
  ])('explains a mark that failed with %i and leaves the message unread', async (status, title) => {
    open({ intercept: ({ method }) => (method === 'POST' ? (status === 404 ? problem(NOTIFICATION_PROBLEMS.notFound) : gateway(status)) : undefined) });
    await ready();

    fireEvent.click(item(booked).getByRole('button', { name: /^Marcar como leído/ }));

    expect((await screen.findByRole('alert')).textContent).toContain(title);
    expect(item(booked).getByText('Sin leer')).toBeDefined();
  });

  it('moves through the pages', async () => {
    const messages = Array.from({ length: 21 }, (_, index) => ({ ...thanks, id: `e2${String(index).padStart(6, '0')}-0000-4000-8000-000000000000`, title: `Mensaje ${index}` }));
    const { log } = open({ messages });
    await screen.findByText('Mostrando 1–20 de 21 mensajes');

    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));

    await screen.findByText('Mostrando 21–21 de 21 mensajes');
    expect(log().at(-1)).toBe('GET ?page=1&size=20');
    expect(screen.getByText('Dirección: /donor/notifications?pagina=2')).toBeDefined();
  });

  it('says so when there is no message, with nothing to mark', async () => {
    open({ messages: [] });

    expect(await screen.findByText('No tienes mensajes')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Marcar todos como leídos' })).toBeNull();
  });

  it.each([
    [401, 'Ingresar de nuevo'],
    [403, null],
    [404, null],
    [429, null],
    [503, 'Reintentar'],
  ])('explains a %i of the inbox and offers what helps', async (status, name) => {
    open({ intercept: () => gateway(status, status === 429 ? { 'Retry-After': '42' } : {}) });

    expect(await screen.findByText('No pudimos cargar los mensajes')).toBeDefined();
    for (const option of ['Ingresar de nuevo', 'Reintentar']) expect(screen.queryByRole('button', { name: option }) !== null, option).toBe(option === name);
  });

  it('reads again on «Actualizar»', async () => {
    const { log } = open();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
    await waitFor(() => expect(log()).toHaveLength(2));
  });
});

describe('the inbox of the staff', () => {
  it('leads a hospital to its request and to the stock', async () => {
    open({}, 'hospital');
    await ready();

    const [request, stock] = HOSPITAL_MESSAGES;
    expect(item(request).getByRole('link', { name: `Ver la solicitud: ${request.title}` }).getAttribute('href')).toBe(request.link);
    expect(item(stock).getByRole('link', { name: `Ver las existencias: ${stock.title}` }).getAttribute('href')).toBe('/staff/stock');
    expect(screen.getByRole('link', { name: 'Volver al portal del personal' }).getAttribute('href')).toBe('/staff');
  });

  it('tells a hospital account without a hospital what to do, in the words of the service', async () => {
    open({ intercept: () => problem(NOTIFICATION_PROBLEMS.siteMissing) }, 'hospital');

    expect(await screen.findByText(/Cuenta sin hospital asignado\. Tu cuenta no tiene un hospital asignado/)).toBeDefined();
  });
});
