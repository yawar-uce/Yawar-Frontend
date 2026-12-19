import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient, type Problem } from '@yawar/shared';
import type { FridgeDashboardItem, FridgeOverview } from '@yawar/shared/coldChain';
import { createMemoryTransport } from '@yawar/shared/coldChainLive';
import {
  COLD_FRIDGES,
  COLD_NOW,
  COLD_OVERVIEW,
  COLD_OVERVIEW_EMPTY,
  FRIDGE_DEMO,
  FRIDGE_PLASMA,
  FRIDGE_PLATELETS,
  FRIDGE_RED,
  FRIDGE_WHOLE,
  fridgePageOf,
} from '@yawar/shared/testing/coldChain';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { ColdChainLiveContext } from './coldChain/liveContext';
import { StaffColdChain } from './StaffColdChain';

const json = (body: unknown, headers: Record<string, string> = {}) => Response.json(body, { headers });
/** An empty answer; a 503 says «Retry-After: 0» so the automatic retry of the screen waits no time. */
const empty = (status: number) => new Response(null, { status, headers: status === 503 ? { 'Retry-After': '0' } : {} });
const problem = (body: Problem, status: number) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json' } });

interface Serve {
  /** The fleet, by label; defaults to the four fridges of the fixtures. */
  fleet?: readonly FridgeDashboardItem[];
  overview?: () => Response;
  /** Answers the list of fridges instead of the stub (called with the query). */
  fridges?: (query: URLSearchParams) => Response | undefined;
  headers?: Record<string, string>;
}

/** What the screen reads of a fleet: counts by status, as the server would take them. */
function overviewOf(fleet: readonly FridgeDashboardItem[]): FridgeOverview {
  const count = (status: FridgeDashboardItem['status']) => fleet.filter((fridge) => fridge.status === status).length;
  return {
    ...COLD_OVERVIEW,
    fridges: fleet.length,
    byStatus: { excursion: count('EXCURSION'), inRange: count('IN_RANGE'), noData: count('NO_DATA') },
    openExcursions: fleet.filter((fridge) => fridge.openExcursion).length,
    openExceededAllowedTime: fleet.filter((fridge) => fridge.openExcursion?.exceededAllowedTime).length,
  };
}

function renderColdChain({ fleet = COLD_FRIDGES, overview, fridges, headers }: Serve = {}, transport: ReturnType<typeof createMemoryTransport> | null = null) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/v1/fridges/summary') return overview ? overview() : json(overviewOf(fleet), headers);
    if (url.pathname === '/api/v1/fridges') {
      const custom = fridges?.(url.searchParams);
      if (custom) return custom;
      const status = (url.searchParams.get('status') ?? undefined) as FridgeDashboardItem['status'] | undefined;
      return json(fridgePageOf(fleet, Number(url.searchParams.get('page')), Number(url.searchParams.get('size')), status), headers);
    }
    return empty(404);
  });
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
  const auth: AuthContextValue = {
    state: { status: 'authenticated', session: { name: 'Lucía Logística', roles: ['logistics'] } },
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
          <ColdChainLiveContext.Provider value={transport?.transport ?? null}>
            <MemoryRouter initialEntries={['/staff/cold-chain']}>
              <Routes>
                <Route path="/staff/cold-chain" element={<StaffColdChain />} />
              </Routes>
            </MemoryRouter>
          </ColdChainLiveContext.Provider>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  /** The path and query of every request, in order. */
  const requests = () => fetchMock.mock.calls.map(([input]) => String(input).replace('http://gateway', ''));
  return { fetchMock, auth, client, view, requests };
}

/** Waits until the summary sentence of the polite region is there: the counts are in. */
const ready = () => screen.findByText(/^\d+ unidad(es)?: /);

