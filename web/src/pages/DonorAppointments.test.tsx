import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient } from '@yawar/shared';
import {
  APPOINTMENT_BOOKED,
  APPOINTMENT_BOOKED_SOUTH,
  APPOINTMENT_CANCELLED_BY_DONOR,
  APPOINTMENT_COMPLETED,
  APPOINTMENT_NO_SHOW,
  APPOINTMENTS_PAGE_EMPTY,
  APPOINTMENTS_PAGE_FIRST,
  APPOINTMENTS_PAGE_LAST,
  APPOINTMENTS_PAGE_ONLY,
  PROBLEM_APPOINTMENT_BUSY,
  PROBLEM_INVALID_APPOINTMENT_REQUEST,
} from '@yawar/shared/testing/booking';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { DonorAppointments } from './DonorAppointments';

type Answer = () => Response;

/** Sunday 13 December 2026, 10:00 in Ecuador: the slots of Monday the 14th are in the future. */
const NOW = new Date('2026-12-13T15:00:00Z');

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: NOW }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** Serves the pages of the appointments by their `page` query, like the gateway. */
function renderAppointments(answer: (page: number) => Answer | Response, client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const page = Number(new URL(String(input)).searchParams.get('page'));
    const result = answer(page);
    return typeof result === 'function' ? result() : result;
  });
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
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
            <DonorAppointments />
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { auth, fetchMock };
}

