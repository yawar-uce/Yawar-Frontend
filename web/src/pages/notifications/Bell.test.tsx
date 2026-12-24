import type { Role } from '@yawar/shared';
import { DONOR_MESSAGES } from '@yawar/shared/testing/notifications';
import { createNotificationsBackend, type ServeNotifications } from '@yawar/shared/testing/notificationsBackend';
import { gateway } from '@yawar/shared/testing/inventoryBackend';
import { focusManager } from '@tanstack/react-query';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import type { NotificationsSocketOptions } from '@yawar/shared/notificationsSocket';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from '../inventory/inventoryHarness';
import Bell from './Bell';
import { NOTIFICATIONS_QUERY_KEY } from './notificationsText';

/** The connection has its own tests (notificationsSocket.test.ts): here the test plays it. */
const live = vi.hoisted(() => ({ connect: vi.fn(), stop: vi.fn() }));
vi.mock('@yawar/shared/notificationsSocket', () => ({ connectNotifications: live.connect }));
const address = vi.hoisted(() => ({ wsUrl: undefined as string | undefined }));
vi.mock('../../config', async (original) => ({
  ...(await original<typeof import('../../config')>()),
  get wsUrl() {
    return address.wsUrl;
  },
}));
const socket = () => live.connect.mock.calls.at(-1)![0] as NotificationsSocketOptions;
beforeEach(() => void live.connect.mockReset().mockReturnValue(live.stop));

function open(serve: Partial<ServeNotifications> = {}, role: Role = 'donor') {
  const backend = createNotificationsBackend({ roles: [role], ...serve });
  return { ...backend, ...renderScreens([{ path: '/x', element: <Bell staff={role !== 'donor'} /> }], '/x', backend.fetch, [role]) };
}
const bell = () => screen.findByRole('link', { name: /^Notificaciones/ });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  address.wsUrl = undefined;
  live.stop.mockReset();
  focusManager.setFocused(undefined);
});

describe('Bell', () => {
  it('says how many messages are unread, in words for a screen reader and short on screen', async () => {
    const { log } = open();
    const link = await bell();

    expect(link.getAttribute('aria-label')).toBe('Notificaciones: 3 mensajes sin leer');
    expect(link.textContent).toBe('3');
    expect(link.getAttribute('href')).toBe('/donor/notifications');
    expect(log()).toEqual(['GET /unread-count']);
  });

  it('shows no number when everything is read', async () => {
    open({ messages: [] });
    const link = await bell();

    expect(link.getAttribute('aria-label')).toBe('Notificaciones: Sin mensajes nuevos');
    expect(link.textContent).toBe('');
  });

  it.each(['recruitment', 'logistics', 'hospital', 'administrator', 'auditor'] as const)('leads the %s role to the inbox of the staff', async (role) => {
    open({}, role);

    expect((await bell()).getAttribute('href')).toBe('/staff/notifications');
  });

  it('announces a count that changed, not the first one', async () => {
    const { push, client } = open();
    await bell();
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe('');

    push({ ...DONOR_MESSAGES[0], id: 'e1000099-0000-4000-8000-000000000099' });
    await act(() => client.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY }));

    await waitFor(() => expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe('4 mensajes sin leer'));
    expect((await bell()).textContent).toBe('4');
  });

  it.each([401, 403, 404, 429, 503, 504])('is hidden when the service answers %i', async (status) => {
    const { log } = open({ intercept: () => gateway(status) });

    await waitFor(() => expect(log().length).toBeGreaterThan(0));
    await waitFor(() => expect(document.querySelector('.header-placeholder')).toBeNull(), { timeout: 3000 });
    expect(screen.queryByRole('link')).toBeNull();
    // Nothing on the page says so: the person did not ask for it.
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps its room while the count is on its way, and stays when a later read fails', async () => {
    let status = 0;
    const { client } = open({ intercept: () => (status ? gateway(status) : undefined) });
    expect(document.querySelector('.header-placeholder')?.getAttribute('aria-hidden')).toBe('true');
    await bell();

    status = 403;
    await act(() => client.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY }));

    expect((await bell()).textContent).toBe('3');
  });

  it('asks once more when nobody answered', async () => {
    let lost = true;
    const { log } = open({ intercept: () => (lost ? ((lost = false), Promise.reject(new TypeError('Failed to fetch'))) : undefined) });

    expect((await bell()).textContent).toBe('3');
    expect(log()).toHaveLength(2);
  });

  it('reads again when the window gets the focus only if the count is older than half a minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { log } = open();
    await bell();
    const comeBack = () =>
      act(async () => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });

    vi.setSystemTime(Date.now() + 29_000);
    await comeBack();
    expect(log()).toHaveLength(1);
    vi.setSystemTime(Date.now() + 2_000);
    await comeBack();
    await waitFor(() => expect(log()).toHaveLength(2));
  });

  it('comes back when the service answers again and the window gets the focus, without polling', async () => {
    let down = true;
    const { log } = open({ intercept: () => (down ? gateway(403) : undefined) });
    await waitFor(() => expect(document.querySelector('.header-placeholder')).toBeNull());
    expect(log()).toHaveLength(1);

    down = false;
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });

    expect((await bell()).textContent).toBe('3');
    expect(log()).toHaveLength(2);
  });
});

