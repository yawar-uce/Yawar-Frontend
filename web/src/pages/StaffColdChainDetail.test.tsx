import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient, type Problem } from '@yawar/shared';
import type { ExcursionPage, FridgeDashboardItem, ReadingsPage } from '@yawar/shared/coldChain';
import {
  COLD_FRIDGES,
  COLD_NOW,
  COLD_OVERVIEW,
  excursionPageOf,
  FRIDGE_DEMO,
  FRIDGE_PLASMA,
  FRIDGE_RED,
  FRIDGE_WHOLE,
  fridgePageOf,
  PROBLEM_FRIDGE_NOT_FOUND,
  readingsPageOf,
} from '@yawar/shared/testing/coldChain';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { StaffColdChain } from './StaffColdChain';

const json = (body: unknown) => Response.json(body);
const empty = (status: number) => new Response(null, { status, headers: status === 503 ? { 'Retry-After': '0' } : {} });
const problem = (body: Problem, status: number) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json' } });

interface Serve {
  fleet?: readonly FridgeDashboardItem[];
  excursions?: (fridgeId: string) => ExcursionPage | Response;
  readings?: (fridgeId: string, query: URLSearchParams) => Response | ReadingsPage | undefined;
  fridge?: (fridgeId: string) => Response | undefined;
}

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
}

function renderDetail(entry = '/staff/cold-chain', { fleet = COLD_FRIDGES, excursions, readings, fridge }: Serve = {}) {
  let inFlight = 0;
  let maxInFlight = 0;
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    const q = url.searchParams;
    if (url.pathname === '/api/v1/fridges/summary') return json({ ...COLD_OVERVIEW, fridges: fleet.length });
    if (url.pathname === '/api/v1/fridges') return json(fridgePageOf(fleet, Number(q.get('page')), Number(q.get('size')), (q.get('status') ?? undefined) as FridgeDashboardItem['status'] | undefined));
    const match = /^\/api\/v1\/fridges\/([^/]+)(?:\/(readings|excursions))?$/.exec(url.pathname);
    if (!match) return empty(404);
    const [, id, kind] = match;
    if (!kind) {
      const custom = fridge?.(id);
      if (custom) return custom;
      const found = fleet.find((item) => item.id === id);
      return found ? json(found) : problem(PROBLEM_FRIDGE_NOT_FOUND, 404);
    }
    if (kind === 'excursions') {
      const custom = excursions?.(id);
      if (custom instanceof Response) return custom;
      return json(custom ?? excursionPageOf(id, { from: q.get('from') ?? undefined, to: q.get('to') ?? undefined, size: Number(q.get('size')) }));
    }
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    // A request takes a moment, so two in flight can overlap.
    await new Promise((resolve) => setTimeout(resolve, 2));
    inFlight -= 1;
    const custom = readings?.(id, q);
    if (custom instanceof Response) return custom;
    return json(
      custom ??
        readingsPageOf(id, {
          from: q.get('from') ?? undefined,
          to: q.get('to') ?? undefined,
          resolution: (q.get('resolution') ?? 'raw') as 'raw' | '5min',
          page: Number(q.get('page')),
          size: Number(q.get('size')),
        }),
    );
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
          <MemoryRouter initialEntries={[entry]}>
            <Routes>
              <Route
                path="/staff/cold-chain"
                element={
                  <>
                    <StaffColdChain />
                    <Where />
                  </>
                }
              />
            </Routes>
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  const requests = () => fetchMock.mock.calls.map(([input]) => new URL(String(input)));
  const readingRequests = () => requests().filter((url) => url.pathname.endsWith('/readings'));
  return { fetchMock, view, requests, readingRequests, maxInFlight: () => maxInFlight };
}

const ready = () => screen.findByText(/^\d+ unidad(es)?: /);
const detail = () => screen.findByRole('region', { name: /^Detalle de / });
const openRed = () => `/staff/cold-chain?unidad=${FRIDGE_RED.id}`;