const problem = (status: number, body: unknown = { status }, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json', ...headers } });

const onlyPage = () => Response.json(APPOINTMENTS_PAGE_ONLY);
const card = (index: number) => screen.getAllByRole('article')[index];

describe('DonorAppointments', () => {
  it('shows the loading state, then the appointments, and puts the focus on the title', async () => {
    renderAppointments(onlyPage);

    expect(screen.getByText('Cargando tus citas…')).toBeDefined();
    expect((await screen.findAllByRole('article')).length).toBeGreaterThan(0);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Mis citas' })));
  });

  it('asks the gateway for the first page of 20 and reads it once: no polling', async () => {
    const { fetchMock } = renderAppointments(onlyPage);
    await screen.findAllByRole('article');
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway/api/v1/appointments/me?page=0&size=20');
  });

  it('puts the upcoming appointment first, under its own heading, and the history after it', async () => {
    renderAppointments(onlyPage);
    await screen.findAllByRole('article');

    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Tu próxima cita', 'Historial']);
    const upcoming = within(screen.getByRole('region', { name: 'Tu próxima cita' }));
    expect(upcoming.getAllByRole('article')).toHaveLength(1);
    expect(within(upcoming.getByRole('article')).getByRole('heading', { level: 3, name: 'Cruz Roja Quito' })).toBeDefined();
    expect(within(screen.getByRole('region', { name: 'Historial' })).getAllByRole('article')).toHaveLength(5);
  });

  it('says the point, the address, the Ecuador day and hour and the status of each appointment', async () => {
    renderAppointments(onlyPage);
    await screen.findAllByRole('article');
    const first = within(card(0));

    expect(first.getByRole('heading', { level: 3, name: APPOINTMENT_BOOKED.pointName })).toBeDefined();
    expect(first.getByText(APPOINTMENT_BOOKED.pointAddress)).toBeDefined();
    expect(first.getByText('Lunes 14 de diciembre de 2026 a las 08:00')).toBeDefined();
    expect(first.getByText('Reservada')).toBeDefined();
    expect(first.getByText('Lunes 14 de diciembre de 2026 a las 08:00').getAttribute('datetime')).toBe(APPOINTMENT_BOOKED.startsAt);
  });

  it('shows the code to show on arrival on the upcoming appointment, and on none of the history', async () => {
    renderAppointments(onlyPage);
    await screen.findAllByRole('article');

    const upcoming = within(screen.getByRole('region', { name: 'Tu próxima cita' }));
    const history = within(screen.getByRole('region', { name: 'Historial' }));

    expect(upcoming.getByText('000 001')).toBeDefined();
    expect(upcoming.getByText('Muestra este código al llegar al punto.')).toBeDefined();
    expect(history.queryByText(/^Código de cita: /)).toBeNull();
    expect(history.queryByText('Muestra este código al llegar al punto.')).toBeNull();
  });

  it('gives each upcoming appointment its own code', async () => {
    const page = { ...APPOINTMENTS_PAGE_ONLY, items: [APPOINTMENT_BOOKED_SOUTH, APPOINTMENT_BOOKED] };
    renderAppointments(() => Response.json(page));
    await screen.findAllByRole('article');

    expect(screen.getAllByRole('article').map((article) => within(article).getByText(/^Código de cita: /).textContent)).toEqual(['Código de cita: 0 0 0 0 0 1', 'Código de cita: 0 0 0 0 0 2']);
  });

  it('removes the code with the appointment when its hour has passed and it moves to the history', async () => {
    renderAppointments(onlyPage);
    await screen.findAllByRole('article');
    expect(screen.getAllByText(/^Código de cita: /)).toHaveLength(1);

    cleanup();
    vi.setSystemTime(new Date('2026-12-14T14:00:00Z'));
    renderAppointments(onlyPage);
    await screen.findAllByRole('article');

    expect(screen.queryByText(/^Código de cita: /)).toBeNull();
  });

  it('tells the status of the history in words: who cancelled, completed and no-show, with no accusation', async () => {
    renderAppointments(onlyPage);
    await screen.findAllByRole('article');

    const statuses = screen.getAllByRole('article').map((article) => within(article).getByText(/^(Reservada|Cancelada|Completada|No asististe)/).textContent);

    expect(statuses).toEqual(['Reservada', 'Cancelada por ti', 'Cancelada porque el punto cerró', 'Cancelada por reprogramación', 'Completada', 'No asististe']);
    expect(screen.queryByText(/faltaste|no te presentaste|incumpl/i)).toBeNull();
  });

  it('lists several upcoming appointments soonest first', async () => {
    const page = { ...APPOINTMENTS_PAGE_ONLY, items: [APPOINTMENT_BOOKED_SOUTH, APPOINTMENT_BOOKED, APPOINTMENT_COMPLETED] };
    renderAppointments(() => Response.json(page));
    await screen.findAllByRole('article');

    expect(screen.getByRole('heading', { level: 2, name: 'Tus próximas citas' })).toBeDefined();
    expect(screen.getAllByRole('article').map((article) => within(article).getByRole('heading', { level: 3 }).textContent)).toEqual([
      APPOINTMENT_BOOKED.pointName,
      APPOINTMENT_BOOKED_SOUTH.pointName,
      APPOINTMENT_COMPLETED.pointName,
    ]);
  });

  it('moves a booked appointment whose hour has passed to the history', async () => {
    vi.setSystemTime(new Date('2026-12-14T15:00:00Z'));
    renderAppointments(() => Response.json({ ...APPOINTMENTS_PAGE_ONLY, items: [APPOINTMENT_BOOKED] }));
    await screen.findAllByRole('article');

    expect(screen.getByText('No tienes citas próximas.')).toBeDefined();
    expect(within(screen.getByRole('region', { name: 'Historial' })).getByText('Reservada, la hora ya pasó')).toBeDefined();
  });

  it('says there is nothing coming, with a link to the points, when only the history is left', async () => {
    renderAppointments(() => Response.json({ ...APPOINTMENTS_PAGE_ONLY, items: [APPOINTMENT_CANCELLED_BY_DONOR, APPOINTMENT_NO_SHOW] }));
    await screen.findAllByRole('article');

    const none = screen.getByText('No tienes citas próximas.').closest('p') as HTMLElement;

    expect(within(none).getByRole('link', { name: 'Ver puntos de donación' }).getAttribute('href')).toBe('/donor/points');
  });

  it('shows the empty state with a way to the points when there is no appointment at all', async () => {
    renderAppointments(() => Response.json(APPOINTMENTS_PAGE_EMPTY));

    expect(await screen.findByText('Aún no tienes citas.')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Ver puntos de donación' }).getAttribute('href')).toBe('/donor/points');
    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull();
  });

  it('gives the way back to the donor portal and states that the hours are Ecuador time', async () => {
    renderAppointments(onlyPage);

    expect(screen.getByRole('link', { name: 'Volver al portal del donante' }).getAttribute('href')).toBe('/donor');
    expect(screen.getByText('Los horarios son hora de Ecuador.')).toBeDefined();
    await screen.findAllByRole('article');
  });

  it('shows how old the data is when the gateway serves a cached answer, and nothing otherwise', async () => {
    renderAppointments(() => Response.json(APPOINTMENTS_PAGE_ONLY, { headers: { 'X-Data-Age': '42' } }));
    expect(await screen.findByText('Actualizado hace 42 s.')).toBeDefined();
    cleanup();

    renderAppointments(onlyPage);
    await screen.findAllByRole('article');
    expect(screen.queryByText(/Actualizado hace/)).toBeNull();
  });

  it('keeps the data for 15 s: coming back to the screen does not read the appointments again', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
    const first = renderAppointments(onlyPage, client);
    await screen.findAllByRole('article');
    cleanup();

    const second = renderAppointments(onlyPage, client);
    await screen.findAllByRole('article');

    expect(first.fetchMock).toHaveBeenCalledTimes(1);
    expect(second.fetchMock).not.toHaveBeenCalled();
  });
});

describe('DonorAppointments: a page left open past a start time', () => {
  // Every timer is faked here (the screen waits for the next start with one timer), so time moves only when the test says so.
  beforeEach(() => vi.useFakeTimers({ now: NOW }));
  const settle = (milliseconds = 10) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(milliseconds);
    });
  const msUntil = (startsAt: string) => Date.parse(startsAt) - Date.now();
  const keepForever = () => new QueryClient({ defaultOptions: { queries: { retryDelay: 0, gcTime: Infinity } } });

  it('moves the appointment to the history when its hour arrives, without a new request', async () => {
    const { fetchMock } = renderAppointments(() => Response.json({ ...APPOINTMENTS_PAGE_ONLY, items: [APPOINTMENT_BOOKED] }), keepForever());
    await settle();
    expect(screen.getByRole('heading', { level: 2, name: 'Tu próxima cita' })).toBeDefined();

    await settle(msUntil(APPOINTMENT_BOOKED.startsAt) - 1000);
    expect(screen.getByRole('heading', { level: 2, name: 'Tu próxima cita' })).toBeDefined();

    await settle(2000);
    expect(screen.queryByRole('heading', { level: 2, name: 'Tu próxima cita' })).toBeNull();
    expect(screen.getByText('No tienes citas próximas.')).toBeDefined();
    expect(within(screen.getByRole('region', { name: 'Historial' })).getByText('Reservada, la hora ya pasó')).toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('waits for each start in turn, the soonest first', async () => {
    const items = [APPOINTMENT_BOOKED_SOUTH, APPOINTMENT_BOOKED].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    renderAppointments(() => Response.json({ ...APPOINTMENTS_PAGE_ONLY, items }), keepForever());
    await settle();
    expect(screen.getByRole('heading', { level: 2, name: 'Tus próximas citas' })).toBeDefined();

    await settle(msUntil(items[0].startsAt) + 1000);
    expect(screen.getByRole('heading', { level: 2, name: 'Tu próxima cita' })).toBeDefined();
    expect(within(screen.getByRole('region', { name: 'Tu próxima cita' })).getByRole('heading', { level: 3 }).textContent).toBe(items[1].pointName);

    await settle(msUntil(items[1].startsAt) + 1000);
    expect(screen.getByText('No tienes citas próximas.')).toBeDefined();
  });

  it('sets no timer when nothing is upcoming, and clears the one it set when the page closes', async () => {
    renderAppointments(() => Response.json({ ...APPOINTMENTS_PAGE_ONLY, items: [APPOINTMENT_COMPLETED] }), keepForever());
    await settle();
    const withoutUpcoming = vi.getTimerCount();
    cleanup();

    renderAppointments(() => Response.json({ ...APPOINTMENTS_PAGE_ONLY, items: [APPOINTMENT_BOOKED] }), keepForever());
    await settle();
    const withUpcoming = vi.getTimerCount();
    cleanup();

    const afterClosing = vi.getTimerCount();

    expect(withUpcoming).toBe(withoutUpcoming + 1);
    expect(afterClosing).toBeLessThan(withUpcoming);
    // Time passing after the page closed fires nothing that could still touch the screen.
    await settle(msUntil(APPOINTMENT_BOOKED.startsAt) + 1000);
    expect(vi.getTimerCount()).toBe(afterClosing);
  });
});

describe('DonorAppointments: more appointments', () => {
  const pages = (page: number) => Response.json(page === 0 ? APPOINTMENTS_PAGE_FIRST : APPOINTMENTS_PAGE_LAST);

  it('loads the next page on demand, moves the focus to its first appointment and removes the button at the end', async () => {
    const { fetchMock } = renderAppointments(pages);
    await screen.findAllByRole('article');
    expect(screen.getAllByRole('article')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(6));
    expect(fetchMock.mock.calls[1][0]).toBe('http://gateway/api/v1/appointments/me?page=1&size=20');
    expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull();
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Cruz Roja Quito'));
    expect(document.activeElement?.tagName).toBe('H3');
  });

  it('keeps the appointments and offers to try again when the next page fails', async () => {
    let second = 0;
    renderAppointments((page) => {
      if (page === 0) return Response.json(APPOINTMENTS_PAGE_FIRST);
      second += 1;
      return second < 3 ? problem(503, PROBLEM_APPOINTMENT_BUSY, { 'Retry-After': '0' }) : Response.json(APPOINTMENTS_PAGE_LAST);
    });
    await screen.findAllByRole('article');

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('No pudimos cargar más citas');
    await waitFor(() => expect(alert.contains(document.activeElement)).toBe(true));
    expect(screen.getAllByRole('article')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(6));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says so, and moves the focus to the message, when the next page only repeats what is shown', async () => {
    renderAppointments((page) => Response.json(page === 0 ? APPOINTMENTS_PAGE_FIRST : { page: 1, size: 20, hasNext: false, items: [APPOINTMENT_BOOKED] }));
    await screen.findAllByRole('article');

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    const message = await screen.findByText('Ya ves todas tus citas.');
    await waitFor(() => expect(document.activeElement).toBe(message));
    expect(message.getAttribute('role')).toBe('status');
    expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull();
  });
});

describe('DonorAppointments: errors', () => {
  it('offers to retry a failure that may pass, and shows the appointments when it does', async () => {
    let calls = 0;
    renderAppointments(() => {
      calls += 1;
      // The first read and its automatic retry fail; the user's retry works.
      return calls <= 2 ? problem(503, PROBLEM_APPOINTMENT_BUSY, { 'Retry-After': '0' }) : Response.json(APPOINTMENTS_PAGE_ONLY);
    });

    expect((await screen.findByRole('alert')).textContent).toContain('El servicio está ocupado');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect((await screen.findAllByRole('article')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sends a donor whose session expired to sign in again, with no pointless retry', async () => {
    const { auth, fetchMock } = renderAppointments(() => new Response(null, { status: 401 }));

    expect((await screen.findByRole('alert')).textContent).toContain('Tu sesión expiró');
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));

    expect(auth.login).toHaveBeenCalledWith('/donor/appointments');
  });

  it('says the account has no access on 403, with no retry and no sign-in button', async () => {
    renderAppointments(() => new Response(null, { status: 403 }));

    expect((await screen.findByRole('alert')).textContent).toContain('Tu cuenta no tiene acceso al portal del donante');
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ingresar de nuevo' })).toBeNull();
  });

  it('shows the generic message, with no retry, when the API rejects the request as invalid', async () => {
    const { fetchMock } = renderAppointments(() => problem(400, PROBLEM_INVALID_APPOINTMENT_REQUEST));

    const alert = await screen.findByRole('alert');

    expect(alert.textContent).toContain('No pudimos cargar tus citas');
    expect(alert.textContent).not.toContain(PROBLEM_INVALID_APPOINTMENT_REQUEST.detail);
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