describe('Bell in real time', () => {
  it('connects once, to the API, when there is a count to keep', async () => {
    open();
    expect(live.connect).not.toHaveBeenCalled();
    await bell();

    expect(live.connect).toHaveBeenCalledTimes(1);
    expect(socket().apiUrl).toBe('http://localhost:8000');
    expect(socket().wsUrl).toBeUndefined();
  });

  it('connects to the host of the environment for the WebSocket when it has one', async () => {
    address.wsUrl = 'wss://yawar.example.test';
    open();
    await bell();

    expect(socket().wsUrl).toBe('wss://yawar.example.test');
  });

  it('does not connect when the service does not answer', async () => {
    const { log } = open({ intercept: () => gateway(503) });
    await waitFor(() => expect(log().length).toBeGreaterThan(0));
    await waitFor(() => expect(document.querySelector('.header-placeholder')).toBeNull(), { timeout: 3000 });

    expect(live.connect).not.toHaveBeenCalled();
  });

  it('shows and announces the count that arrives, without asking the API for it', async () => {
    const { log } = open();
    await bell();
    act(() => socket().onUnread(4));

    expect((await bell()).textContent).toBe('4');
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe('4 mensajes sin leer');
    expect(log().filter((call) => call === 'GET /unread-count')).toHaveLength(1);
  });

  it('reads again after each connection, because nothing is repeated', async () => {
    const { log } = open();
    await bell();
    act(() => socket().onReady());

    await waitFor(() => expect(log()).toHaveLength(2));
  });

  it('leaves the settings on screen alone when it connects: their version is what tells of a change made elsewhere', async () => {
    const { client } = open();
    await bell();
    const settings = [...NOTIFICATIONS_QUERY_KEY, 'settings'];
    const inbox = [...NOTIFICATIONS_QUERY_KEY, 'inbox', 0];
    for (const key of [settings, inbox]) client.setQueryData(key, {});
    act(() => socket().onReady());

    expect(client.getQueryState(settings)?.isInvalidated).toBe(false);
    expect(client.getQueryState(inbox)?.isInvalidated).toBe(true);
  });

  it('keeps the count that arrived when a read that started before answers later', async () => {
    let answer: () => void = () => {};
    let slow = false;
    const { log } = open({ intercept: () => (slow ? new Promise<Response>((resolve) => (answer = () => resolve(Response.json({ unread: 3 })))) : undefined) });
    await bell();
    slow = true;
    act(() => socket().onReady());
    await waitFor(() => expect(log()).toHaveLength(2));
    act(() => socket().onUnread(4));
    await act(async () => answer());

    expect((await bell()).textContent).toBe('4');
  });

  it('marks the inbox as old when a message arrives or is read in another tab', async () => {
    const { client } = open();
    await bell();
    const inbox = [...NOTIFICATIONS_QUERY_KEY, 'inbox', 0];
    for (const arrive of [() => socket().onNotification(DONOR_MESSAGES[0]), () => socket().onUnread(2)]) {
      client.setQueryData(inbox, {});
      act(arrive);
      expect(client.getQueryState(inbox)?.isInvalidated).toBe(true);
    }
  });

  it('closes the connection when the session ends (the bell goes away)', async () => {
    open();
    await bell();
    cleanup();

    expect(live.stop).toHaveBeenCalledTimes(1);
  });
});
