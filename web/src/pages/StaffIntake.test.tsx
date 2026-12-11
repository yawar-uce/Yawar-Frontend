import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient } from '@yawar/shared';
import { POINT_FIXED, POINT_SECOND_PAGE, POINTS_PAGE_EMPTY, POINTS_PAGE_ONLY, PROBLEM_BUSY } from '@yawar/shared/testing';
import {
  INTAKE_BOOKED,
  INTAKE_COMPLETED,
  INTAKE_DAY,
  INTAKE_NOW,
  INTAKE_PAGE_EMPTY,
  INTAKE_PAGE_FIRST,
  INTAKE_PAGE_LAST,
  INTAKE_PAGE_ONLY,
  PROBLEM_INTAKE_INVALID_DATE,
  PROBLEM_INTAKE_POINT_NOT_FOUND,
} from '@yawar/shared/testing/intake';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { StaffIntake } from './StaffIntake';

type Answer = Response | (() => Response);

const json = (body: unknown, headers: Record<string, string> = {}) => Response.json(body, { headers });
const problem = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json', ...headers } });
const empty = (status: number) => new Response(null, { status });
/** 503 busy-try-again with "Retry-After: 0": the automatic retry of the screen waits no time. */
const busy = () => problem(PROBLEM_BUSY, 503, { 'Retry-After': '0' });

interface Serve {
  /** The points of each page; defaults to the one-page list of three points. */
  points?: (page: number) => Answer;
  /** The intake list for the query of the request. */
  intake?: (query: URLSearchParams) => Answer;
}

/** Serves the points and the intake list by path, like the gateway. */
function renderIntake({ points = () => json(POINTS_PAGE_ONLY), intake = () => json(INTAKE_PAGE_ONLY) }: Serve = {}) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    const result = url.pathname === '/api/v1/donation-points' ? points(Number(url.searchParams.get('page'))) : intake(url.searchParams);
    return typeof result === 'function' ? result() : result;
  });
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
  const auth: AuthContextValue = {
    state: { status: 'authenticated', session: { name: 'Rita Reclutadora', roles: ['recruitment'] } },
    login: vi.fn(),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    logout: vi.fn(),
    getToken: vi.fn(),
  };
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  const view = render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth}>
        <ApiContext.Provider value={api}>
          <MemoryRouter initialEntries={['/staff/intake']}>
            <Routes>
              <Route path="/staff/intake" element={<StaffIntake />} />
            </Routes>
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  const intakeCalls = () => fetchMock.mock.calls.map(([input]) => new URL(String(input))).filter((url) => url.pathname === '/api/v1/appointments');
  return { fetchMock, auth, view, client, intakeCalls };
}

/** Chooses a point in the select and waits for the list. */
async function choosePoint(name: string) {
  const select = (await screen.findByLabelText('Punto de donación')) as HTMLSelectElement;
  const option = [...select.options].find((entry) => entry.text.startsWith(name));
  if (!option) throw new Error(`No point named ${name}`);
  fireEvent.change(select, { target: { value: option.value } });
}