beforeAll(async () => {
  // The detail and the chart are lazy chunks: loading them here keeps the first test from paying for the import (and timing out
  // on a slow machine) while the other ones find them in the module cache.
  await Promise.all([import('./coldChain/UnitDetailPanel'), import('../ui/chart/TemperatureChart')]);
});

beforeEach(() => {
  // A fixed clock: «ahora» is Monday 14 December 2026, 10:00 in Ecuador, whatever the day the suite runs.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(COLD_NOW));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('StaffColdChain detail', () => {
  it('asks for no readings until a detail opens, and then only for that unit', async () => {
    const { readingRequests, requests } = renderDetail();
    await ready();
    await screen.findByRole('region', { name: 'Excursiones abiertas' });

    expect(readingRequests()).toHaveLength(0);
    fireEvent.click(screen.getAllByRole('link', { name: `Ver detalle de ${FRIDGE_RED.label}` })[0]);

    await detail();
    await waitFor(() => expect(readingRequests().length).toBeGreaterThan(0));
    expect(new Set(readingRequests().map((url) => url.pathname))).toEqual(new Set([`/api/v1/fridges/${FRIDGE_RED.id}/readings`]));
    expect(requests().some((url) => url.pathname === `/api/v1/fridges/${FRIDGE_RED.id}`)).toBe(true);
  });

  it('opens from «Ver detalle», writes the unit in the address and takes the focus', async () => {
    renderDetail();
    await ready();

    fireEvent.click(screen.getAllByRole('link', { name: `Ver detalle de ${FRIDGE_PLASMA.label}` })[0]);

    const region = await detail();
    expect(screen.getByTestId('where').textContent).toBe(`/staff/cold-chain?unidad=${FRIDGE_PLASMA.id}`);
    await waitFor(() => expect(document.activeElement).toBe(within(region).getByRole('heading', { level: 2 })));
  });

  it('has a «Ver detalle» for every card of an open excursion and every unit of the table', async () => {
    renderDetail();
    await ready();
    await screen.findByRole('region', { name: 'Excursiones abiertas' });

    expect(screen.getAllByRole('link', { name: `Ver detalle de ${FRIDGE_RED.label}` })).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: `Ver detalle de ${FRIDGE_PLASMA.label}` })).toHaveLength(1);
  });

  it('opens at once from a link with the unit in the address, and the detail has the focus', async () => {
    renderDetail(openRed());

    const region = await detail();
    expect(within(region).getByRole('heading', { level: 2 }).textContent).toBe(`Detalle de ${FRIDGE_RED.label}`);
    await waitFor(() => expect(document.activeElement).toBe(within(region).getByRole('heading', { level: 2 })));
  });

  describe('readings', () => {
    it('reads the last 6 hours as 5-minute buckets, in 2 pages, from the server now and without a `to`', async () => {
      const { readingRequests, maxInFlight } = renderDetail(openRed());
      await detail();

      await waitFor(() => expect(readingRequests().length).toBeGreaterThanOrEqual(2));
      for (const url of readingRequests()) {
        expect(url.searchParams.get('resolution')).toBe('5min');
        expect(url.searchParams.get('from')).toBe('2026-12-14T09:00:00.000Z');
        expect(url.searchParams.has('to')).toBe(false);
        expect(url.searchParams.get('size')).toBe('50');
      }
      // Whatever else the screen asked, these are the pages of the window: the first one first, never more than two in flight.
      expect(new Set(readingRequests().map((url) => url.searchParams.get('page')))).toEqual(new Set(['0', '1']));
      expect(readingRequests()[0].searchParams.get('page')).toBe('0');
      expect(maxInFlight()).toBeLessThanOrEqual(2);
    });

    it('is the last 24 hours as 5-minute buckets when the period changes, and reads the table as an average with its limits', async () => {
      const { readingRequests } = renderDetail(openRed());
      await detail();
      await screen.findByRole('group', { name: /Temperatura de/ });

      fireEvent.click(screen.getByLabelText('24 h'));

      const day = '2026-12-13T15:00:00.000Z';
      await waitFor(() => expect(readingRequests().some((url) => url.searchParams.get('from') === day)).toBe(true));
      const buckets = readingRequests().filter((url) => url.searchParams.get('from') === day);
      expect(buckets.every((url) => url.searchParams.get('resolution') === '5min')).toBe(true);
      expect(buckets.every((url) => !url.searchParams.has('to'))).toBe(true);
      expect(await screen.findByRole('heading', { level: 3, name: 'Lecturas de las últimas 24 horas' })).toBeDefined();
      const table = await screen.findByRole('table', { name: /^Lecturas de temperatura/ });
      expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Hora de inicio', 'Promedio', 'Mínima', 'Máxima', 'Estado']);
    });

    it('shows a chart titled with the label of the server and the period, a chunk loaded only when a detail opens', async () => {
      renderDetail();
      await ready();
      expect(screen.queryByRole('group', { name: /Temperatura de/ })).toBeNull();

      fireEvent.click(screen.getAllByRole('link', { name: `Ver detalle de ${FRIDGE_RED.label}` })[0]);

      const chart = await screen.findByRole('group', { name: /Temperatura de/ });
      expect(chart.getAttribute('aria-label') ?? chart.textContent).toContain(`Temperatura de ${FRIDGE_RED.label}, las últimas 6 horas`);
    });

    it('says the list is incomplete when the bound of pages cuts it, with the oldest hour that is missing and the progress read', async () => {
      const total = 2000;
      const { readingRequests } = renderDetail(openRed(), {
        readings: (id, q) => {
          const page = readingsPageOf(id, { from: q.get('from') ?? undefined, page: 0, size: 50 });
          const base = Date.parse(COLD_NOW) - 3_600_000;
          const number = Number(q.get('page'));
          // 2,000 readings a second apart in the last hour, 50 per page, oldest first.
          const readings = Array.from({ length: 50 }, (_, index) => ({ measuredAt: new Date(base + (number * 50 + index) * 1000).toISOString(), temperature: 4 }));
          return { ...page, page: number, total, readings };
        },
      });

      expect(await screen.findByText('Lista incompleta')).toBeDefined();
      // 12 requests: the first only learns the total and is dropped, so 11 pages are kept and the text says what is missing.
      expect(screen.getByText(/Se leyeron 11 de 40 páginas de lecturas, las más recientes\. Faltan las anteriores a /)).toBeDefined();
      expect(readingRequests()).toHaveLength(12);
    });

    it('keeps the newest part of a period that does not fit the bound, starts the chart where the data starts and shows no gap that was not read', async () => {
      // 2,160 readings in 6 hours: 44 pages of 50. Only the newest 11 pages fit the bound (510 readings, the last page has 10).
      const total = 2160;
      const start = Date.parse(COLD_NOW) - 6 * 3_600_000;
      const { readingRequests } = renderDetail(openRed(), {
        readings: (id, q) => {
          const page = Number(q.get('page'));
          const count = Math.min(50, Math.max(0, total - page * 50));
          const readings = Array.from({ length: count }, (_, index) => ({ measuredAt: new Date(start + (page * 50 + index) * 10_000).toISOString(), temperature: 4 }));
          return { ...readingsPageOf(id, { from: q.get('from') ?? undefined, page: 0, size: 50 }), page, total, readings };
        },
      });

      const chart = await screen.findByRole('group', { name: /Temperatura de/ });

      expect(screen.getByText(/Se leyeron 11 de 44 páginas de lecturas, las más recientes\. Faltan las anteriores a hoy 0[89]:\d\d: el gráfico y la tabla empiezan ahí/)).toBeDefined();
      expect(readingRequests().map((url) => url.searchParams.get('page'))).toHaveLength(12);
      expect(new Set(readingRequests().map((url) => url.searchParams.get('page')))).toEqual(new Set(['0', ...Array.from({ length: 11 }, (_, index) => String(33 + index))]));
      // The figure holds exactly what was read, with no «interrupción sin datos»: the part that was not read is not drawn as a silence.
      expect(chart.getAttribute('aria-label')).toContain('510 intervalos de 5 minutos');
      expect(chart.getAttribute('aria-label')).not.toContain('sin datos');
      expect(screen.getByText(/^510 tramos de 5 minutos, del? el más reciente al más antiguo\./)).toBeDefined();
    });

    it('says there are no readings in the period when the unit sent none', async () => {
      renderDetail(openRed(), {
        // A unit that never sent a reading: with one inside the period the screen would say that the buckets are not ready.
        fridge: () => json({ ...FRIDGE_RED, lastReading: null }),
        readings: (id, q) => ({ ...readingsPageOf(id, { from: q.get('from') ?? undefined, page: 0, size: 50 }), total: 0, readings: [] }),
      });

      expect(await screen.findByText('Sin lecturas en las últimas 6 horas')).toBeDefined();
    });

    it('says the 5-minute buckets are not ready yet, not that the unit sent nothing, when it has a reading in the period', async () => {
      renderDetail(openRed(), { readings: (id, q) => ({ ...readingsPageOf(id, { from: q.get('from') ?? undefined, page: 0, size: 50 }), total: 0, readings: [] }) });

      expect(await screen.findByText('Los tramos de 5 minutos aún no están listos')).toBeDefined();
      expect(screen.queryByText('Sin lecturas en las últimas 6 horas')).toBeNull();
      // The text sends nobody to another period: both are buckets now.
      expect(screen.getByText(/Pulsa Actualizar en unos minutos\.$/)).toBeDefined();
    });

    it('says the readings could not be read, and tries again on «Reintentar»', async () => {
      let broken = true;
      renderDetail(openRed(), { readings: () => (broken ? problem({ type: 'https://yawar.ec/problems/forbidden', title: 'No', status: 403, detail: 'No.', instance: '/x' }, 403) : undefined) });

      expect(await screen.findByText('No pudimos leer las lecturas de esta unidad')).toBeDefined();
      broken = false;
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

      expect(await screen.findByRole('group', { name: /Temperatura de/ })).toBeDefined();
    });

    it('says in both views that the buckets arrive up to 10 minutes late, and keeps the last value of the header from the server', async () => {
      renderDetail(openRed());
      const region = await detail();
      const header = () => region.querySelector('.cold-detail__state')!.textContent!.replaceAll(String.fromCharCode(160), ' ');
      const lag = 'Los tramos de 5 minutos llegan con hasta 10 min de retraso.';
      await screen.findByRole('group', { name: /Temperatura de/ });
      expect(within(region).getByText(lag)).toBeDefined();
      // The last value of the unit: what the server says (`lastReading` of the fridge), whatever the view.
      expect(header()).toContain('7,6 °C');
      expect(header()).toContain('a las 09:59');

      fireEvent.click(screen.getByLabelText('24 h'));

      expect(await within(region).findByText(lag)).toBeDefined();
      await screen.findByRole('table', { name: /últimas 24 horas/ });
      expect(header()).toContain('7,6 °C');
      expect(header()).toContain('a las 09:59');
      // The chart does not call its last bucket «el último valor».
      const chart = await screen.findByRole('group', { name: /Temperatura de/ });
      expect(chart.getAttribute('aria-label')).toContain('Último tramo: promedio');
      expect(chart.getAttribute('aria-label')).not.toContain('Último valor');
    });

    it('says the unit was not found when the address names one that does not exist', async () => {
      renderDetail('/staff/cold-chain?unidad=f9000000-0000-4000-8000-000000000000');

      expect(await screen.findByText('No encontramos esa unidad')).toBeDefined();
    });
  });

  describe('excursions', () => {
    it('marks the detail of a demonstration unit and each of its excursions (YAW-316)', async () => {
      renderDetail(`/staff/cold-chain?unidad=${FRIDGE_DEMO.id}`, { fleet: [FRIDGE_DEMO, FRIDGE_RED] });
      const detail = await screen.findByRole('region', { name: `Detalle de ${FRIDGE_DEMO.label}` });
      const excursions = await within(detail).findByRole('region', { name: /^Excursiones de / });
      const [line] = await within(excursions).findAllByRole('listitem');

      expect(line.textContent).toContain('Demostración');
      expect(detail.querySelector('.cold-detail__state')?.textContent).toContain('Demostración');
    });

    it('does not mark a real unit', async () => {
      renderDetail(`/staff/cold-chain?unidad=${FRIDGE_RED.id}`);
      const detail = await screen.findByRole('region', { name: `Detalle de ${FRIDGE_RED.label}` });
      await within(await within(detail).findByRole('region', { name: /^Excursiones de / })).findAllByRole('listitem');

      expect(within(detail).queryByText('Demostración')).toBeNull();
    });

    it('lists the open one of the red cells in words: since when in Ecuador time, until now and for how long', async () => {
      renderDetail(openRed());
      const region = await detail();

      expect(await within(region).findByText('Desde hoy 09:02 hasta ahora (abierta, 58 min)')).toBeDefined();
      expect(within(region).getByRole('heading', { level: 3, name: 'Excursiones de las últimas 6 horas' })).toBeDefined();
    });

    it('lists the closed one of the plasma with the hour it ended, asking the history from a day before the window and with no `to`', async () => {
      const { requests } = renderDetail(`/staff/cold-chain?unidad=${FRIDGE_PLASMA.id}`);
      const region = await detail();

      expect(await within(region).findByText('Desde hoy 06:41 hasta hoy 06:55 (14 min)')).toBeDefined();
      const history = requests().find((url) => url.pathname.endsWith('/excursions'))!;
      expect(history.searchParams.get('from')).toBe('2026-12-13T09:00:00.000Z');
      expect(history.searchParams.has('to')).toBe(false);
    });

    it('says «desde antes de» for an excursion that began before the window, and counts one open excursion once', async () => {
      const began = new Date(Date.parse(COLD_NOW) - 8 * 3_600_000).toISOString();
      const earlier = { ...FRIDGE_WHOLE, openExcursion: { ...FRIDGE_WHOLE.openExcursion!, startedAt: began, durationSeconds: 8 * 3600 } };
      renderDetail(`/staff/cold-chain?unidad=${FRIDGE_WHOLE.id}`, {
        fleet: COLD_FRIDGES.map((fridge) => (fridge.id === earlier.id ? earlier : fridge)),
        excursions: (id) => ({
          fridgeId: id,
          from: began,
          to: COLD_NOW,
          items: [{ id: FRIDGE_WHOLE.openExcursion!.id, startedAt: began, durationSeconds: 8 * 3600, exceededAllowedTime: true, status: 'OPEN', demo: false }],
          page: 0,
          size: 50,
          total: 1,
        }),
      });
      const region = await detail();

      expect(await within(region).findByText('Desde antes de hoy 04:00 hasta ahora (abierta, 8 h). Superó el tiempo permitido')).toBeDefined();
      expect(within(region).getAllByRole('listitem').filter((item) => item.textContent?.includes('Desde'))).toHaveLength(1);
    });

    it('says the history could not be read with a real «Reintentar», still shades the open excursion in the chart, and recovers', async () => {
      let broken = true;
      renderDetail(openRed(), { excursions: (id) => (broken ? empty(403) : excursionPageOf(id, { size: 50 })) });
      const region = await detail();

      expect(await within(region).findByText(/No pudimos leer el historial de excursiones\./)).toBeDefined();
      const chart = await screen.findByRole('group', { name: /Temperatura de/ });
      // The open excursion comes from the fridge (the server's), so the chart is shaded although the history failed.
      expect(chart.getAttribute('aria-label')).toContain('1 excursión en el periodo');
      expect(document.querySelectorAll('.chart__shade')).toHaveLength(1);
      broken = false;
      fireEvent.click(within(region).getByRole('button', { name: 'Reintentar' }));

      await waitFor(() => expect(within(region).queryByText(/No pudimos leer el historial de excursiones\./)).toBeNull());
      expect(await within(region).findByText('Desde hoy 09:02 hasta ahora (abierta, 58 min)')).toBeDefined();
    });

    it('marks an excursion that exceeded the allowed time in the header of the detail, with its icon and words', async () => {
      renderDetail(`/staff/cold-chain?unidad=${FRIDGE_WHOLE.id}`);
      const region = await detail();

      const chip = await waitFor(() => {
        const found = region.querySelector('.cold-detail__state .cold-chip--exceeded');
        expect(found).not.toBeNull();
        return found!;
      });
      expect(chip.textContent).toBe('Tiempo permitido superado');
      expect(chip.querySelector('svg')).not.toBeNull();
    });

    it('says there was none when the period was quiet', async () => {
      renderDetail(`/staff/cold-chain?unidad=${COLD_FRIDGES.find((fridge) => fridge.label.startsWith('Plaquetas'))!.id}`);
      const region = await detail();

      expect(await within(region).findByText('Ninguna excursión en este periodo.')).toBeDefined();
    });
  });

  describe('table of readings', () => {
    it('is the full alternative to the chart: start hour in Ecuador time, average, limits and the state in words, newest first', async () => {
      renderDetail(openRed());
      const region = await detail();

      const table = await within(region).findByRole('table');
      const rows = within(table).getAllByRole('row');
      expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Hora de inicio', 'Promedio', 'Mínima', 'Máxima', 'Estado']);
      // The newest bucket is the one that started at 09:55: above the range.
      expect(rows[1].textContent).toContain('09:55');
      expect(rows[1].textContent).toContain('Sobre el rango');
      expect(rows[1].textContent).toContain('7,7');
      expect(rows.length).toBe(31);
    });

    it('marks an out-of-range reading with an icon and words, and an in-range one with words only', async () => {
      renderDetail(openRed());
      const region = await detail();
      const table = await within(region).findByRole('table');
      const rows = within(table).getAllByRole('row').slice(1);

      const out = rows.find((row) => row.textContent?.includes('Sobre el rango'))!;
      fireEvent.click(within(region).getByRole('button', { name: 'Mostrar más lecturas' }));
      fireEvent.click(within(region).getByRole('button', { name: 'Mostrar más lecturas' }));
      const inRange = within(table).getAllByRole('row').find((row) => row.textContent?.includes('En rango'))!;
      expect(out.querySelector('svg')).not.toBeNull();
      expect(inRange.querySelector('svg')).toBeNull();
    });

    it('shows 30 readings and adds 30 more on «Mostrar más lecturas»', async () => {
      renderDetail(openRed());
      const region = await detail();
      await within(region).findByRole('table');

      fireEvent.click(within(region).getByRole('button', { name: 'Mostrar más lecturas' }));

      expect(within(region).getAllByRole('row')).toHaveLength(61);
    });

    it('keeps only the readings out of range with «Solo fuera de rango», and gives all of them back', async () => {
      renderDetail(openRed());
      const region = await detail();
      await within(region).findByRole('table');
      // Two more steps of the table show every bucket of the 6 hours, the in-range ones among them.
      fireEvent.click(within(region).getByRole('button', { name: 'Mostrar más lecturas' }));
      fireEvent.click(within(region).getByRole('button', { name: 'Mostrar más lecturas' }));
      const all = within(region).getAllByRole('row').length;
      expect(all).toBe(70);

      fireEvent.click(within(region).getByLabelText('Solo fuera de rango'));

      await waitFor(() => expect(within(region).getAllByRole('row').length).toBeLessThan(all));
      for (const row of within(region).getAllByRole('row').slice(1)) expect(row.textContent).toMatch(/Sobre el rango|Bajo el rango/);
      fireEvent.click(within(region).getByLabelText('Solo fuera de rango'));
      // The table starts again at 30 rows.
      expect(within(region).getAllByRole('row')).toHaveLength(31);
    });

    it('links the list of excursions to the table filtered to what is out of range, and moves the focus there', async () => {
      renderDetail(openRed());
      const region = await detail();
      await within(region).findByRole('table');

      fireEvent.click(await within(region).findByRole('button', { name: 'Ver en la tabla las lecturas fuera de rango' }));

      expect((within(region).getByLabelText('Solo fuera de rango') as HTMLInputElement).checked).toBe(true);
      expect(document.activeElement).toBe(within(region).getByRole('heading', { level: 3, name: 'Lecturas de las últimas 6 horas' }));
    });
  });

  describe('live regions', () => {
    it('says the reading the keyboard is on in the polite region after a pause of 250 ms, and does not say the summary again when the focus leaves', async () => {
      renderDetail(openRed());
      const chart = await screen.findByRole('group', { name: /Temperatura de/ });
      const polite = () => document.querySelector('.cold-status')!.textContent;
      expect(polite()).toMatch(/^4 unidades: /);

      // Only now are the timers of the pause fake: the queries and the lazy chunks are done, so nothing waits for a real timer.
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.setSystemTime(new Date(COLD_NOW));
      chart.focus();
      fireEvent.keyDown(chart, { key: 'End' });
      expect(polite()).toMatch(/^4 unidades: /);
      act(() => {
        vi.advanceTimersByTime(249);
      });
      expect(polite()).toMatch(/^4 unidades: /);
      act(() => {
        vi.advanceTimersByTime(1);
      });

      expect(polite()).toMatch(/^09:55, promedio 7,7/);
      expect(document.querySelector('.cold-alerts')!.textContent).toBe('');
      // The summary was said when the screen opened: leaving the chart empties the region, it does not say the summary again.
      fireEvent.blur(chart);
      expect(polite()).toBe('');
    });

    it('keeps the region empty after a refresh that brings the same counts', async () => {
      const { requests } = renderDetail(openRed());
      const chart = await screen.findByRole('group', { name: /Temperatura de/ });
      chart.focus();
      fireEvent.blur(chart);
      const polite = () => document.querySelector('.cold-status')!.textContent;
      expect(polite()).toBe('');
      const before = requests().filter((url) => url.pathname === '/api/v1/fridges/summary').length;

      fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
      await waitFor(() => expect(requests().filter((url) => url.pathname === '/api/v1/fridges/summary').length).toBeGreaterThan(before));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Actualizar' }).hasAttribute('disabled')).toBe(false));

      expect(polite()).toBe('');
    });
  });

  describe('closing', () => {
    it('cleans the address, removes the detail and returns the focus to the «Ver detalle» that opened it', async () => {
      renderDetail();
      await ready();
      const opener = screen.getAllByRole('link', { name: `Ver detalle de ${FRIDGE_PLASMA.label}` })[0];
      fireEvent.click(opener);
      const region = await detail();

      fireEvent.click(within(region).getByRole('button', { name: 'Cerrar detalle' }));

      await waitFor(() => expect(screen.queryByRole('region', { name: /^Detalle de / })).toBeNull());
      expect(screen.getByTestId('where').textContent).toBe('/staff/cold-chain');
      await waitFor(() => expect(document.activeElement).toBe(screen.getAllByRole('link', { name: `Ver detalle de ${FRIDGE_PLASMA.label}` })[0]));
    });

    it('returns the focus to the title when the detail was opened from the address and there is no button to go back to', async () => {
      renderDetail(openRed());
      const region = await detail();

      fireEvent.click(within(region).getByRole('button', { name: 'Cerrar detalle' }));

      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Cadena de frío' })));
    });

    it('changes of unit without leaving the screen, and the new detail takes the focus', async () => {
      renderDetail(openRed());
      await detail();

      fireEvent.click(screen.getAllByRole('link', { name: `Ver detalle de ${FRIDGE_PLASMA.label}` })[0]);

      await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: `Detalle de ${FRIDGE_PLASMA.label}` })).toBeDefined());
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: `Detalle de ${FRIDGE_PLASMA.label}` })));
    });
  });
});
