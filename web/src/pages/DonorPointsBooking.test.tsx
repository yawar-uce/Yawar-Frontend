import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient, type PointPageResponse } from '@yawar/shared';
import { POINT_FIXED, POINT_NO_SLOTS, POINT_TEMPORARY } from '@yawar/shared/testing';
import {
  APPOINTMENT_BOOKED,
  PROBLEM_NOT_ELIGIBLE,
  PROBLEM_SLOT_FULL,
} from '@yawar/shared/testing/booking';
import { DONOR_NO_POINT } from '@yawar/shared/testing/donors';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { forgetEligibleFrom, ELIGIBILITY_QUERY_KEY, rememberEligibleFrom } from './booking/EligibilityNotice';
import { DonorPoints } from './DonorPoints';

// Booking from the points screen (HU-07, YAW-239): choose the slot, confirm, read the result. The API is a fake gateway.

const page = (...items: (typeof POINT_FIXED)[]): PointPageResponse => ({ page: 0, size: 20, hasNext: false, items });
const withSlots = (indexes: number[]) => ({ ...POINT_FIXED, freeSlots: indexes.map((index) => POINT_FIXED.freeSlots[index]) });

const problem = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json', ...headers } });
const created = () => Response.json(APPOINTMENT_BOOKED, { status: 201, headers: { ETag: '"0"' } });

interface Gateway {
  /** The points the list serves, one answer per read; the last repeats. */
  lists: PointPageResponse[];
  /** What a POST answers, in order; the last repeats. */
  bookings: Array<() => Response | Promise<Response>>;
}

function renderPage({ lists, bookings }: Gateway, roles: Array<'donor' | 'recruitment'> = ['donor']) {
  let readCount = 0;
  let bookCount = 0;
  const calls: Array<{ method: string; url: string; key: string | null }> = [];
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    // The profile (for the preferred point, YAW-248) is not what these scenarios count: a donor with no preference.
    if (String(input).includes('/api/v1/donors/me')) return Response.json(DONOR_NO_POINT);
    const method = init?.method ?? 'GET';
    calls.push({ method, url: String(input), key: new Headers(init?.headers).get('Idempotency-Key') });
    if (method === 'POST') return bookings[Math.min(bookCount++, bookings.length - 1)]();
    return Response.json(lists[Math.min(readCount++, lists.length - 1)]);
  });
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
  const auth: AuthContextValue = {
    state: { status: 'authenticated', session: { name: 'Ana Torres', roles } },
    login: vi.fn(),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    logout: vi.fn(),
    getToken: vi.fn(),
  };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })}>
      <AuthContext.Provider value={auth}>
        <ApiContext.Provider value={api}>
          <MemoryRouter>
            <DonorPoints />
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  const posts = () => calls.filter((call) => call.method === 'POST');
  const reads = () => calls.filter((call) => call.method === 'GET');
  return { fetchMock, calls, posts, reads };
}

const slotButton = (when: string) => screen.findByRole('button', { name: new RegExp(`^Reservar el ${when}`) });
const MONDAY_0800 = 'lunes 14 de diciembre a las 08:00';
const MONDAY_0830 = 'lunes 14 de diciembre a las 08:30';
const FRIDAY_1830 = 'viernes 18 de diciembre a las 18:30';

afterEach(cleanup);

