import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient, isIdempotencyKey } from '@yawar/shared';
import { POINT_FIXED } from '@yawar/shared/testing';
import {
  APPOINTMENT_BOOKED,
  PROBLEM_ALREADY_BOOKED,
  PROBLEM_APPOINTMENT_BUSY,
  PROBLEM_DONOR_NOT_READY,
  PROBLEM_NOT_ELIGIBLE,
  PROBLEM_NOT_ELIGIBLE_NO_DATE,
  PROBLEM_SLOT_FULL,
} from '@yawar/shared/testing/booking';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../../api/context';
import { AuthContext, type AuthContextValue } from '../../auth/context';
import { BookingDialog } from './BookingDialog';
import { createBookingIntents } from './bookingFlow';
import { ELIGIBILITY_QUERY_KEY } from './EligibilityNotice';

type Reply = () => Response | Promise<Response>;

const slot = POINT_FIXED.freeSlots[0];
/** What the dialog hands the page after a slot-full: the page reads the slots again and says the dialog's own words. */
const REFRESH_AFTER_SLOT_FULL = {
  kind: 'refresh',
  failure: { kind: 'slot-full' },
  notice: 'Ese cupo ya no está disponible. Actualizamos los horarios de Cruz Roja Quito: elige otro.',
};
const problem = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json', ...headers } });
const created = () => Response.json(APPOINTMENT_BOOKED, { status: 201, headers: { ETag: '"0"' } });

/** Renders the dialog over a fake gateway that answers in order (the last answer repeats). */
function renderDialog(...replies: Reply[]) {
  const queue = [...replies];
  const fetchMock = vi.fn<typeof fetch>(async () => (queue.length > 1 ? queue.shift()! : queue[0] ?? created)());
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const intents = createBookingIntents();
  const discard = vi.spyOn(intents, 'discard');
  const onClose = vi.fn();
  const auth: AuthContextValue = {
    state: { status: 'authenticated', session: { name: 'Ana Torres', roles: ['donor'] } },
    login: vi.fn(),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    logout: vi.fn(),
    getToken: vi.fn(),
  };
  render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth}>
        <ApiContext.Provider value={api}>
          <MemoryRouter>
            <BookingDialog point={POINT_FIXED} slot={slot} intents={intents} onClose={onClose} />
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  const keysSent = () => fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get('Idempotency-Key'));
  return { fetchMock, client, invalidate, intents, discard, onClose, auth, keysSent };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const confirmButton = () => screen.getByRole('button', { name: 'Confirmar reserva' });
const flush = () => act(async () => vi.advanceTimersByTimeAsync(0));

