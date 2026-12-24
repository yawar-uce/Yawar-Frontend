import { gateway } from '@yawar/shared/testing/inventoryBackend';
import { NOTIFICATION_PROBLEMS, UNSUBSCRIBE_CODE } from '@yawar/shared/testing/notifications';
import { createNotificationsBackend, type NotificationCall, type ServeNotifications } from '@yawar/shared/testing/notificationsBackend';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from './inventory/inventoryHarness';
import { Unsubscribe } from './Unsubscribe';

const DONE = 'Listo. No te enviaremos más invitaciones a donar.';
const INCOMPLETE = 'Este enlace está incompleto';
const BUTTON = 'No recibir más invitaciones';

/** What the address keeps after the «#»: the harness prints the path and the query only. */
function Fragment() {
  return <p>Fragmento: [{useLocation().hash}]</p>;
}

function open(fragment = `#${UNSUBSCRIBE_CODE}`, serve: Partial<ServeNotifications> = {}) {
  // Nobody is signed in: the service gets no role.
  const backend = createNotificationsBackend({ roles: [], ...serve });
  const element = (
    <>
      <Unsubscribe />
      <Fragment />
    </>
  );
  return { ...backend, ...renderScreens([{ path: '/unsubscribe', element }], `/unsubscribe${fragment}`, backend.fetch, []) };
}
const button = () => screen.queryByRole('button', { name: BUTTON });
const press = () => fireEvent.click(screen.getByRole('button', { name: BUTTON }));
const posts = (calls: readonly NotificationCall[]) => calls.filter(({ method }) => method === 'POST');
/** Whether the donor of the simulated service still receives invitations. */
const invited = (backend: ReturnType<typeof open>) =>
  (backend.handle({ method: 'GET', path: '/api/v1/notifications/settings', query: new URLSearchParams() }, ['donor']).body as { campaignInvitations: boolean }).campaignInvitations;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Unsubscribe: the link of a campaign invitation', () => {
  it('explains what the button does and does nothing by itself', async () => {
    const backend = open();

    expect(screen.getByRole('heading', { level: 1, name: 'Invitaciones a donar' })).toBeDefined();
    expect(screen.getByText('Si confirmas, dejaremos de enviarte invitaciones a donar.')).toBeDefined();
    expect(screen.getByText('Los avisos de tus citas seguirán llegando.')).toBeDefined();
    expect(button()).not.toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    // Opening the link is not unsubscribing: mail scanners and previews open links too.
    expect(backend.calls).toEqual([]);
    expect(invited(backend)).toBe(true);
  });

  it('takes the code out of the address as soon as it opens, and keeps it nowhere', async () => {
    const stored = vi.spyOn(Storage.prototype, 'setItem');
    const said = ['log', 'info', 'warn', 'error', 'debug'].map((level) => vi.spyOn(console, level as 'log').mockImplementation(() => {}));
    const { auth } = open();

    await waitFor(() => expect(screen.getByText('Fragmento: []')).toBeDefined());
    expect(screen.getByText('Dirección: /unsubscribe')).toBeDefined();
    press();
    await screen.findByText(DONE);

    expect(document.body.textContent).not.toContain(UNSUBSCRIBE_CODE);
    expect(stored).not.toHaveBeenCalled();
    expect(document.cookie).toBe('');
    for (const spy of said) expect(spy).not.toHaveBeenCalled();
    // A public page: it never starts a sign-in.
    for (const start of [auth.login, auth.register, auth.loginWithGoogle]) expect(start).not.toHaveBeenCalled();
  });

  it('unsubscribes when the person presses, once, with the code of the link and nothing else', async () => {
    const backend = open();

    press();
    press();

    expect(await screen.findByText(DONE)).toBeDefined();
    expect(posts(backend.calls)).toHaveLength(1);
    expect(backend.calls[0]).toMatchObject({ method: 'POST', path: '/api/v1/notifications/campaigns/unsubscribe', body: { code: UNSUBSCRIBE_CODE }, ifMatch: null, idempotencyKey: null });
    expect(invited(backend)).toBe(false);
    expect(button()).toBeNull();
    expect(screen.getByText('Los avisos de tus citas seguirán llegando.')).toBeDefined();
    expect(screen.getByText('Si cambias de opinión, ingresa a Yawar y enciende «Recibir invitaciones a donar» en «Canal de los avisos».')).toBeDefined();
  });

  it.each([['a code already used', UNSUBSCRIBE_CODE, true], ['an expired or made-up code', 'bm8tZXMtZGUtbmFkaWU', false]])('says the same after %s', async (_, code, used) => {
    const backend = open(`#${code}`);
    if (used) backend.handle({ method: 'POST', path: '/api/v1/notifications/campaigns/unsubscribe', query: new URLSearchParams(), body: { code } }, []);

    press();

    // The same words whatever the code was: the page never says whether a code belongs to somebody.
    expect(await screen.findByText(DONE)).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(posts(backend.calls)).toHaveLength(1);
  });

  it.each([['no fragment', ''], ['an empty fragment', '#'], ['a code longer than the service takes', `#${'x'.repeat(201)}`]])('with %s it asks nothing and says how to do it from the app', async (_, fragment) => {
    const backend = open(fragment);

    expect(screen.getByText(INCOMPLETE)).toBeDefined();
    expect(screen.getByText('Puedes hacerlo desde la app: ingresa a Yawar, abre «Notificaciones», luego «Canal de los avisos» y apaga «Recibir invitaciones a donar».')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Ir a «Canal de los avisos»' }).getAttribute('href')).toBe('/donor/notifications/settings');
    expect(button()).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(backend.calls).toEqual([]);
  });

  it('says that the link is incomplete when the service rejects the code (400)', async () => {
    const refused = JSON.stringify({ ...NOTIFICATION_PROBLEMS.invalidRequest, fields: ['code'] });
    open(undefined, { intercept: () => new Response(refused, { status: 400, headers: { 'Content-Type': 'application/problem+json' } }) });

    press();

    expect(await screen.findByText(INCOMPLETE)).toBeDefined();
    expect(button()).toBeNull();
    expect(screen.queryByText(DONE)).toBeNull();
  });

  it('waits what a 429 asks, counting down, and then lets the person try again', async () => {
    let limited = true;
    const backend = open(undefined, { intercept: () => (limited ? gateway(429, { 'Retry-After': '30' }) : undefined) });

    press();

    expect(await screen.findByText('Demasiados intentos en poco tiempo.')).toBeDefined();
    const waiting = screen.getByRole<HTMLButtonElement>('button', { name: /^Podrás intentarlo en \d+ s$/ });
    expect(waiting.disabled).toBe(true);
    expect(screen.queryByText(DONE)).toBeNull();
    limited = false;
    // The countdown is one timer per second, each started after the screen shows the second before.
    for (let second = 0; second < 29; second += 1) await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Podrás intentarlo en 1 s' }).disabled).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(1000));

    press();

    expect(await screen.findByText(DONE)).toBeDefined();
    expect(posts(backend.calls)).toHaveLength(2);
  });

  it.each([['503', () => gateway(503)], ['504', () => gateway(504)], ['no connection', () => Promise.reject(new TypeError('Failed to fetch'))]] as const)(
    'after %s it says that nothing is certain and that pressing again is safe',
    async (_, fail) => {
      let failing = true;
      const backend = open(undefined, { intercept: () => (failing ? fail() : undefined) });

      press();

      expect(await screen.findByText('No pudimos confirmar tu pedido.')).toBeDefined();
      expect(screen.getByText('Inténtalo de nuevo: repetirlo no causa ningún problema.')).toBeDefined();
      expect(screen.queryByText(DONE)).toBeNull();
      failing = false;

      press();

      expect(await screen.findByText(DONE)).toBeDefined();
      expect(screen.queryByText('No pudimos confirmar tu pedido.')).toBeNull();
      expect(invited(backend)).toBe(false);
    },
  );
});