describe('DonorPoints: booking in three steps', () => {
  it('takes two presses and one request: choose the slot, confirm, and read the result', async () => {
    const { posts, calls } = renderPage({ lists: [page(POINT_FIXED)], bookings: [created] });
    let presses = 0;

    // Step 1: choose a slot of a point.
    fireEvent.click(await slotButton(MONDAY_0800));
    presses += 1;
    // Step 2: the dialog shows what is about to be booked.
    const dialog = await screen.findByRole('dialog', { name: 'Confirma tu reserva' });
    expect(within(dialog).getByText('Cruz Roja Quito')).toBeDefined();
    expect(posts()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar reserva' }));
    presses += 1;
    // Step 3: the appointment, with the way to "Mis citas", without another press.
    expect(await screen.findByRole('dialog', { name: 'Tu cita está reservada' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Ver mis citas' })).toBeDefined();

    expect(presses).toBe(2);
    expect(posts()).toHaveLength(1);
    expect(calls.filter((call) => call.method !== 'GET' && call.method !== 'POST')).toHaveLength(0);
  });

  it('says on the page where and when the appointment is, reads the points again and puts the focus on the point', async () => {
    const { reads } = renderPage({ lists: [page(POINT_FIXED), page(withSlots([1, 2, 3, 4]))], bookings: [created] });

    fireEvent.click(await slotButton(MONDAY_0800));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar reserva' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cerrar' }));

    const notice = await screen.findByText('Tu cita quedó reservada en Cruz Roja Quito el lunes 14 de diciembre a las 08:00 (hora de Ecuador).');
    // The dialog already announced this sentence: the page shows it, in no live region of its own.
    expect(notice.closest('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    expect(within(notice.closest('.booking-notice') as HTMLElement).getByRole('link', { name: 'Ver mis citas' }).getAttribute('href')).toBe('/donor/appointments');
    await waitFor(() => expect(reads()).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole('button', { name: new RegExp(`^Reservar el ${MONDAY_0800}`) })).toBeNull());
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Cruz Roja Quito'));
  });

  it('does not poll: after the booking the points are read once more, and nothing else is asked', async () => {
    const { calls } = renderPage({ lists: [page(POINT_FIXED), page(POINT_FIXED)], bookings: [created] });

    fireEvent.click(await slotButton(MONDAY_0800));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar reserva' }));
    await screen.findByRole('dialog', { name: 'Tu cita está reservada' });
    await waitFor(() => expect(calls.filter((call) => call.method === 'GET')).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(calls.map((call) => call.method)).toEqual(['GET', 'POST', 'GET']);
  });
});

describe('DonorPoints: 409 slot-full', () => {
  it('says it, reads the slots of the point again and puts the focus on what is left of the same day', async () => {
    const { reads } = renderPage({
      lists: [page(POINT_FIXED), page(withSlots([1, 2, 3, 4]))],
      bookings: [() => problem(409, PROBLEM_SLOT_FULL, { 'Retry-After': '5' })],
    });

    fireEvent.click(await slotButton(MONDAY_0800));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar reserva' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Ese cupo ya no está disponible.');
    fireEvent.click(screen.getByRole('button', { name: 'Ver otros horarios' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(
      (await screen.findByText('Ese cupo ya no está disponible. Actualizamos los horarios de Cruz Roja Quito: elige otro.')).closest('[role="status"]'),
    ).not.toBeNull();
    await waitFor(() => expect(reads()).toHaveLength(2));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: `Reservar el ${MONDAY_0830}, 1 cupo` })));
  });

  it('puts the focus on the first slot of the point when the whole day is gone', async () => {
    renderPage({
      lists: [page(POINT_FIXED), page(withSlots([2, 3, 4]))],
      bookings: [() => problem(409, PROBLEM_SLOT_FULL)],
    });

    fireEvent.click(await slotButton(MONDAY_0800));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar reserva' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ver otros horarios' }));

    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: `Reservar el ${FRIDAY_1830}, 2 cupos` })));
  });

  it('puts the focus on the title of the point when it has no slot left', async () => {
    renderPage({
      lists: [page(POINT_FIXED), page({ ...POINT_FIXED, freeSlots: [] })],
      bookings: [() => problem(409, PROBLEM_SLOT_FULL)],
    });

    fireEvent.click(await slotButton(MONDAY_0800));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar reserva' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ver otros horarios' }));

    await waitFor(() => expect(document.activeElement?.textContent).toBe('Cruz Roja Quito'));
    expect(screen.getByText('Sin cupos en los próximos días.')).toBeDefined();
  });

  it('lets the donor choose again: the new confirmation is another intent with a new key', async () => {
    const { posts } = renderPage({
      lists: [page(POINT_FIXED), page(withSlots([1, 2, 3, 4]))],
      bookings: [() => problem(409, PROBLEM_SLOT_FULL), created],
    });

    fireEvent.click(await slotButton(MONDAY_0800));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar reserva' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ver otros horarios' }));
    fireEvent.click(await slotButton(MONDAY_0830));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar reserva' }));
    await screen.findByRole('dialog', { name: 'Tu cita está reservada' });

    const [first, second] = posts();
    expect(first.key).toBeTruthy();
    expect(second.key).toBeTruthy();
    expect(second.key).not.toBe(first.key);
  });
});