const narrowScreen = () => {
  window.matchMedia = vi.fn((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
};

/** A fleet of `count` in-range fridges named «Unidad 01»… so that it takes several pages. */
function fleetOf(count: number): FridgeDashboardItem[] {
  return Array.from({ length: count }, (_, index) => ({
    ...FRIDGE_PLASMA,
    id: `f2000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    label: `Unidad ${String(index + 1).padStart(2, '0')}`,
  }));
}

beforeEach(() => {
  // A fixed clock: «ahora» is Monday 14 December 2026, 10:00 in Ecuador, whatever the day the suite runs.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(COLD_NOW));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  // @ts-expect-error jsdom has no matchMedia: remove what a test installed
  delete window.matchMedia;
});

describe('StaffColdChain', () => {
  it('titles the screen «Cadena de frío», focuses the title, links back to the staff portal and says the hours are Ecuador time', async () => {
    renderColdChain();

    const heading = screen.getByRole('heading', { level: 1, name: 'Cadena de frío' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByRole('link', { name: 'Volver al portal del personal' }).getAttribute('href')).toBe('/staff');
    expect(screen.getByText(/Los horarios son hora de Ecuador\./)).toBeDefined();
    await ready();
  });

  it('reads three things and no readings: the counts, the first page of units and the fridges in excursion', async () => {
    const { requests } = renderColdChain();
    await ready();
    await screen.findByRole('region', { name: 'Excursiones abiertas' });

    expect(requests().sort()).toEqual(['/api/v1/fridges/summary', '/api/v1/fridges?page=0&size=20', '/api/v1/fridges?status=EXCURSION&page=0&size=50'].sort());
    expect(requests().some((path) => path.includes('/readings'))).toBe(false);
  });

  it('keeps the fridge list and the counts of a 50-fridge fleet to one page of units and still asks for no readings', async () => {
    const { requests, view } = renderColdChain({ fleet: fleetOf(50) });
    await screen.findByText('50 unidades: 50 en rango, 0 en excursión, 0 sin datos.');

    expect(view.container.querySelectorAll('.cold-table tbody tr')).toHaveLength(20);
    expect(screen.getByText('Mostrando 20 de 50 unidades.')).toBeDefined();
    expect(requests().filter((path) => path.includes('/readings'))).toEqual([]);
    expect(requests()).toHaveLength(3);
  });

  it('shows the counts of the whole fleet in the tiles, not of the page that is loaded', async () => {
    const { view } = renderColdChain({ fleet: fleetOf(50) });
    await ready();

    const tiles = [...view.container.querySelectorAll('.cold-tile')].map((tile) => [tile.querySelector('dt')?.textContent, tile.querySelector('dd')?.textContent]);
    expect(tiles).toEqual([
      ['Unidades', '50'],
      ['En rango', '50'],
      ['En excursión', '0'],
      ['Sin datos', '0'],
    ]);
    expect(view.container.querySelectorAll('.cold-tile dt svg')).toHaveLength(4);
  });

  it('loads the next page with «Cargar más», which stops being offered when every unit is on screen', async () => {
    const { requests, view } = renderColdChain({ fleet: fleetOf(45) });
    await ready();

    fireEvent.click(await screen.findByRole('button', { name: 'Cargar más' }));
    await screen.findByText('Mostrando 40 de 45 unidades.');
    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));
    await screen.findByText('Mostrando 45 unidades.');

    expect(view.container.querySelectorAll('.cold-table tbody tr')).toHaveLength(45);
    expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull();
    expect(requests().filter((path) => path.startsWith('/api/v1/fridges?page'))).toEqual([
      '/api/v1/fridges?page=0&size=20',
      '/api/v1/fridges?page=1&size=20',
      '/api/v1/fridges?page=2&size=20',
    ]);
  });

  it('has a polite region for the news and an assertive one for alerts only', async () => {
    renderColdChain();

    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('status').textContent).toContain('Cargando la cadena de frío…');
    await ready();
    expect(screen.getByRole('status').textContent).toBe('4 unidades: 1 en rango, 2 en excursión, 1 sin datos.');
    expect(screen.getByRole('alert').textContent).toBe('');
  });

  it('says that the automatic alerts are not active while the app has no WebSocket, and a manual «Actualizar» is there', async () => {
    renderColdChain();
    await ready();

    expect(screen.getByText('Las alertas automáticas aún no están activas en esta pantalla: pulsa Actualizar para ver el estado actual.')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Actualizar' })).toBeDefined();
  });

  it('does not say it when a transport delivers the alerts', async () => {
    renderColdChain({}, createMemoryTransport());
    await ready();

    expect(screen.queryByText(/alertas automáticas aún no están activas/)).toBeNull();
  });

  it('lists the open excursions first with the figures of the server: since when in Ecuador time, how long, now and the range', async () => {
    renderColdChain();
    await ready();

    const section = await screen.findByRole('region', { name: 'Excursiones abiertas' });
    const card = within(section).getByRole('article', { name: FRIDGE_RED.label });

    expect(card.textContent).toContain('En excursión desde hoy 09:02');
    const facts = Object.fromEntries([...card.querySelectorAll('.cold-facts > div')].map((fact) => [fact.querySelector('dt')?.textContent, fact.querySelector('dd')?.textContent]));
    expect(facts).toEqual({
      Guarda: 'Glóbulos rojos',
      Duración: '58 min',
      'Temperatura actual': '7,6 °C',
      'Rango permitido': '2 a 6 °C',
    });
    // The order of the page: the open excursions come before the units.
    const titles = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    expect(titles.indexOf('Excursiones abiertas')).toBeLessThan(titles.indexOf('Unidades'));
  });

  it('keeps «En excursión» for a unit in excursion whose sensor is silent and adds a separate note, never «Sin datos»', async () => {
    renderColdChain();
    await ready();

    const section = await screen.findByRole('region', { name: 'Excursiones abiertas' });
    const card = within(section).getByRole('article', { name: FRIDGE_WHOLE.label });

    expect(card.textContent).toContain('En excursión desde hoy 08:21');
    expect(within(card).getByText('sin lecturas desde hoy 09:20')).toBeDefined();
    expect(card.textContent).not.toContain('Sin datos');
    expect(within(card).getByText('Tiempo permitido superado')).toBeDefined();

    const row = screen.getByRole('row', { name: new RegExp(FRIDGE_WHOLE.label) });
    expect(within(row).getByText('En excursión')).toBeDefined();
    expect(within(row).getByText('sin lecturas desde hoy 09:20')).toBeDefined();
    expect(within(row).queryByText('Sin datos')).toBeNull();
  });

  it('marks an excursion that exceeded the allowed time with an icon and words in the card, the row and the summary, and only that one', async () => {
    const { view } = renderColdChain();
    await ready();
    const section = await screen.findByRole('region', { name: 'Excursiones abiertas' });

    const chip = (scope: HTMLElement) => [...scope.querySelectorAll('.cold-chip--exceeded')];
    expect(chip(within(section).getByRole('article', { name: FRIDGE_WHOLE.label }))).toHaveLength(1);
    expect(chip(within(section).getByRole('article', { name: FRIDGE_RED.label }))).toHaveLength(0);
    expect(chip(screen.getByRole('row', { name: new RegExp(FRIDGE_WHOLE.label) }))).toHaveLength(1);
    expect(chip(screen.getByRole('row', { name: new RegExp(FRIDGE_RED.label) }))).toHaveLength(0);
    // Icon and words, never colour alone.
    expect(view.container.querySelector('.cold-chip--exceeded svg')).not.toBeNull();
    expect(screen.getByText('1 excursión abierta superó el tiempo permitido: sus unidades están en cuarentena.')).toBeDefined();
  });

  it('writes the summary line in the plural and leaves it out when no open excursion exceeded the allowed time', async () => {
    const twice = [FRIDGE_RED, FRIDGE_WHOLE, { ...FRIDGE_WHOLE, id: 'f1000000-0000-4000-8000-0000000000aa', label: 'Otra con tiempo superado' }];
    renderColdChain({ fleet: twice });
    expect(await screen.findByText('2 excursiones abiertas superaron el tiempo permitido: sus unidades están en cuarentena.')).toBeDefined();
    cleanup();

    renderColdChain({ fleet: [FRIDGE_RED, FRIDGE_PLASMA] });
    await ready();
    expect(document.querySelector('.cold-exceeded')).toBeNull();
  });

  it('keeps every unit the server returns in excursion: one without an open excursion gets a card with its last reading', async () => {
    const unregistered: FridgeDashboardItem = { ...FRIDGE_RED, id: 'f1000000-0000-4000-8000-0000000000bb', label: 'Roja sin registro', openExcursion: null };
    renderColdChain({ fleet: [FRIDGE_RED, unregistered, FRIDGE_PLASMA] });
    await ready();

    const section = await screen.findByRole('region', { name: 'Excursiones abiertas' });
    const card = within(section).getByRole('article', { name: 'Roja sin registro' });

    expect(card.textContent).toContain('Fuera de rango (excursión aún no registrada)');
    expect(card.textContent).not.toContain('En excursión desde');
    expect(within(card).queryByText('Duración')).toBeNull();
    expect(within(card).getByText('7,6 °C')).toBeDefined();
    expect(within(card).getByText('2 a 6 °C')).toBeDefined();
    expect(within(section).getAllByRole('article')).toHaveLength(2);
    expect(screen.queryByText('No hay excursiones abiertas')).toBeNull();
  });

  it('never says «No hay excursiones abiertas» while the summary counts units in excursion', async () => {
    const emptyPage = json({ items: [], page: 0, size: 50, total: 0 });
    renderColdChain({ fridges: (query) => (query.get('status') === 'EXCURSION' ? emptyPage : undefined) });
    await ready();

    expect(await screen.findByText('El resumen cuenta 2 unidades en excursión, pero la lista aún no las muestra. Pulsa Actualizar para leerla de nuevo.')).toBeDefined();
    expect(screen.queryByText('No hay excursiones abiertas')).toBeNull();
  });

  it('shows a unit once when it moves to the next page of the open excursions while they are read', async () => {
    const other = { ...FRIDGE_RED, id: 'f1000000-0000-4000-8000-0000000000cc', label: 'Roja tercera' };
    renderColdChain({
      fridges: (query) => {
        if (query.get('status') !== 'EXCURSION') return undefined;
        // A list that shifts while it is read: the second one is on both pages.
        const items = query.get('page') === '0' ? [FRIDGE_RED, FRIDGE_WHOLE] : [FRIDGE_WHOLE, other];
        return json({ items, page: Number(query.get('page')), size: 50, total: 3 });
      },
    });
    await ready();

    const section = await screen.findByRole('region', { name: 'Excursiones abiertas' });
    await within(section).findByRole('article', { name: 'Roja tercera' });

    expect(within(section).getAllByRole('article').map((article) => article.querySelector('h3')?.textContent)).toEqual([FRIDGE_RED.label, FRIDGE_WHOLE.label, 'Roja tercera']);
    expect(screen.queryByText(/Lista incompleta/)).toBeNull();
  });

  it('shows «Sin datos» for a silent unit with no open excursion, with its note', async () => {
    renderColdChain();
    await ready();

    const row = screen.getByRole('row', { name: new RegExp(FRIDGE_PLATELETS.label) });
    expect(within(row).getByText('Sin datos')).toBeDefined();
    expect(within(row).getByText('sin lecturas desde hoy 09:20')).toBeDefined();
    expect(screen.getByText('Sin datos: la unidad no tiene lecturas recientes.')).toBeDefined();
  });

  it('names a unit by the label of the server and what it keeps, and writes its last reading in Ecuador time', async () => {
    renderColdChain();
    await ready();

    const row = screen.getByRole('row', { name: new RegExp(FRIDGE_PLASMA.label) });
    expect(within(row).getByText('Plasma')).toBeDefined();
    expect(within(row).getByText('-30 a -18 °C')).toBeDefined();
    expect(row.textContent).toContain('-21,0 °C');
    expect(row.textContent).toContain('a las 09:59');
    expect(within(row).getByText('En rango')).toBeDefined();
  });

  it('keeps the order of the server (by label) and does not sort by status itself', async () => {
    renderColdChain();
    await ready();

    const names = [...document.querySelectorAll('.cold-table tbody th')].map((cell) => cell.firstChild?.textContent);
    expect(names).toEqual(COLD_FRIDGES.map((fridge) => fridge.label));
  });

  it('shows cards instead of a table on a narrow screen, with the same data', async () => {
    narrowScreen();
    const { view } = renderColdChain();
    await ready();

    expect(view.container.querySelector('.cold-table')).toBeNull();
    const card = screen.getAllByRole('article', { name: FRIDGE_PLATELETS.label }).at(-1)!;
    expect(card.textContent).toContain('Plaquetas');
    expect(card.textContent).toContain('Sin datos');
    expect(card.textContent).toContain('20 a 24 °C');
  });

  it('filters by status on the server: the request carries the status and the answer of the server is what is shown', async () => {
    const { requests } = renderColdChain();
    await ready();

    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'NO_DATA' } });

    await waitFor(() => expect(requests()).toContain('/api/v1/fridges?status=NO_DATA&page=0&size=20'));
    await waitFor(() => expect(document.querySelectorAll('.cold-table tbody tr')).toHaveLength(1));
    expect(screen.getByRole('row', { name: new RegExp(FRIDGE_PLATELETS.label) })).toBeDefined();
    // The counts do not change with the filter: they are the fleet's.
    expect(screen.getByRole('status').textContent).toBe('4 unidades: 1 en rango, 2 en excursión, 1 sin datos.');
  });

  it('says so when the filter leaves nothing, and when there are no refrigerators at all', async () => {
    const { view } = renderColdChain({ fleet: [], overview: () => json(COLD_OVERVIEW_EMPTY) });
    expect(await screen.findByText('No hay refrigeradores registrados')).toBeDefined();
    expect(await screen.findByText('No hay excursiones abiertas')).toBeDefined();
    view.unmount();

    renderColdChain({ fleet: [FRIDGE_PLASMA] });
    await ready();
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'NO_DATA' } });
    expect(await screen.findByText('Ninguna unidad coincide con ese estado.')).toBeDefined();
  });

  it('says the list of open excursions is incomplete when the bound cuts it, and reads no more than four pages', async () => {
    const stuck = Array.from({ length: 300 }, (_, index) => ({ ...FRIDGE_RED, id: `f3000000-0000-4000-8000-${String(index).padStart(12, '0')}`, label: `Roja ${String(index).padStart(3, '0')}` }));
    const { requests } = renderColdChain({ fleet: stuck });

    expect(await screen.findByText(/Lista incompleta: se leyeron solo 200 de 300 unidades en excursión\./)).toBeDefined();
    expect(requests().filter((path) => path.startsWith('/api/v1/fridges?status=EXCURSION'))).toHaveLength(4);
  });

  describe('demonstration units (YAW-316)', () => {
    const DEMO = 'Demostración';

    it('marks the unit in its row and in the card of its open excursion, and no real unit', async () => {
      renderColdChain({ fleet: [FRIDGE_DEMO, FRIDGE_RED] });
      await ready();

      const open = screen.getByRole('region', { name: 'Excursiones abiertas' });
      const card = within(open).getByRole('article', { name: FRIDGE_DEMO.label });
      expect(within(card).getByText(DEMO)).toBeTruthy();
      expect(card.textContent).toContain('En excursión');
      expect(within(within(open).getByRole('article', { name: FRIDGE_RED.label })).queryByText(DEMO)).toBeNull();

      const table = screen.getByRole('table');
      expect(within(within(table).getByRole('row', { name: new RegExp(FRIDGE_DEMO.label) })).getByText(DEMO)).toBeTruthy();
      expect(within(within(table).getByRole('row', { name: new RegExp(FRIDGE_RED.label) })).queryByText(DEMO)).toBeNull();
    });

    it('marks it in the cards of a narrow screen', async () => {
      narrowScreen();
      renderColdChain({ fleet: [FRIDGE_DEMO] });
      await ready();

      const units = screen.getByRole('region', { name: 'Unidades' });
      expect(within(within(units).getByRole('article', { name: FRIDGE_DEMO.label })).getByText(DEMO)).toBeTruthy();
    });

    it('says that the totals count them, only when there is one', async () => {
      const note = /Los totales incluyen las unidades de demostración/;
      const { view } = renderColdChain({ fleet: [FRIDGE_DEMO, FRIDGE_RED] });
      await ready();
      expect(screen.getByText(note)).toBeTruthy();
      view.unmount();

      renderColdChain();
      await ready();
      expect(screen.queryByText(note)).toBeNull();
      expect(screen.queryByText(DEMO)).toBeNull();
    });

    it('says it in the alert that arrives by the WebSocket', async () => {
      const transport = createMemoryTransport();
      renderColdChain({ fleet: [FRIDGE_DEMO] }, transport);
      await ready();

      act(() => transport.emit({ type: 'TemperatureExcursionDetected', fridgeId: FRIDGE_DEMO.id, occurredAt: COLD_NOW }));

      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(`Alerta: ${FRIDGE_DEMO.label} (demostración) salió de su rango de temperatura.`));
    });
  });

  describe('freshness', () => {
    it('writes «Actualizado hace N s» from X-Data-Age when the gateway serves cached data', async () => {
      renderColdChain({ headers: { 'X-Data-Age': '42' } });
      await ready();

      expect(await screen.findByText('Actualizado hace 42 s')).toBeDefined();
    });

    it('writes it from the Date of the server when the gateway exposes it, not only from the clock of the device', async () => {
      // The counts are from COLD_NOW and the server answered 75 s later: they are already 75 s old.
      renderColdChain({ headers: { Date: new Date(Date.parse(COLD_NOW) + 75_000).toUTCString() } });
      await ready();

      expect(await screen.findByText('Actualizado hace 1 min')).toBeDefined();
    });

    it('is as old as the oldest of the three reads: the open excursions can be the stale ones', async () => {
      renderColdChain({ fridges: (query) => (query.get('status') === 'EXCURSION' ? json(fridgePageOf(COLD_FRIDGES, 0, 50, 'EXCURSION'), { 'X-Data-Age': '130' }) : undefined) });
      await ready();

      expect(await screen.findByText('Actualizado hace 2 min')).toBeDefined();
    });

    it('does not poll: no request is made while time passes, only on «Actualizar»', async () => {
      // Only the clock and the 10-second ticker of the screen are fake: the timers of the requests and of the queries stay real.
      vi.useRealTimers();
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      vi.setSystemTime(new Date(COLD_NOW));
      const { requests } = renderColdChain();
      await ready();
      await screen.findByRole('region', { name: 'Excursiones abiertas' });
      const before = requests().length;

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10 * 60_000);
      });
      expect(requests()).toHaveLength(before);
      expect(screen.getByText('Actualizado hace 10 min')).toBeDefined();

      fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
      await waitFor(() => expect(requests().length).toBeGreaterThan(before));
    });
  });

  it('says the totals and the lists can differ for a few seconds', async () => {
    renderColdChain();
    await ready();

    expect(screen.getByText('Los totales y las listas pueden diferir unos segundos.')).toBeDefined();
  });

  describe('alerts', () => {
    it('puts an alert of the transport in the assertive region only, names the unit and reads again', async () => {
      const transport = createMemoryTransport();
      const { requests } = renderColdChain({}, transport);
      await ready();
      await screen.findByRole('region', { name: 'Excursiones abiertas' });
      const before = requests().length;

      act(() => transport.emit({ type: 'TemperatureExcursionDetected', fridgeId: FRIDGE_RED.id, occurredAt: COLD_NOW }));

      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(`Alerta: ${FRIDGE_RED.label} salió de su rango de temperatura.`));
      expect(screen.getByRole('status').textContent).not.toContain('Alerta');
      await waitFor(() => expect(requests().length).toBeGreaterThan(before));
    });

    it('clears the alert when the user refreshes', async () => {
      const transport = createMemoryTransport();
      renderColdChain({}, transport);
      await ready();

      act(() => transport.emit({ type: 'SensorSilent', fridgeId: FRIDGE_PLATELETS.id, occurredAt: COLD_NOW }));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('dejó de enviar lecturas'));
      fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));

      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(''));
    });

    it('ignores a message that is not a cold-chain event', async () => {
      const transport = createMemoryTransport();
      const { requests } = renderColdChain({}, transport);
      await ready();
      await screen.findByRole('region', { name: 'Excursiones abiertas' });
      const before = requests().length;

      act(() => transport.emit({ type: 'SomethingElse' }));

      expect(screen.getByRole('alert').textContent).toBe('');
      expect(requests()).toHaveLength(before);
    });
  });

  describe('failures', () => {
    it('explains a 403 without a retry button', async () => {
      renderColdChain({ overview: () => problem({ type: 'https://yawar.ec/problems/forbidden', title: 'Acceso denegado', status: 403, detail: 'No.', instance: '/api/v1/fridges/summary' }, 403) });

      expect(await screen.findByText('Tu cuenta no tiene acceso a la cadena de frío.')).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    });

    it('offers a new sign-in after a 401', async () => {
      const { auth } = renderColdChain({ overview: () => empty(401) });

      expect(await screen.findByText('Tu sesión expiró. Vuelve a ingresar.')).toBeDefined();
      fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));
      expect(auth.login).toHaveBeenCalledWith('/staff/cold-chain');
    });

    it('tries a 503 once more by itself and then offers «Reintentar», which recovers', async () => {
      let attempts = 0;
      renderColdChain({ overview: () => (++attempts <= 2 ? empty(503) : json(overviewOf(COLD_FRIDGES))) });

      fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));

      await ready();
      expect(attempts).toBe(3);
    });

    it('keeps the counts and the excursions when only the list of units fails, with its own retry', async () => {
      let broken = true;
      renderColdChain({
        fridges: (query) => (broken && !query.has('status') ? empty(503) : undefined),
      });

      await ready();
      expect(await screen.findByText('No pudimos cargar las unidades')).toBeDefined();
      expect(screen.getByRole('region', { name: 'Excursiones abiertas' })).toBeDefined();
      broken = false;
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

      expect(await screen.findByRole('row', { name: new RegExp(FRIDGE_PLASMA.label) })).toBeDefined();
    });

    it('keeps the units that are shown when the next page fails', async () => {
      renderColdChain({ fleet: fleetOf(30), fridges: (query) => (query.get('page') === '1' && !query.has('status') ? empty(403) : undefined) });
      await ready();

      fireEvent.click(await screen.findByRole('button', { name: 'Cargar más' }));

      expect(await screen.findByText(/No pudimos cargar más unidades\./)).toBeDefined();
      expect(document.querySelectorAll('.cold-table tbody tr')).toHaveLength(20);
    });

    describe.each([
      ['the counts', (_query: URLSearchParams, path: string) => path === '/api/v1/fridges/summary'],
      ['the list of units', (query: URLSearchParams, path: string) => path === '/api/v1/fridges' && !query.has('status')],
      ['the open excursions', (query: URLSearchParams, path: string) => path === '/api/v1/fridges' && query.get('status') === 'EXCURSION'],
    ])('when a refresh of %s fails while the old data stays on screen', (_name, breaks) => {
      it('says so with a visible warning and a retry, keeps the old data and recovers', async () => {
        let broken = false;
        const { fetchMock } = renderColdChain();
        const served = fetchMock.getMockImplementation()!;
        fetchMock.mockImplementation(async (input, init) => {
          const url = new URL(String(input));
          return broken && breaks(url.searchParams, url.pathname) ? empty(403) : served(input, init);
        });
        await ready();
        await screen.findByRole('region', { name: 'Excursiones abiertas' });
        await screen.findByRole('row', { name: new RegExp(FRIDGE_PLASMA.label) });
        expect(screen.queryByText('No pudimos actualizar la cadena de frío')).toBeNull();

        broken = true;
        fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));

        expect(await screen.findByText('No pudimos actualizar la cadena de frío')).toBeDefined();
        expect(screen.getByText(/Lo que ves puede estar desactualizado\. Actualizado hace \d+ s\./)).toBeDefined();
        // The old answer is still there.
        expect(screen.getByRole('region', { name: 'Excursiones abiertas' })).toBeDefined();
        expect(screen.getByRole('row', { name: new RegExp(FRIDGE_PLASMA.label) })).toBeDefined();
        broken = false;
        fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

        await waitFor(() => expect(screen.queryByText('No pudimos actualizar la cadena de frío')).toBeNull());
      });
    });

    it('says that the excursions could not be read and still shows the rest', async () => {
      renderColdChain({ fridges: (query) => (query.get('status') === 'EXCURSION' ? empty(500) : undefined) });
      await ready();

      // The read is repeated once, a second (and its jitter) later, before the screen gives up.
      expect(await screen.findByText('No pudimos leer las excursiones abiertas', undefined, { timeout: 3000 })).toBeDefined();
      expect(await screen.findByRole('row', { name: new RegExp(FRIDGE_PLASMA.label) })).toBeDefined();
    });
  });
});