describe('BookingDialog: step 2, the confirmation', () => {
  it('shows the point, the address, the day and the hour in Ecuador time, and asks nothing yet', () => {
    const { fetchMock } = renderDialog();

    const dialog = screen.getByRole('dialog', { name: 'Confirma tu reserva' });
    const summary = within(dialog).getByText('Punto').closest('dl') as HTMLElement;

    expect(summary.textContent).toContain('Cruz Roja Quito');
    expect(summary.textContent).toContain('Av. Colombia y Elia Liut, Quito');
    expect(summary.textContent).toContain('Lunes 14 de diciembre');
    expect(summary.textContent).toContain('08:00 (hora de Ecuador)');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('puts the focus on the confirm button and names the X apart from the other buttons', () => {
    renderDialog();

    expect(document.activeElement).toBe(confirmButton());
    expect(screen.getByRole('button', { name: 'Cerrar diálogo' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Volver' })).toBeDefined();
  });

  it('closes without booking from "Volver" and from the X', () => {
    const first = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    expect(first.onClose).toHaveBeenCalledWith({ kind: 'dismissed' });
    expect(first.fetchMock).not.toHaveBeenCalled();
    cleanup();

    const second = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar diálogo' }));
    expect(second.onClose).toHaveBeenCalledWith({ kind: 'dismissed' });
  });

  it('has one polite status region, mounted with the dialog', () => {
    renderDialog();

    const regions = screen.getAllByRole('status');

    expect(regions).toHaveLength(1);
    expect(regions[0].textContent).toBe('');
  });
});

describe('BookingDialog: step 3, the booking', () => {
  it('sends one POST with the slot and an Idempotency-Key the API accepts, and shows the appointment', async () => {
    const { fetchMock, keysSent } = renderDialog(created);

    fireEvent.click(confirmButton());

    expect(await screen.findByRole('dialog', { name: 'Tu cita está reservada' })).toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('http://gateway/api/v1/appointments');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ slotId: slot.id });
    expect(isIdempotencyKey(keysSent()[0] ?? '')).toBe(true);
    expect(screen.getByRole('status').textContent).toBe(
      'Tu cita quedó reservada en Cruz Roja Quito el lunes 14 de diciembre a las 08:00 (hora de Ecuador). Código de cita: 0 0 0 0 0 1.',
    );
  });

  it('shows the code to show on arrival once the appointment is booked, and not before', async () => {
    renderDialog(created);
    expect(screen.queryByText(/^Código de cita: /)).toBeNull();

    fireEvent.click(confirmButton());

    // Seen as «000 001» in the box, with the hint under it.
    expect(await screen.findByText('000 001')).toBeDefined();
    expect(screen.getByText('Muestra este código al llegar al punto.')).toBeDefined();
  });

  it('announces the code spelled as part of the success sentence, so a screen reader user hears it', async () => {
    renderDialog(created);
    fireEvent.click(confirmButton());
    await screen.findByText('000 001');

    const live = screen.getByRole('status');

    expect(live.textContent).toContain('Código de cita: 0 0 0 0 0 1.');
  });

  it('offers "Ver mis citas" and puts the focus on it, then "Cerrar" hands the appointment to the page', async () => {
    const { onClose } = renderDialog(created);

    fireEvent.click(confirmButton());
    const link = await screen.findByRole('link', { name: 'Ver mis citas' });

    expect(link.getAttribute('href')).toBe('/donor/appointments');
    await waitFor(() => expect(document.activeElement).toBe(link));
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(onClose).toHaveBeenCalledWith({ kind: 'booked', appointment: APPOINTMENT_BOOKED });
  });

  it('reads the points and the appointments again, forgets the key and forgets the eligibility notice', async () => {
    const { invalidate, discard, client } = renderDialog(created);
    client.setQueryData(ELIGIBILITY_QUERY_KEY, '2027-03-04');

    fireEvent.click(confirmButton());
    await screen.findByRole('dialog', { name: 'Tu cita está reservada' });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['donation-points'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['appointments', 'me'] });
    expect(discard).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(ELIGIBILITY_QUERY_KEY)).toBeUndefined();
  });

  it('ignores a second press while the request is out: one request, one key', async () => {
    let answer: (response: Response) => void = () => {};
    const { fetchMock } = renderDialog(() => new Promise<Response>((resolve) => (answer = resolve)));

    fireEvent.click(confirmButton());
    fireEvent.click(confirmButton());
    fireEvent.click(confirmButton());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    answer(created());

    await screen.findByRole('dialog', { name: 'Tu cita está reservada' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('says it is working, marks the button busy and cannot be closed while the request is out', async () => {
    let answer: (response: Response) => void = () => {};
    const { fetchMock, onClose } = renderDialog(() => new Promise<Response>((resolve) => (answer = resolve)));

    fireEvent.click(confirmButton());

    expect(screen.getByRole('status').textContent).toBe('Reservando tu cupo…');
    expect(confirmButton().getAttribute('aria-busy')).toBe('true');
    expect((screen.getByRole('button', { name: 'Cerrar diálogo' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Volver' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(onClose).not.toHaveBeenCalled();

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    answer(created());
    await screen.findByRole('dialog', { name: 'Tu cita está reservada' });
  });
});

describe('BookingDialog: what each answer says and offers', () => {
  it('says the slot is gone on 409 slot-full, closes asking the page to read the slots again, and forgets the key', async () => {
    const { onClose, discard } = renderDialog(() => problem(409, PROBLEM_SLOT_FULL, { 'Retry-After': '5' }));

    fireEvent.click(confirmButton());

    expect((await screen.findByRole('alert')).textContent).toContain('Ese cupo ya no está disponible.');
    expect(discard).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ver otros horarios' })));
    fireEvent.click(screen.getByRole('button', { name: 'Ver otros horarios' }));
    expect(onClose).toHaveBeenCalledWith(REFRESH_AFTER_SLOT_FULL);
  });

  it('asks to read the slots again also when it is closed with the X after a slot-full', async () => {
    const { onClose } = renderDialog(() => problem(409, PROBLEM_SLOT_FULL));

    fireEvent.click(confirmButton());
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar diálogo' }));

    expect(onClose).toHaveBeenCalledWith(REFRESH_AFTER_SLOT_FULL);
  });

  it('explains already-booked and links to "Mis citas"', async () => {
    renderDialog(() => problem(409, PROBLEM_ALREADY_BOOKED));

    fireEvent.click(confirmButton());

    expect((await screen.findByRole('alert')).textContent).toContain('Ya tienes una cita activa');
    expect(screen.getByRole('link', { name: 'Ver mis citas' }).getAttribute('href')).toBe('/donor/appointments');
  });

  it('says from which day she can donate on 422 not-eligible, as a local date, and remembers it for the page', async () => {
    const { client } = renderDialog(() => problem(422, PROBLEM_NOT_ELIGIBLE));

    fireEvent.click(confirmButton());

    expect((await screen.findByRole('alert')).textContent).toBe('Puedes donar desde el 4 de marzo de 2027.');
    expect(client.getQueryData(ELIGIBILITY_QUERY_KEY)).toBe('2027-03-04');
  });

  it('gives a generic message, and remembers nothing, when not-eligible has no date', async () => {
    const { client } = renderDialog(() => problem(422, PROBLEM_NOT_ELIGIBLE_NO_DATE));

    fireEvent.click(confirmButton());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('no se cumple el intervalo entre donaciones');
    expect(alert.textContent).not.toMatch(/Puedes donar desde/);
    expect(client.getQueryData(ELIGIBILITY_QUERY_KEY)).toBeUndefined();
  });

  it('sends a donor whose session expired to sign in again, with no retry', async () => {
    const { auth, fetchMock } = renderDialog(() => new Response(null, { status: 401 }));

    fireEvent.click(confirmButton());
    await screen.findByRole('alert');

    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));
    expect(auth.login).toHaveBeenCalledWith('/donor/points');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('tells plainly that the reservation may exist after a lost answer, and retries with the SAME key', async () => {
    const { fetchMock, keysSent, discard, intents } = renderDialog(
      () => Promise.reject(new TypeError('offline')),
      created,
    );

    fireEvent.click(confirmButton());

    expect((await screen.findByRole('alert')).textContent).toContain('no sabemos si tu cita quedó reservada');
    expect(discard).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    await screen.findByRole('dialog', { name: 'Tu cita está reservada' });
    const [first, second] = keysSent();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(second).toBe(first);
    expect(intents.keyFor(slot.id)).not.toBe(first);
  });

  it('keeps the key of a lost answer for the next time the donor picks the same slot', async () => {
    const { intents, keysSent } = renderDialog(() => Promise.reject(new TypeError('offline')));

    fireEvent.click(confirmButton());
    await screen.findByRole('alert');

    expect(intents.keyFor(slot.id)).toBe(keysSent()[0]);
  });

  it('makes a new key for the next intent after a final answer', async () => {
    const { intents, keysSent } = renderDialog(() => problem(409, PROBLEM_SLOT_FULL));

    fireEvent.click(confirmButton());
    await screen.findByRole('alert');

    expect(intents.keyFor(slot.id)).not.toBe(keysSent()[0]);
  });
});

describe('BookingDialog: when the outcome is not known', () => {
  const read = (invalidate: { mock: { calls: unknown[][] } }) => invalidate.mock.calls.map(([filters]) => JSON.stringify(filters));

  it.each([
    ['a lost answer', () => Promise.reject(new TypeError('offline'))],
    ['a 502 from the gateway', () => problem(502, { status: 502 })],
  ])('reads the appointments and the points again when the donor closes the dialog after %s', async (_name, reply) => {
    const { invalidate, onClose } = renderDialog(reply);

    fireEvent.click(confirmButton());
    await screen.findByRole('alert');
    expect(invalidate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));

    expect(read(invalidate)).toEqual(expect.arrayContaining([JSON.stringify({ queryKey: ['appointments', 'me'] }), JSON.stringify({ queryKey: ['donation-points'] })]));
    expect(onClose).toHaveBeenCalledWith({ kind: 'dismissed' });
  });

  it('offers "Ver mis citas" next to "Reintentar", and reads the lists again when she follows it', async () => {
    const { invalidate } = renderDialog(() => Promise.reject(new TypeError('offline')));

    fireEvent.click(confirmButton());
    await screen.findByRole('alert');
    const link = screen.getByRole('link', { name: 'Ver mis citas' });

    expect(link.getAttribute('href')).toBe('/donor/appointments');
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeDefined();
    fireEvent.click(link);
    expect(read(invalidate)).toContain(JSON.stringify({ queryKey: ['appointments', 'me'] }));
  });

  it('does not offer "Ver mis citas" before anything was sent, nor after an answer that settles it', async () => {
    renderDialog(() => problem(409, PROBLEM_SLOT_FULL));
    expect(screen.queryByRole('link', { name: 'Ver mis citas' })).toBeNull();

    fireEvent.click(confirmButton());
    await screen.findByRole('alert');

    expect(screen.queryByRole('link', { name: 'Ver mis citas' })).toBeNull();
  });

  it('does not read the lists again when the donor closes the dialog after a final answer: the page does it for a slot-full', async () => {
    const { invalidate } = renderDialog(() => problem(422, PROBLEM_NOT_ELIGIBLE));

    fireEvent.click(confirmButton());
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));

    expect(invalidate).not.toHaveBeenCalled();
  });

  it('stops repeating by itself when the service asks for more than 10 s, and keeps the key for the manual retry', async () => {
    const { fetchMock, keysSent } = renderDialog(() => problem(503, PROBLEM_APPOINTMENT_BUSY, { 'Retry-After': '30' }), created);

    fireEvent.click(confirmButton());

    expect((await screen.findByRole('alert')).textContent).toContain('El servicio está ocupado');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    await screen.findByRole('dialog', { name: 'Tu cita está reservada' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(new Set(keysSent()).size).toBe(1);
  });
});

describe('BookingDialog: leaving while the request is out', () => {
  it('does not drop a 201 that arrives after the dialog is gone: lists read again, notice forgotten, key spent', async () => {
    let answer: () => void = () => {};
    const { fetchMock, invalidate, client, discard } = renderDialog(() => new Promise<Response>((resolve) => (answer = () => resolve(created()))));
    client.setQueryData(ELIGIBILITY_QUERY_KEY, '2027-03-04');

    fireEvent.click(confirmButton());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    cleanup();
    answer();

    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['appointments', 'me'] }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['donation-points'] });
    expect(client.getQueryData(ELIGIBILITY_QUERY_KEY)).toBeUndefined();
    expect(discard).toHaveBeenCalledWith(slot.id);
  });

  it('keeps the key of a failure whose result is unknown when the dialog is gone, and shows nothing', async () => {
    let fail: () => void = () => {};
    const { fetchMock, discard, invalidate } = renderDialog(() => new Promise<Response>((_resolve, reject) => (fail = () => reject(new TypeError('offline')))));

    fireEvent.click(confirmButton());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    cleanup();
    fail();
    await act(async () => {});

    expect(discard).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('stays open when the browser closes it while the request is out (a second Esc that cannot be cancelled)', async () => {
    let answer: () => void = () => {};
    const { fetchMock, onClose } = renderDialog(() => new Promise<Response>((resolve) => (answer = () => resolve(created()))));

    fireEvent.click(confirmButton());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const dialog = screen.getByRole('dialog');
    dialog.removeAttribute('open');
    fireEvent(dialog, new Event('close', { bubbles: false }));

    expect(dialog.hasAttribute('open')).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
    answer();
    expect(await screen.findByRole('dialog', { name: 'Tu cita está reservada' })).toBeDefined();
    expect(screen.getByRole('status').textContent).toContain('Tu cita quedó reservada');
  });
});

describe('BookingDialog: donor-not-ready and busy', () => {
  it('shows "Estamos preparando tu cuenta…", repeats by itself after Retry-After with the same key, and books', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { fetchMock, keysSent } = renderDialog(() => problem(409, PROBLEM_DONOR_NOT_READY, { 'Retry-After': '5' }), created);

    fireEvent.click(confirmButton());
    await flush();

    expect(screen.getByRole('status').textContent).toBe('Estamos preparando tu cuenta…');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(4999));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(1));

    expect(screen.getByRole('dialog', { name: 'Tu cita está reservada' })).toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(new Set(keysSent()).size).toBe(1);
  });

  it('gives up after a few repeats with a clear message and a manual retry that keeps the key', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { fetchMock, keysSent } = renderDialog(
      () => problem(409, PROBLEM_DONOR_NOT_READY, { 'Retry-After': '5' }),
      () => problem(409, PROBLEM_DONOR_NOT_READY, { 'Retry-After': '5' }),
      () => problem(409, PROBLEM_DONOR_NOT_READY, { 'Retry-After': '5' }),
      () => problem(409, PROBLEM_DONOR_NOT_READY, { 'Retry-After': '5' }),
      created,
    );

    fireEvent.click(confirmButton());
    await flush();
    for (let wait = 0; wait < 3; wait += 1) await act(async () => vi.advanceTimersByTimeAsync(5000));

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(screen.getByRole('alert').textContent).toContain('Todavía estamos preparando tu cuenta');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await flush();

    expect(screen.getByRole('dialog', { name: 'Tu cita está reservada' })).toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(new Set(keysSent()).size).toBe(1);
  });

  it('repeats a 503 busy-try-again after its Retry-After, with the same key', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { fetchMock, keysSent } = renderDialog(() => problem(503, PROBLEM_APPOINTMENT_BUSY, { 'Retry-After': '2' }), created);

    fireEvent.click(confirmButton());
    await flush();

    expect(screen.getByRole('status').textContent).toContain('El servicio está ocupado');
    await act(async () => vi.advanceTimersByTimeAsync(2000));

    expect(screen.getByRole('dialog', { name: 'Tu cita está reservada' })).toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(new Set(keysSent()).size).toBe(1);
  });

  it('can be closed while it waits to repeat, and then sends nothing more', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { fetchMock, onClose } = renderDialog(() => problem(409, PROBLEM_DONOR_NOT_READY, { 'Retry-After': '5' }), created);

    fireEvent.click(confirmButton());
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    await act(async () => vi.advanceTimersByTimeAsync(20_000));

    expect(onClose).toHaveBeenCalledWith({ kind: 'dismissed' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
