import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient, type Role } from '@yawar/shared';
import {
  POINT_FIXED,
  POINT_NO_SLOTS,
  POINT_SECOND_PAGE,
  POINT_TEMPORARY,
  POINTS_PAGE_EMPTY,
  POINTS_PAGE_FIRST,
  POINTS_PAGE_LAST,
  POINTS_PAGE_ONLY,
  PROBLEM_BUSY,
  PROBLEM_INVALID_REQUEST,
} from '@yawar/shared/testing';
import { DONOR_NO_POINT } from '@yawar/shared/testing/donors';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { DonorPoints } from './DonorPoints';

type Answer = () => Response;

/** Serves the pages of the points by their `page` query, like the gateway. */
function renderPoints(answer: (page: number) => Answer | Response, roles: Role[] = ['donor'], client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const page = Number(new URL(String(input)).searchParams.get('page'));
    const result = answer(page);
    return typeof result === 'function' ? result() : result;
  });
  // The profile (for the preferred point, YAW-248) is answered apart, so the counts of the points reads stay what they were:
  // a donor with no preference. DonorPointsPreferred.test.tsx covers the preference.
  const routed: typeof fetch = async (input, init) =>
    String(input).includes('/api/v1/donors/me') ? Response.json(DONOR_NO_POINT) : fetchMock(input, init);
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: routed });
  const auth: AuthContextValue = {
    state: { status: 'authenticated', session: { name: 'Ana Torres', roles } },
    login: vi.fn(),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    logout: vi.fn(),
    getToken: vi.fn(),
  };
  const { unmount } = render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth}>
        <ApiContext.Provider value={api}>
          <MemoryRouter>
            <DonorPoints />
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { auth, fetchMock, unmount };
}