/** A narrow screen: the media query of the table does not match. */
function narrowScreen() {
  window.matchMedia = vi.fn((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  // A fixed clock: "hoy" is Monday 14 December 2026 in Ecuador, whatever the day the suite runs.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(INTAKE_NOW));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  // @ts-expect-error jsdom has no matchMedia: remove what a test installed
  delete window.matchMedia;
  sessionStorage.clear();
  localStorage.clear();
});

describe('StaffIntake', () => {
  it('titles the screen «Recepción de donantes», focuses the title and links back to the staff portal', async () => {
    renderIntake();

    const heading = screen.getByRole('heading', { level: 1, name: 'Recepción de donantes' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByRole('link', { name: 'Volver al portal del personal' }).getAttribute('href')).toBe('/staff');
  });

  it('says the hours are Ecuador time and how to match a person: the code of their appointment, then the document', async () => {
    renderIntake();

    const note = await screen.findByText(/Los horarios son hora de Ecuador\./);

    expect(note.textContent).toContain('La lista no muestra nombres ni datos de contacto.');
    expect(note.textContent).toContain('Pide al donante el código de su cita y verifica su documento.');
  });

  it('reads the staff points, asks to choose one and does not read the intake before it is chosen', async () => {
    const { fetchMock, intakeCalls } = renderIntake();

    const select = (await screen.findByLabelText('Punto de donación')) as HTMLSelectElement;

    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway/api/v1/donation-points?page=0&size=20');
    expect([...select.options].map((option) => option.text)).toEqual(['Elige un punto', 'Cruz Roja Quito', 'Jornada Universidad Central', 'Hospital Eugenio Espejo']);
    expect(select.value).toBe('');
    expect(screen.getByText('Elige un punto para ver sus citas.')).toBeDefined();
    expect(intakeCalls()).toHaveLength(0);
  });

  it('reads every page of the points so the choice is complete', async () => {
    renderIntake({ points: (page) => json(page === 0 ? { ...POINTS_PAGE_ONLY, hasNext: true } : { page: 1, size: 20, hasNext: false, items: [POINT_SECOND_PAGE] }) });

    const select = (await screen.findByLabelText('Punto de donación')) as HTMLSelectElement;

    await waitFor(() => expect([...select.options].map((option) => option.text)).toContain('Punto Sur Quitumbe'));
  });

  it('preselects the only open point and reads its list at once, without a placeholder', async () => {
    const { intakeCalls } = renderIntake({ points: () => json({ ...POINTS_PAGE_ONLY, items: [POINT_FIXED] }) });

    const select = (await screen.findByLabelText('Punto de donación')) as HTMLSelectElement;

    await screen.findByRole('table');
    expect(select.value).toBe(POINT_FIXED.id);
    expect([...select.options].map((option) => option.text)).toEqual(['Cruz Roja Quito']);
    expect(intakeCalls()).toHaveLength(1);
  });

  it('asks for today by default, with the point, the Ecuador day, the first page of 20 and the token', async () => {
    const { fetchMock, intakeCalls } = renderIntake();
    await choosePoint('Cruz Roja Quito');

    await screen.findByRole('table');

    const [url] = intakeCalls();
    expect(Object.fromEntries(url.searchParams)).toEqual({ pointId: POINT_FIXED.id, date: INTAKE_DAY, page: '0', size: '20' });
    const call = fetchMock.mock.calls.find(([input]) => new URL(String(input)).pathname === '/api/v1/appointments');
    expect(new Headers(call?.[1]?.headers).get('Authorization')).toBe('Bearer jwt');
    expect((screen.getByRole('radio', { name: 'Hoy' }) as HTMLInputElement).checked).toBe(true);
  });

  it('offers only ayer, hoy and mañana, and reads the day that is chosen', async () => {
    const { intakeCalls } = renderIntake();
    await choosePoint('Cruz Roja Quito');
    await screen.findByRole('table');

    expect(within(screen.getByRole('group', { name: 'Día' })).getAllByRole('radio').map((radio) => radio.getAttribute('id'))).toEqual([
      'intake-day-yesterday',
      'intake-day-today',
      'intake-day-tomorrow',
    ]);
    fireEvent.click(screen.getByRole('radio', { name: 'Ayer' }));
    await waitFor(() => expect(intakeCalls().map((url) => url.searchParams.get('date'))).toContain('2026-12-13'));
    fireEvent.click(screen.getByRole('radio', { name: 'Mañana' }));
    await waitFor(() => expect(intakeCalls().map((url) => url.searchParams.get('date'))).toContain('2026-12-15'));
    expect((screen.getByRole('radio', { name: 'Mañana' }) as HTMLInputElement).checked).toBe(true);
  });

  it('counts the day in Ecuador: late on the 14th there is still hoy = the 14th although it is the 15th in UTC', async () => {
    vi.setSystemTime(new Date('2026-12-15T03:30:00Z'));
    const { intakeCalls } = renderIntake();
    await choosePoint('Cruz Roja Quito');

    await screen.findByRole('table');

    expect(intakeCalls()[0].searchParams.get('date')).toBe('2026-12-14');
  });

  it('lists the lines by hour in Ecuador time with the reference, the state and the flags of each', async () => {
    renderIntake();
    await choosePoint('Cruz Roja Quito');

    const table = await screen.findByRole('table', { name: 'Citas del 14 de diciembre de 2026' });
    const rows = within(table).getAllByRole('row');

    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Hora (Ecuador)', 'Cita', 'Estado', 'Avisos', 'Acción']);
    expect(rows).toHaveLength(1 + INTAKE_PAGE_ONLY.items.length);
    expect(rows.slice(1).map((row) => within(row).getByRole('rowheader').textContent)).toEqual(['08:00', '08:30', '09:00', '09:30', '10:00']);
    expect(within(rows[1]).getByText('000 001')).toBeDefined();
    expect(within(rows[1]).getByText('Reservada')).toBeDefined();
    expect(within(rows[1]).getByText('Sin avisos')).toBeDefined();
    expect(within(rows[2]).getByText('Perfil incompleto')).toBeDefined();
    expect(within(rows[3]).getByText('No puede donar hoy')).toBeDefined();
    expect(within(rows[4]).getByText('Donación registrada')).toBeDefined();
    expect(within(rows[5]).getByText('No asistió')).toBeDefined();
  });

  it('shows the flags with an icon and words, and none on a line that is already closed', async () => {
    renderIntake();
    await choosePoint('Cruz Roja Quito');
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row');

    for (const flag of [within(rows[2]).getByText('Perfil incompleto'), within(rows[3]).getByText('No puede donar hoy')]) {
      expect(flag.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    }
    expect(within(rows[4]).queryByText('No puede donar hoy')).toBeNull();
    expect(within(rows[5]).queryByText('Perfil incompleto')).toBeNull();
  });

  it('shows no name, no contact data and no donor id: only the short reference', async () => {
    const { view } = renderIntake();
    await choosePoint('Cruz Roja Quito');
    await screen.findByRole('table');

    for (const line of INTAKE_PAGE_ONLY.items) {
      expect(view.container.textContent).not.toContain(line.donorId);
      expect(view.container.textContent).not.toContain(line.appointmentId);
    }
    expect(view.container.innerHTML).not.toContain(INTAKE_COMPLETED.donationId);
  });

  it('remembers nothing in the browser storage: the point and the day are not kept', async () => {
    renderIntake();
    await choosePoint('Cruz Roja Quito');
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('radio', { name: 'Ayer' }));

    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('has one live region, which says how many appointments the day has', async () => {
    const { view } = renderIntake();
    await choosePoint('Cruz Roja Quito');
    await screen.findByRole('table');

    const regions = view.container.querySelectorAll('[role="status"]');

    expect(regions).toHaveLength(1);
    expect(regions[0].textContent).toBe('5 citas para hoy.');
  });

  it('announces the loading of the points and of the appointments in that same region', async () => {
    let release: (answer: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => (release = resolve));
    const { view } = renderIntake({ points: () => json({ ...POINTS_PAGE_ONLY, items: [POINT_FIXED] }), intake: () => () => pending as unknown as Response });

    expect(view.container.querySelector('[role="status"]')?.textContent).toBe('Cargando los puntos…');
    await waitFor(() => expect(view.container.querySelector('[role="status"]')?.textContent).toBe('Cargando las citas…'));
    expect(view.container.querySelectorAll('[role="status"]')).toHaveLength(1);

    release(json(INTAKE_PAGE_ONLY));
    await screen.findByRole('table');
    expect(view.container.querySelector('[role="status"]')?.textContent).toBe('5 citas para hoy.');
  });

  it('shows "Actualizado hace N s" when the gateway serves cached data', async () => {
    renderIntake({ intake: () => json(INTAKE_PAGE_ONLY, { 'X-Data-Age': '12' }) });
    await choosePoint('Cruz Roja Quito');

    expect(await screen.findByText('Actualizado hace 12 s.')).toBeDefined();
  });

  it('shows «No hay citas para este día» when the day is empty', async () => {
    renderIntake({ intake: () => json(INTAKE_PAGE_EMPTY) });
    await choosePoint('Cruz Roja Quito');

    expect(await screen.findByText('No hay citas para este día')).toBeDefined();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('No hay citas para hoy.');
  });

  it('tells there is no open point, with a way to the points', async () => {
    renderIntake({ points: () => json(POINTS_PAGE_EMPTY) });

    expect(await screen.findByText('No hay puntos de donación abiertos.')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Gestión de puntos' }).getAttribute('href')).toBe('/staff/points');
    expect(screen.queryByLabelText('Punto de donación')).toBeNull();
  });

  it('adds "Cargar más" when another page follows, reads it, appends it and moves the focus to the first new hour', async () => {
    const { intakeCalls } = renderIntake({ intake: (query) => json(query.get('page') === '0' ? INTAKE_PAGE_FIRST : INTAKE_PAGE_LAST) });
    await choosePoint('Cruz Roja Quito');
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(1 + INTAKE_PAGE_FIRST.items.length);
    expect(screen.getByRole('status').textContent).toBe('2 citas para hoy; hay más por cargar.');

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    await waitFor(() => expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(1 + INTAKE_PAGE_ONLY.items.length));
    expect(intakeCalls().map((url) => url.searchParams.get('page'))).toEqual(['0', '1']);
    expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByText('09:00').closest('span')));
  });

  it('keeps the lines it has when "Cargar más" fails, and says so in the one live region', async () => {
    const { view } = renderIntake({ intake: (query) => (query.get('page') === '0' ? json(INTAKE_PAGE_FIRST) : busy()) });
    await choosePoint('Cruz Roja Quito');
    await screen.findByRole('table');

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    const message = await screen.findByText(/No pudimos cargar más citas\./);
    expect(message.textContent).toContain('Las que ya ves siguen disponibles');
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(1 + INTAKE_PAGE_FIRST.items.length);
    // Said inside the status region, not in an alert of its own: there is still a single live region.
    expect(message.closest('[role="status"]')).not.toBeNull();
    expect(view.container.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(view.container.querySelectorAll('[role="alert"]')).toHaveLength(0);
  });

  describe('the code of each line', () => {
    const SAME_END = [
      { ...INTAKE_BOOKED, appointmentId: 'b2000000-0000-4000-8000-0000aa123456' },
      { ...INTAKE_BOOKED, appointmentId: 'b2000000-0000-4000-8000-0000bb123456', startsAt: '2026-12-14T13:00:00Z' },
      { ...INTAKE_BOOKED, appointmentId: 'b2000000-0000-4000-8000-0000cc654321', startsAt: '2026-12-14T13:30:00Z' },
    ];

    it('is the last 6 characters of the id, the one the donor reads', async () => {
      renderIntake({ intake: () => json({ ...INTAKE_PAGE_ONLY, items: [SAME_END[2]] }) });
      await choosePoint('Cruz Roja Quito');

      expect(await screen.findByText('654 321')).toBeDefined();
    });

    it('grows to 8 characters on both lines that share the 6, and only on them', async () => {
      renderIntake({ intake: () => json({ ...INTAKE_PAGE_ONLY, items: SAME_END }) });
      await choosePoint('Cruz Roja Quito');

      const table = await screen.findByRole('table');

      expect(within(table).getByText('aa 123 456')).toBeDefined();
      expect(within(table).getByText('bb 123 456')).toBeDefined();
      expect(within(table).getByText('654 321')).toBeDefined();
      expect(within(table).queryByText('123 456')).toBeNull();
      // Only the two extended lines say another line ends the same way, and ask for the hour to be confirmed.
      expect(within(table).getAllByText('Otra cita termina igual: confirma también la hora.')).toHaveLength(2);
    });

    it('grows when the colliding line arrives with "Cargar más", so a code never names two lines', async () => {
      renderIntake({
        intake: (query) => json(query.get('page') === '0' ? { ...INTAKE_PAGE_FIRST, items: [SAME_END[0]] } : { ...INTAKE_PAGE_LAST, items: [SAME_END[1]] }),
      });
      await choosePoint('Cruz Roja Quito');
      expect(await screen.findByText('123 456')).toBeDefined();

      fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

      expect(await screen.findByText('aa 123 456')).toBeDefined();
      expect(screen.getByText('bb 123 456')).toBeDefined();
    });
  });

  it('reads the loaded pages again before "Cargar más" when they are out of date: a cancellation moves the pages', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(INTAKE_NOW));
    const { intakeCalls } = renderIntake({ intake: (query) => json(query.get('page') === '0' ? INTAKE_PAGE_FIRST : INTAKE_PAGE_LAST) });
    await choosePoint('Cruz Roja Quito');
    await screen.findByRole('table');
    expect(intakeCalls()).toHaveLength(1);

    // The list is older than its freshness: the first page is read again, then the second.
    vi.setSystemTime(new Date(new Date(INTAKE_NOW).getTime() + 30_000));
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    await waitFor(() => expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(1 + INTAKE_PAGE_ONLY.items.length));
    expect(intakeCalls().map((url) => url.searchParams.get('page'))).toEqual(['0', '0', '1']);
  });

  it('does not read the first page again when the list is fresh', async () => {
    const { intakeCalls } = renderIntake({ intake: (query) => json(query.get('page') === '0' ? INTAKE_PAGE_FIRST : INTAKE_PAGE_LAST) });
    await choosePoint('Cruz Roja Quito');
    await screen.findByRole('table');

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull());
    expect(intakeCalls().map((url) => url.searchParams.get('page'))).toEqual(['0', '1']);
  });

  it('does not load the next page when the list could not be read again, and says so', async () => {
    let first = true;
    const { intakeCalls, view } = renderIntake({
      intake: (query) => {
        if (query.get('page') === '0' && first) {
          first = false;
          return json(INTAKE_PAGE_FIRST);
        }
        return busy();
      },
    });
    await choosePoint('Cruz Roja Quito');
    await screen.findByRole('table');
    vi.setSystemTime(new Date(new Date(INTAKE_NOW).getTime() + 30_000));

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    expect(await screen.findByText(/No pudimos cargar más citas\./)).toBeDefined();
    expect(intakeCalls().map((url) => url.searchParams.get('page')).includes('1')).toBe(false);
    expect(view.container.querySelectorAll('[role="status"]')).toHaveLength(1);
  });

  describe('when a later page of the points fails', () => {
    const firstPageOnly = (page: number, later: () => Response) =>
      page === 0 ? json({ ...POINTS_PAGE_ONLY, hasNext: true }) : later();

    it('keeps the points read, says so in the live region and offers to try again', async () => {
      const { view } = renderIntake({ points: (page) => firstPageOnly(page, busy) });

      const select = (await screen.findByLabelText('Punto de donación')) as HTMLSelectElement;
      const message = await screen.findByText(/No pudimos cargar todos los puntos/);

      expect([...select.options].map((option) => option.text)).toContain('Cruz Roja Quito');
      expect(message.closest('[role="status"]')).not.toBeNull();
      expect(view.container.querySelectorAll('[role="status"]')).toHaveLength(1);
      expect(view.container.querySelectorAll('[role="alert"]')).toHaveLength(0);
      expect(screen.getByRole('button', { name: 'Reintentar cargar los puntos' })).toBeDefined();
    });

    it('reads the missing page when the retry works and then offers it in the choice', async () => {
      let later = 0;
      renderIntake({
        points: (page) =>
          firstPageOnly(page, () => {
            later += 1;
            return later <= 2 ? busy() : json({ page: 1, size: 20, hasNext: false, items: [POINT_SECOND_PAGE] });
          }),
      });
      await screen.findByText(/No pudimos cargar todos los puntos/);

      fireEvent.click(screen.getByRole('button', { name: 'Reintentar cargar los puntos' }));

      const select = (await screen.findByLabelText('Punto de donación')) as HTMLSelectElement;
      await waitFor(() => expect([...select.options].map((option) => option.text)).toContain('Punto Sur Quitumbe'));
      expect(screen.queryByText(/No pudimos cargar todos los puntos/)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Reintentar cargar los puntos' })).toBeNull();
    });

    it('does not ask again by itself: the retry is the staff member\'s', async () => {
      const calls: number[] = [];
      renderIntake({ points: (page) => firstPageOnly(page, () => { calls.push(page); return busy(); }) });
      await screen.findByText(/No pudimos cargar todos los puntos/);
      const settled = calls.length;

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(calls).toHaveLength(settled);
    });
  });

  describe('at the midnight of Ecuador', () => {
    beforeEach(() => {
      vi.useRealTimers();
      // 23:59:50 in Ecuador on the 14th: ten seconds to midnight. Timers run on the fake clock that advances with real time.
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
      vi.setSystemTime(new Date('2026-12-15T04:59:50Z'));
    });

    it('turns to the new day by itself and reads its list, with no interaction', async () => {
      const { intakeCalls } = renderIntake();
      await choosePoint('Cruz Roja Quito');
      await screen.findByRole('table', { name: 'Citas del 14 de diciembre de 2026' });
      expect(intakeCalls().map((url) => url.searchParams.get('date'))).toEqual(['2026-12-14']);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(12_000);
      });

      await screen.findByRole('table', { name: 'Citas del 15 de diciembre de 2026' });
      expect(intakeCalls().map((url) => url.searchParams.get('date'))).toContain('2026-12-15');
      expect((screen.getByRole('radio', { name: 'Hoy' }) as HTMLInputElement).checked).toBe(true);
    });

    it('turns to the new day when the window comes back to the foreground after the clock moved on', async () => {
      const { intakeCalls } = renderIntake();
      await choosePoint('Cruz Roja Quito');
      await screen.findByRole('table');

      vi.setSystemTime(new Date('2026-12-15T09:00:00Z'));
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });

      await waitFor(() => expect(intakeCalls().map((url) => url.searchParams.get('date'))).toContain('2026-12-15'));
    });
  });

  describe('on a narrow screen', () => {
    beforeEach(narrowScreen);

    it('shows each line as a card in the same DOM, with the same facts and no table', async () => {
      renderIntake();
      await choosePoint('Cruz Roja Quito');

      const cards = await screen.findAllByRole('article');

      expect(screen.queryByRole('table')).toBeNull();
      expect(cards).toHaveLength(INTAKE_PAGE_ONLY.items.length);
      expect(within(cards[0]).getByRole('heading', { level: 2, name: '08:00' })).toBeDefined();
      expect(within(cards[0]).getByText('000 001')).toBeDefined();
      expect(within(cards[0]).getByText('Reservada')).toBeDefined();
      expect(within(cards[1]).getByText('Perfil incompleto')).toBeDefined();
      expect(within(cards[2]).getByText('No puede donar hoy')).toBeDefined();
      expect(within(cards[3]).getByText('Donación registrada')).toBeDefined();
      expect(within(cards[4]).getByText('No asistió')).toBeDefined();
    });
  });

  describe('errors', () => {
    it('says the session expired on 401 and offers to sign in again, returning to this screen', async () => {
      const { auth } = renderIntake({ intake: () => empty(401) });
      await choosePoint('Cruz Roja Quito');

      expect((await screen.findByRole('alert')).textContent).toContain('Tu sesión expiró. Vuelve a ingresar.');
      fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));

      expect(auth.login).toHaveBeenCalledWith('/staff/intake');
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    });

    it('explains 403: only recruitment reads the intake, and offers no retry', async () => {
      renderIntake({ intake: () => empty(403) });
      await choosePoint('Cruz Roja Quito');

      const alert = await screen.findByRole('alert');

      expect(alert.textContent).toContain('solo lo hace el personal de reclutamiento');
      expect(within(alert).queryByRole('button')).toBeNull();
    });

    it('says the point is gone on 404 point-not-found, with no retry', async () => {
      renderIntake({ intake: () => problem(PROBLEM_INTAKE_POINT_NOT_FOUND, 404) });
      await choosePoint('Cruz Roja Quito');

      const alert = await screen.findByRole('alert');

      expect(alert.textContent).toContain('Ese punto ya no existe o no está disponible. Elige otro punto.');
      expect(within(alert).queryByRole('button')).toBeNull();
    });

    it('says a date outside the window cannot be read on 400, and the retry counts the days again', async () => {
      const { intakeCalls } = renderIntake({ intake: () => problem(PROBLEM_INTAKE_INVALID_DATE, 400) });
      await choosePoint('Cruz Roja Quito');

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toContain('solo están ayer, hoy y mañana');
      vi.setSystemTime(new Date('2026-12-15T15:00:00Z'));
      fireEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));

      await waitFor(() => expect(intakeCalls().map((url) => url.searchParams.get('date'))).toContain('2026-12-15'));
    });

    it('offers "Reintentar" on a 503 and reads the list again', async () => {
      let attempts = 0;
      const { intakeCalls } = renderIntake({
        intake: () => {
          attempts += 1;
          return attempts <= 2 ? busy() : json(INTAKE_PAGE_ONLY);
        },
      });
      await choosePoint('Cruz Roja Quito');

      fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));

      expect(await screen.findByRole('table')).toBeDefined();
      expect(intakeCalls().length).toBeGreaterThanOrEqual(3);
    });

    it('does not show a table over an error, and keeps the controls so another point can be chosen', async () => {
      renderIntake({ intake: (query) => (query.get('pointId') === POINT_FIXED.id ? empty(403) : json(INTAKE_PAGE_ONLY)) });
      await choosePoint('Cruz Roja Quito');
      await screen.findByRole('alert');

      expect(screen.queryByRole('table')).toBeNull();
      await choosePoint('Hospital Eugenio Espejo');

      expect(await screen.findByRole('table')).toBeDefined();
    });

    it('explains a failure to load the points, with a retry', async () => {
      let attempts = 0;
      renderIntake({
        points: () => {
          attempts += 1;
          return attempts <= 2 ? busy() : json(POINTS_PAGE_ONLY);
        },
      });

      expect((await screen.findByRole('alert')).textContent).toContain('No pudimos cargar los puntos');
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

      expect(await screen.findByLabelText('Punto de donación')).toBeDefined();
    });
  });
});
