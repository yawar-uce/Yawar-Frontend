import type { Role } from '@yawar/shared';
import { DONOR_MESSAGES } from '@yawar/shared/testing/notifications';
import { createNotificationsBackend, type ServeNotifications } from '@yawar/shared/testing/notificationsBackend';
import { gateway } from '@yawar/shared/testing/inventoryBackend';
import { focusManager } from '@tanstack/react-query';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { renderScreens } from '../inventory/inventoryHarness';
import Bell from './Bell';
import { NOTIFICATIONS_QUERY_KEY } from './notificationsText';

function open(serve: Partial<ServeNotifications> = {}, role: Role = 'donor') {
  const backend = createNotificationsBackend({ roles: [role], ...serve });
  return { ...backend, ...renderScreens([{ path: '/x', element: <Bell staff={role !== 'donor'} /> }], '/x', backend.fetch, [role]) };
}
const bell = () => screen.findByRole('link', { name: /^Notificaciones/ });

afterEach(() => {
  cleanup();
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