const problem = (status: number, body: unknown = { status }, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json', ...headers } });

const card = (name: string) => screen.getByRole('article', { name });

afterEach(cleanup);

describe('DonorPoints', () => {
  it('shows the loading state, then the points, and puts the focus on the title', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_ONLY));

    expect(screen.getByText('Cargando los puntos…')).toBeDefined();
    expect(await screen.findByRole('article', { name: 'Cruz Roja Quito' })).toBeDefined();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Puntos de donación' }));
  });

  it('asks the gateway for the first page of 20', async () => {
    const { fetchMock } = renderPoints(() => Response.json(POINTS_PAGE_ONLY));
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway/api/v1/donation-points?page=0&size=20');
  });

  it('shows name, type, address, weekly schedule and the slots of a fixed point', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_ONLY));
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });
    const fixed = within(card('Cruz Roja Quito'));

    expect(fixed.getByRole('heading', { level: 2, name: 'Cruz Roja Quito' })).toBeDefined();
    expect(fixed.getByText('Fijo')).toBeDefined();
    expect(fixed.getByText(POINT_FIXED.address)).toBeDefined();
    expect(fixed.queryByText(/Del .* al /)).toBeNull();

    // The schedule is text in a description list, in the compact form.
    const schedule = fixed.getByRole('heading', { name: 'Horario semanal (hora de Ecuador)' }).nextElementSibling as HTMLElement;
    expect(within(schedule).getByText('Lunes a jueves').nextElementSibling?.textContent).toBe('08:00 a 12:00');
    expect(within(schedule).getByText('Viernes').nextElementSibling?.textContent).toBe('08:00 a 12:00, 14:00 a 20:00');
    expect(within(schedule).getByText('Sábado').nextElementSibling?.textContent).toBe('09:00 a 13:00');
  });

  it('shows the start and end of a temporary drive', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_ONLY));
    await screen.findByRole('article', { name: POINT_TEMPORARY.name });
    const temporary = within(card(POINT_TEMPORARY.name));

    expect(temporary.getByText('Temporal')).toBeDefined();
    expect(temporary.getByText('Del 14 de diciembre de 2026 al 18 de diciembre de 2026')).toBeDefined();
    expect(temporary.getByText('Lunes')).toBeDefined();
    expect(temporary.getByText('Miércoles')).toBeDefined();
  });

  it('groups the free slots by Ecuador day: the evening slots that are already the next day in UTC stay on Friday', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_ONLY));
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });
    const fixed = within(card('Cruz Roja Quito'));

    const days = fixed.getAllByText(/^(Lunes|Viernes|Sábado) \d+ de diciembre$/).map((day) => ({
      day: day.textContent,
      slots: within(day.nextElementSibling as HTMLElement)
        .getAllByRole('button')
        .map((slot) => slot.getAttribute('aria-label')),
    }));

    expect(days).toEqual([
      {
        day: 'Lunes 14 de diciembre',
        slots: ['Reservar el lunes 14 de diciembre a las 08:00, 3 cupos', 'Reservar el lunes 14 de diciembre a las 08:30, 1 cupo'],
      },
      {
        day: 'Viernes 18 de diciembre',
        slots: [
          'Reservar el viernes 18 de diciembre a las 18:30, 2 cupos',
          'Reservar el viernes 18 de diciembre a las 19:00, 4 cupos',
          'Reservar el viernes 18 de diciembre a las 19:30, 1 cupo',
        ],
      },
    ]);
    expect(fixed.queryByText('Sábado 19 de diciembre')).toBeNull();
  });

  it('says so when a point has no free slots, and keeps its schedule', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_ONLY));
    await screen.findByRole('article', { name: POINT_NO_SLOTS.name });
    const full = within(card(POINT_NO_SLOTS.name));

    expect(full.getByText('Sin cupos en los próximos días.')).toBeDefined();
    expect(full.getByText('Jueves')).toBeDefined();
  });

  it('leaves out a slot with no place left', async () => {
    const withFullSlot = {
      ...POINTS_PAGE_ONLY,
      items: [{ ...POINT_FIXED, freeSlots: [{ ...POINT_FIXED.freeSlots[0], free: 0 }, POINT_FIXED.freeSlots[1]] }],
    };
    renderPoints(() => Response.json(withFullSlot));
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    expect(screen.queryByText('08:00')).toBeNull();
    expect(screen.getByText('08:30')).toBeDefined();
  });

  it('offers a donor one button per free slot, named with the day, the hour and the places left', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_ONLY));
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    const buttons = within(card('Cruz Roja Quito')).getAllByRole('button');

    expect(buttons).toHaveLength(5);
    expect(within(card('Cruz Roja Quito')).getByRole('button', { name: 'Reservar el lunes 14 de diciembre a las 08:00, 3 cupos' })).toBeDefined();
    expect(screen.queryByText(/Pronto podrás reservar/)).toBeNull();
  });

  it('puts the visible time and places inside the accessible name of each slot (WCAG 2.5.3)', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_ONLY));
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    for (const button of within(card('Cruz Roja Quito')).getAllByRole('button')) {
      const name = button.getAttribute('aria-label') ?? '';
      for (const visible of Array.from(button.querySelectorAll('span'), (span) => span.textContent ?? '')) expect(name).toContain(visible);
    }
  });

  it('offers nothing to book at a point that has no free slot', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_ONLY));
    await screen.findByRole('article', { name: POINT_NO_SLOTS.name });

    expect(within(card(POINT_NO_SLOTS.name)).queryByRole('button')).toBeNull();
  });

  it.each([['recruitment'], ['logistics'], ['hospital'], ['administrator'], ['auditor'], ['donor', 'recruitment']] as const)(
    'gives staff (%s) no booking controls: the note only gives the time zone and the slots are plain text',
    async (...roles) => {
      renderPoints(() => Response.json(POINTS_PAGE_ONLY), [...roles]);
      await screen.findByRole('article', { name: 'Cruz Roja Quito' });

      expect(screen.getByText('Los horarios son hora de Ecuador.')).toBeDefined();
      expect(screen.queryByText(/reservar/i)).toBeNull();
      expect(screen.queryByRole('button', { name: /reservar/i })).toBeNull();
      expect(within(card('Cruz Roja Quito')).queryByRole('button')).toBeNull();
    },
  );

  it('tells a donor the hours are Ecuador time and to pick a slot to book', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_ONLY), ['donor']);
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    expect(screen.getByText('Los horarios son hora de Ecuador. Elige un horario para reservar tu cita.')).toBeDefined();
  });

  it('shows staff the free slots as plain text rows, not as something to press', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_ONLY), ['recruitment']);
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    const slot = within(card('Cruz Roja Quito')).getByText('08:00').closest('li') as HTMLElement;

    expect(slot.textContent).toBe('08:00: 3 cupos');
    expect(slot.querySelector('button, a, [role="button"], [tabindex]')).toBeNull();
  });

  it('keeps the data for 30 s: coming back to the screen does not read the points again', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
    const first = renderPoints(() => Response.json(POINTS_PAGE_ONLY), ['donor'], client);
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });
    first.unmount();
    cleanup();

    const second = renderPoints(() => Response.json(POINTS_PAGE_ONLY), ['donor'], client);
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    expect(first.fetchMock).toHaveBeenCalledTimes(1);
    expect(second.fetchMock).not.toHaveBeenCalled();
  });

  it('offers a plain external link to the map (OpenStreetMap) that is safe and says it opens a new tab', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_ONLY));
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    const link = within(card('Cruz Roja Quito')).getByRole('link', { name: /^Ver en el mapa de Cruz Roja Quito/ });

    expect(link.getAttribute('href')).toBe('https://www.openstreetmap.org/?mlat=-0.2102&mlon=-78.5043#map=17/-0.2102/-78.5043');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.textContent).toContain('pestaña nueva');
    expect(link.textContent).toMatch(/^Ver en el mapa/);
    expect(screen.queryByText(/Cómo llegar/)).toBeNull();
  });

  it('shows how old the data is when the gateway serves a cached answer', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_ONLY, { headers: { 'X-Data-Age': '42' } }));

    expect(await screen.findByText('Actualizado hace 42 s.')).toBeDefined();
  });

  it('does not show an age for a fresh answer', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_ONLY));
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    expect(screen.queryByText(/Actualizado hace/)).toBeNull();
  });

  it('shows the empty state when no point is open', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_EMPTY));

    expect(await screen.findByText('Aún no hay puntos de donación abiertos.')).toBeDefined();
    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull();
  });

  it('lists the points as a list', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_ONLY));
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    const list = screen.getAllByRole('list')[0];

    expect(within(list).getAllByRole('article')).toHaveLength(3);
  });
});