describe('DonorPoints: one Idempotency-Key per intent', () => {
  it('reuses the key of a confirmation whose answer was lost, also after the dialog was closed and opened again', async () => {
    const { posts } = renderPage({
      lists: [page(POINT_FIXED)],
      bookings: [() => Promise.reject(new TypeError('offline')), created],
    });

    fireEvent.click(await slotButton(MONDAY_0800));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar reserva' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(await slotButton(MONDAY_0800));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar reserva' }));
    await screen.findByRole('dialog', { name: 'Tu cita está reservada' });

    const keys = posts().map((call) => call.key);
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  it('makes a new key when the donor picks another slot', async () => {
    const { posts } = renderPage({
      lists: [page(POINT_FIXED)],
      bookings: [() => Promise.reject(new TypeError('offline')), () => Promise.reject(new TypeError('offline')), created],
    });

    fireEvent.click(await slotButton(MONDAY_0800));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar reserva' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(await slotButton(MONDAY_0830));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar reserva' }));
    await screen.findByRole('alert');

    const keys = posts().map((call) => call.key);
    expect(keys).toHaveLength(2);
    expect(keys[1]).not.toBe(keys[0]);
  });

  it('never puts the key anywhere in the browser storage', async () => {
    const { posts } = renderPage({ lists: [page(POINT_FIXED)], bookings: [created] });

    fireEvent.click(await slotButton(MONDAY_0800));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar reserva' }));
    await screen.findByRole('dialog', { name: 'Tu cita está reservada' });

    const key = posts()[0].key ?? '';
    expect(key).not.toBe('');
    expect(JSON.stringify([localStorage, sessionStorage, { ...localStorage }, { ...sessionStorage }])).not.toContain(key);
    expect(document.cookie).not.toContain(key);
  });
});

describe('DonorPoints: the eligibility notice', () => {
  it('keeps «Puedes donar desde el 4 de marzo de 2027.» visible on the page after a 422 not-eligible with a date', async () => {
    renderPage({ lists: [page(POINT_FIXED)], bookings: [() => problem(422, PROBLEM_NOT_ELIGIBLE)] });

    expect(screen.queryByText(/Puedes donar desde/)).toBeNull();
    fireEvent.click(await slotButton(MONDAY_0800));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar reserva' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Puedes donar desde el 4 de marzo de 2027.');
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Puedes donar desde el 4 de marzo de 2027.')).toBeDefined();
  });

  it('is not shown to staff, and the donor sees nothing before the API says it', async () => {
    renderPage({ lists: [page(POINT_FIXED)], bookings: [created] }, ['recruitment']);
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    expect(screen.queryByText(/Puedes donar desde/)).toBeNull();
  });
});

describe('DonorPoints: the eligibility entry of the cache', () => {
  afterEach(() => vi.useRealTimers());

  it('is never collected while the page is open, whether or not a component watches it', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const client = new QueryClient();

    rememberEligibleFrom(client, '2027-03-04');
    vi.advanceTimersByTime(60 * 60 * 1000);

    expect(client.getQueryCache().find({ queryKey: ELIGIBILITY_QUERY_KEY })?.options.gcTime).toBe(Infinity);
    expect(client.getQueryData(ELIGIBILITY_QUERY_KEY)).toBe('2027-03-04');
  });

  it('is forgotten once the donor booked', () => {
    const client = new QueryClient();
    rememberEligibleFrom(client, '2027-03-04');

    forgetEligibleFrom(client);

    expect(client.getQueryData(ELIGIBILITY_QUERY_KEY)).toBeUndefined();
  });
});

describe('DonorPoints: slots and schedule on a phone', () => {
  const headings = () => within(screen.getByRole('article', { name: 'Cruz Roja Quito' })).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);

  it('puts the slots to book before the weekly schedule for a donor', async () => {
    renderPage({ lists: [page(POINT_FIXED)], bookings: [created] });
    await slotButton(MONDAY_0800);

    expect(headings()).toEqual(['Cupos de los próximos días', 'Horario semanal (hora de Ecuador)']);
  });

  it('keeps the schedule first for staff, who only read', async () => {
    renderPage({ lists: [page(POINT_FIXED)], bookings: [created] }, ['recruitment']);
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    expect(headings()).toEqual(['Horario semanal (hora de Ecuador)', 'Cupos de los próximos días']);
  });
});

describe('DonorPoints: who can book', () => {
  it('gives staff no slot button, so nothing can open the dialog', async () => {
    renderPage({ lists: [page(POINT_FIXED, POINT_TEMPORARY, POINT_NO_SLOTS)], bookings: [created] }, ['recruitment']);
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens no dialog and books nothing by itself: only a donor who picks a slot gets one', async () => {
    const { posts } = renderPage({ lists: [page(POINT_FIXED)], bookings: [created] });
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(posts()).toHaveLength(0);
  });
});