describe('DonorPoints: more points', () => {
  const pages = (page: number) => Response.json(page === 0 ? POINTS_PAGE_FIRST : POINTS_PAGE_LAST);

  it('loads the next page on demand, moves the focus to its first point and removes the button at the end', async () => {
    const { fetchMock } = renderPoints(pages);
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });
    expect(screen.queryByText(POINT_SECOND_PAGE.name)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    expect(await screen.findByRole('article', { name: POINT_SECOND_PAGE.name })).toBeDefined();
    expect(fetchMock.mock.calls[1][0]).toBe('http://gateway/api/v1/donation-points?page=1&size=20');
    expect(screen.getAllByRole('article')).toHaveLength(4);
    expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: POINT_SECOND_PAGE.name })),
    );
  });

  it('keeps the points and offers to try again when the next page fails', async () => {
    let second = 0;
    renderPoints((page) => {
      if (page === 0) return Response.json(POINTS_PAGE_FIRST);
      second += 1;
      return second < 3 ? problem(503, PROBLEM_BUSY, { 'Retry-After': '0' }) : Response.json(POINTS_PAGE_LAST);
    });
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    expect((await screen.findByRole('alert')).textContent).toContain('No pudimos cargar más puntos');
    expect(screen.getAllByRole('article')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    expect(await screen.findByRole('article', { name: POINT_SECOND_PAGE.name })).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('DonorPoints: where the focus goes after "Cargar más"', () => {
  const repeated = (hasNext: boolean) => ({ page: 1, size: 20, hasNext, items: [POINT_FIXED] });

  it('goes to the message when the page only repeats points already shown, and the button leaves', async () => {
    renderPoints((page) => Response.json(page === 0 ? POINTS_PAGE_FIRST : repeated(false)));
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    const message = await screen.findByText('Ya ves todos los puntos disponibles.');
    await waitFor(() => expect(document.activeElement).toBe(message));
    expect(message.getAttribute('role')).toBe('status');
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('goes to the message also while the button stays (the page repeats and another follows)', async () => {
    renderPoints((page) => Response.json(page === 0 ? POINTS_PAGE_FIRST : repeated(true)));
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    const message = await screen.findByText('Ya ves todos los puntos disponibles.');
    await waitFor(() => expect(document.activeElement).toBe(message));
    expect(screen.getByRole('button', { name: 'Cargar más' })).toBeDefined();
  });

  it('goes to the error message when the load fails, not to the body, and the old points stay', async () => {
    renderPoints((page) => (page === 0 ? Response.json(POINTS_PAGE_FIRST) : problem(400, PROBLEM_INVALID_REQUEST)));
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    const alert = await screen.findByRole('alert');
    await waitFor(() => expect(document.activeElement?.textContent).toContain('No pudimos cargar más puntos'));
    expect(alert.contains(document.activeElement)).toBe(true);
    expect(screen.getAllByRole('article')).toHaveLength(3);
  });

  it('uses each target once: after a failure the next successful load goes to its own first new point', async () => {
    let second = 0;
    renderPoints((page) => {
      if (page === 0) return Response.json(POINTS_PAGE_FIRST);
      second += 1;
      return second === 1 ? problem(400, PROBLEM_INVALID_REQUEST) : Response.json(POINTS_PAGE_LAST);
    });
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));
    await screen.findByRole('alert');
    await waitFor(() => expect(document.activeElement?.textContent).toContain('No pudimos cargar más puntos'));

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    await screen.findByRole('article', { name: POINT_SECOND_PAGE.name });
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: POINT_SECOND_PAGE.name })),
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('DonorPoints: errors', () => {
  it('offers to retry a failure that may pass, and shows the points when it does', async () => {
    let calls = 0;
    renderPoints(() => {
      calls += 1;
      // The first read and its automatic retry fail; the user's retry works.
      return calls <= 2 ? problem(503, PROBLEM_BUSY, { 'Retry-After': '0' }) : Response.json(POINTS_PAGE_ONLY);
    });

    expect((await screen.findByRole('alert')).textContent).toContain('El servicio está ocupado');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('article', { name: 'Cruz Roja Quito' })).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says the service is unavailable when the gateway cannot be reached', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline'));
    const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })}>
        <AuthContext.Provider
          value={{
            state: { status: 'authenticated', session: { name: 'Ana', roles: ['donor'] } },
            login: vi.fn(),
            register: vi.fn(),
            loginWithGoogle: vi.fn(),
            logout: vi.fn(),
            getToken: vi.fn(),
          }}
        >
          <ApiContext.Provider value={api}>
            <MemoryRouter>
              <DonorPoints />
            </MemoryRouter>
          </ApiContext.Provider>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    // The retry of a failure without Retry-After waits one second.
    expect((await screen.findByRole('alert', undefined, { timeout: 3000 })).textContent).toContain('El servicio no está disponible');
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeDefined();
  });

  it('shows the generic message, with no retry, when the API rejects the request as invalid (400 invalid-request)', async () => {
    const { fetchMock } = renderPoints(() => problem(400, PROBLEM_INVALID_REQUEST));

    const alert = await screen.findByRole('alert');

    expect(alert.textContent).toContain('No pudimos cargar los puntos de donación');
    expect(alert.textContent).not.toContain(PROBLEM_INVALID_REQUEST.detail);
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ingresar de nuevo' })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('sends a donor whose session expired to sign in again, with no pointless retry', async () => {
    const { auth, fetchMock } = renderPoints(() => new Response(null, { status: 401 }));

    expect((await screen.findByRole('alert')).textContent).toContain('Tu sesión expiró');
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));

    expect(auth.login).toHaveBeenCalledWith('/donor/points');
  });
});

describe('DonorPoints: who is looking', () => {
  it('gives a donor the way back to the donor portal', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_ONLY), ['donor']);

    expect(screen.getByRole('link', { name: 'Volver al portal del donante' }).getAttribute('href')).toBe('/donor');
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });
  });

  it('gives staff the way back to the staff portal, even if Keycloak also granted them donor', async () => {
    renderPoints(() => Response.json(POINTS_PAGE_ONLY), ['donor', 'recruitment']);

    expect(screen.getByRole('link', { name: 'Volver al portal del personal' }).getAttribute('href')).toBe('/staff');
    await screen.findByRole('article', { name: 'Cruz Roja Quito' });
  });
});
