import { formatLocalDate, type Role } from '@yawar/shared';
import { METRIC_HELP } from '@yawar/shared/analyticsForecastView';
import { seriesName } from '@yawar/shared/analyticsView';
import { ANALYTICS_PROBLEMS, FORECASTS_DEMO, FORECASTS_REAL, MODELS_DEMO } from '@yawar/shared/testing/analytics';
import { createAnalyticsBackend, type ServeAnalytics } from '@yawar/shared/testing/analyticsBackend';
import { gateway, problem } from '@yawar/shared/testing/inventoryBackend';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffForecast } from './StaffForecast';

const PATH = '/staff/analytics/forecast';
const DEMO = `${PATH}?datos=ficticios`;
/** A read that fails without a Retry-After is repeated once, a second later: its error takes that long to show. */
const AFTER_THE_REPEAT = { timeout: 4000 };
const UNAVAILABLE = () => problem(ANALYTICS_PROBLEMS.unavailable, { 'Retry-After': '0' });
const O_POS = seriesName('O_POS', 'RBC');
/** An answer the contract does not describe. */
const UNKNOWN = { type: 'https://yawar.ec/problems/training-in-progress', title: 'Ya hay uno', detail: 'Texto nuevo', status: 409 };

function open(role: Role = 'logistics', serve: Partial<ServeAnalytics> = {}, entry = PATH) {
  const backend = createAnalyticsBackend({ roles: [role], ...serve });
  return { ...backend, ...renderScreens([{ path: PATH, element: <StaffForecast /> }], entry, backend.fetch, [role]) };
}
const ready = (version = 2) => screen.findByText(new RegExp(`^Versión vigente: ${version}, entrenada el \\d`));
const chart = (name: string) => screen.findByRole('figure', { name: `Demanda semanal de ${name}` });
const rowsOf = (name: string) => within(screen.getByRole('table', { name })).getAllByRole('row').map((row) => Array.from(row.querySelectorAll('th, td'), (cell) => cell.textContent));
const choose = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const address = () => screen.getByText(/^Dirección: /).textContent;
const asked = (calls: ReadonlyArray<{ method: string; path: string; query: URLSearchParams }>, path: string) =>
  calls.filter((call) => call.method === 'GET' && call.path.endsWith(path)).map(({ query }) => Object.fromEntries(query));
const runReads = (calls: ReadonlyArray<{ method: string; path: string }>) => calls.filter((call) => call.method === 'GET' && call.path.includes('/models/runs/')).length;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('StaffForecast', () => {
  it.each(['recruitment', 'logistics', 'administrator', 'auditor'] as const)('shows the forecast of the real data to %s', async (role) => {
    const { calls } = open(role);

    await ready();
    expect(screen.getByRole('heading', { level: 1, name: 'Pronóstico de demanda' })).toBeDefined();
    expect(asked(calls, '/forecasts')).toEqual([{}]);
    expect((screen.getByRole('radio', { name: 'Datos reales' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText('Estas cifras son de demostración: no describen la red real.')).toBeNull();
  });

  it('tells a role the gateway refuses that it has no permission', async () => {
    open('hospital');

    expect(await screen.findByText('El pronóstico no está disponible')).toBeDefined();
    expect(screen.getByText('Sin permiso. Tu cuenta no tiene permiso para ver estos datos.')).toBeDefined();
    expect(screen.queryByRole('figure')).toBeNull();
  });

  it('says it is loading, then the version in force and when it was trained', async () => {
    open();

    expect(screen.getByRole('status').textContent).toContain('Cargando el pronóstico…');
    await ready();
    expect(screen.getByRole('link', { name: 'Volver al tablero' }).getAttribute('href')).toBe('/staff/analytics');
  });

  describe('a series', () => {
    it('opens on the first one and lets another be chosen, kept in the address', async () => {
      open();
      await ready();

      expect(screen.getByRole('heading', { level: 2, name: seriesName('O_NEG', 'RBC') })).toBeDefined();
      expect(within(screen.getByLabelText('Tipo y componente')).getAllByRole('option').map((option) => option.textContent)).toEqual([seriesName('O_NEG', 'RBC'), O_POS, seriesName('A_POS', 'PLATELETS')]);

      choose('Tipo y componente', 'O_POS.RBC');

      expect(await screen.findByRole('heading', { level: 2, name: O_POS })).toBeDefined();
      expect(address()).toBe(`Dirección: ${PATH}?serie=O_POS.RBC`);
    });

    it('draws the history and then the forecast with its interval, and says both in words', async () => {
      open('logistics', {}, `${PATH}?serie=O_POS.RBC`);
      await ready();
      const figure = await chart(O_POS);

      expect(within(figure).getByText(`Historia de 6 semanas y pronóstico de 4. La próxima, la del ${formatLocalDate('2027-01-18')}: 9,5 unidades, entre 5 y 14.`)).toBeDefined();
      // The stroke tells the forecast apart, and a key names each stroke.
      expect(figure.querySelectorAll('.chart__line--forecast')).toHaveLength(1);
      expect(figure.querySelectorAll('.chart__interval')).toHaveLength(1);
      expect(within(figure).getByText('Línea de trazos: pronóstico')).toBeDefined();
      const rows = rowsOf(`Demanda semanal de ${O_POS}`);
      expect(rows).toHaveLength(11);
      expect(rows[6].slice(1)).toEqual(['10', 'Real', '']);
      expect(rows[7].slice(1)).toEqual(['9,5', 'Pronóstico', 'Entre 5 y 14']);
    });

    it('leaves a gap, never a line, between a history that ended earlier and the forecast', async () => {
      const [first, second] = FORECASTS_REAL.items;
      const older = { ...FORECASTS_REAL, items: [first, { ...second, history: second.history!.slice(0, 4) }] };
      open('logistics', { intercept: ({ path }) => (path.endsWith('/forecasts') ? Response.json(older) : undefined) }, `${PATH}?serie=O_POS.RBC`);
      await ready();
      const figure = await chart(O_POS);

      const rows = rowsOf(`Demanda semanal de ${O_POS}`);
      expect(rows.slice(5, 7).map((row) => row.slice(1))).toEqual([['Sin datos', 'Real', ''], ['Sin datos', 'Real', '']]);
      // The dashes start at the first week of the forecast: they are not joined to the last real week.
      expect(figure.querySelector('.chart__line--forecast')?.getAttribute('d')?.match(/[ML]/g)).toHaveLength(4);
    });

    it('says the method, and that a short history only allows the moving average', async () => {
      open('logistics', {}, `${PATH}?serie=O_POS.RBC`);
      await ready();

      expect(screen.getByText('Método: Promedio móvil')).toBeDefined();
      expect(screen.getByText('Poca historia: 6 semanas. Con menos de 12 solo se puede usar el promedio móvil.')).toBeDefined();
      expect(await chart(O_POS)).toBeDefined();
    });

    it('explains that there are not enough data, and draws no empty chart', async () => {
      open('logistics', {}, `${PATH}?serie=A_POS.PLATELETS`);
      await ready();

      expect(screen.getByText('Datos insuficientes: hay 2 semanas de historia y se necesitan al menos 4 para pronosticar.')).toBeDefined();
      expect(screen.queryByRole('figure')).toBeNull();
      expect(screen.queryByText('Cargando el gráfico…')).toBeNull();
      expect(screen.queryByRole('table', { name: 'Error del pronóstico' })).toBeNull();
    });

    it('ignores a series the address names and the answer does not have', async () => {
      open('logistics', {}, `${PATH}?serie=B_NEG.RBC`);
      await ready();

      expect(screen.getByRole('heading', { level: 2, name: seriesName('O_NEG', 'RBC') })).toBeDefined();
    });
  });

  describe('the errors of the forecast', () => {
    it('gives MAPE and WAPE of the method beside the moving average, and explains each acronym', async () => {
      open('logistics', {}, `${DEMO}&serie=O_POS.RBC`);
      await ready(3);

      expect(rowsOf('Error del pronóstico')).toEqual([
        ['Medida', 'Holt-Winters (nivel, tendencia y época del año)', 'Promedio móvil'],
        ['MAPE', '14 %', '23 %'],
        ['WAPE', '13 %', '21 %'],
      ]);
      expect(screen.getByText(METRIC_HELP.mape)).toBeDefined();
      expect(screen.getByText(METRIC_HELP.wape)).toBeDefined();
      expect(screen.getByText('Las dos columnas se midieron sobre las mismas semanas de prueba.')).toBeDefined();
    });

    it('claims nothing for the method in force when the moving average did better over the test weeks', async () => {
      // The method is chosen over the 8 weeks before the 8 that measure it, so it may lose to the moving average.
      const worse = { mape: 0.47, wape: 0.25, baseline: { wape: 0.2, mape: 0.44, mapeSkippedWeeks: 0 } };
      const items = FORECASTS_DEMO.items.map((item) => (item.method === 'HOLT' ? { ...item, ...worse } : item));
      open('logistics', { intercept: ({ path }) => (path.endsWith('/forecasts') ? Response.json({ ...FORECASTS_DEMO, items }) : undefined) }, `${DEMO}&serie=A_POS.RBC`);
      await ready(3);

      expect(rowsOf('Error del pronóstico')).toEqual([
        ['Medida', 'Holt (nivel y tendencia)', 'Promedio móvil'],
        ['MAPE', '47 %', '44 %'],
        ['WAPE', '25 %', '20 %'],
      ]);
      const card = screen.getByRole('heading', { level: 2, name: seriesName('A_POS', 'RBC') }).closest('section')!;
      expect(card.textContent).not.toMatch(/mejor|menor|más precis|supera|gana|acierta más/i);
    });

    it('has one column when the method in force is the moving average itself', async () => {
      open('logistics', {}, `${PATH}?serie=O_POS.RBC`);
      await ready();

      expect(rowsOf('Error del pronóstico')).toEqual([['Medida', 'Promedio móvil'], ['MAPE', '21 %'], ['WAPE', '19 %']]);
      expect(screen.getByText('El método vigente ya es el promedio móvil: no hay otro con el que compararlo.')).toBeDefined();
      expect(screen.getByText('Se dejó fuera 1 semana con demanda cero.')).toBeDefined();
    });

    it('says why there is no MAPE when every week of the test had no demand', async () => {
      open();
      await ready();

      expect(rowsOf('Error del pronóstico').slice(1)).toEqual([['MAPE', 'Sin datos'], ['WAPE', 'Sin datos']]);
      expect(screen.getByText('No se pudo calcular: las 4 semanas de la prueba tuvieron demanda cero, y no se puede dividir para cero.')).toBeDefined();
    });

    it('compares nothing when an older service sends no moving average', async () => {
      // Members that are undefined are not sent.
      const items = FORECASTS_DEMO.items.map((item) => ({ ...item, baseline: undefined, history: undefined }));
      open('logistics', { intercept: ({ path }) => (path.endsWith('/forecasts') ? Response.json({ ...FORECASTS_DEMO, items }) : undefined) }, DEMO);
      await ready(3);

      expect(rowsOf('Error del pronóstico')[0]).toEqual(['Medida', 'Holt-Winters (nivel, tendencia y época del año)']);
      // Without a history the forecast is still drawn.
      const figure = await chart(O_POS);
      expect(within(figure).getByText(/^Sin historia; pronóstico de 4 semanas\./)).toBeDefined();
    });
  });

  describe('the dataset', () => {
    it('shows the fictitious data only when asked, under a notice that stays on the whole screen', async () => {
      const { calls } = open();
      await ready();

      fireEvent.click(screen.getByRole('radio', { name: 'Datos ficticios' }));

      await ready(3);
      expect(address()).toBe(`Dirección: ${DEMO}`);
      expect(asked(calls, '/forecasts')).toEqual([{}, { dataset: 'DEMO' }]);
      const notice = screen.getByText('Estas cifras son de demostración: no describen la red real.').closest('.an-demo');
      expect(notice).not.toBeNull();
      expect(within(notice as HTMLElement).getByText('Datos ficticios')).toBeDefined();
      expect(screen.getByRole('heading', { level: 2, name: O_POS })).toBeDefined();
    });

    it('goes back to the real data, and the notice goes away', async () => {
      open('auditor', {}, `${DEMO}&serie=A_POS.RBC`);
      await ready(3);

      fireEvent.click(screen.getByRole('radio', { name: 'Datos reales' }));

      await ready(2);
      // The series of one dataset is not carried to the other.
      expect(address()).toBe(`Dirección: ${PATH}`);
      expect(screen.queryByText('Estas cifras son de demostración: no describen la red real.')).toBeNull();
    });
  });

  it('says that no model was trained yet, with nothing to draw', async () => {
    open('auditor', { empty: true });

    expect(await screen.findByText('Todavía no se ha entrenado ningún modelo.')).toBeDefined();
    expect(screen.getByText('Datos insuficientes: todavía no hay historia y se necesitan al menos 4 semanas para pronosticar.')).toBeDefined();
    expect(await screen.findByText('Todavía no hay versiones.')).toBeDefined();
    expect(screen.queryByRole('figure')).toBeNull();
  });

  describe('the versions', () => {
    it('lists them, the newest first, with their status and their errors', async () => {
      open('auditor', {}, DEMO);
      await ready(3);
      await screen.findByRole('table', { name: 'Versiones del modelo' });

      const rows = rowsOf('Versiones del modelo');
      expect(screen.getByText('Una versión nueva solo reemplaza a la vigente si su error (WAPE) es menor sobre las mismas semanas o si pronostica una serie que la vigente no puede.')).toBeDefined();
      expect(rows[0]).toEqual(['Versión', 'Estado', 'Entrenada', 'WAPE', 'MAPE']);
      expect(rows.slice(1).map(([version, status]) => `${version} ${status}`)).toEqual(MODELS_DEMO.items.map(({ version, status }) => `${version} ${{ CURRENT: 'Vigente', REPLACED: 'Reemplazada', REJECTED: 'Rechazada' }[status]}`));
    });

    it('fail alone: the forecast stays', async () => {
      open('auditor', { intercept: ({ path }) => (path.endsWith('/models') ? UNAVAILABLE() : undefined) });

      expect(await screen.findByText('No pudimos cargar las versiones', undefined, AFTER_THE_REPEAT)).toBeDefined();
      expect(screen.getByRole('heading', { level: 2, name: seriesName('O_NEG', 'RBC') })).toBeDefined();
    });
  });

  describe('when the forecast cannot be read', () => {
    it('503: says so, draws nothing and reads again on «Reintentar»', async () => {
      let down = true;
      open('logistics', { intercept: () => (down ? UNAVAILABLE() : undefined) });

      expect(await screen.findByText('El pronóstico no está disponible', undefined, AFTER_THE_REPEAT)).toBeDefined();
      expect(screen.queryByRole('heading', { level: 2 })).toBeNull();

      down = false;
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
      await ready();
    });

    it('401: offers to sign in again and comes back with the same address', async () => {
      const { auth } = open('logistics', { intercept: () => gateway(401) }, DEMO);

      expect(await screen.findByText('Tu sesión expiró. Vuelve a ingresar para continuar.')).toBeDefined();
      fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));
      expect(auth.login).toHaveBeenCalledWith(DEMO);
    });

    it('429: waits what the gateway says before offering «Reintentar»', async () => {
      open('logistics', { intercept: () => gateway(429, { 'Retry-After': '30' }) });

      expect(await screen.findByText('Podrás reintentar en 30 s.', undefined, AFTER_THE_REPEAT)).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    });

    it('an error the contract does not name gets the generic words', async () => {
      open('logistics', { intercept: () => problem(UNKNOWN) });

      expect(await screen.findByText('El pronóstico no está disponible')).toBeDefined();
      expect(screen.getByText('No se pudo completar la acción. Inténtalo de nuevo más tarde.')).toBeDefined();
      expect(screen.queryByText(/Texto nuevo|Ya hay uno/)).toBeNull();
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    });
  });

  describe('training', () => {
    const train = () => screen.findByRole('button', { name: 'Entrenar el modelo' });
    const confirm = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Entrenar' }));
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    /** Opens as the administrator on the fictitious data and asks for a training. */
    async function ask(serve: Partial<ServeAnalytics> = {}) {
      const view = open('administrator', serve, DEMO);
      await ready(3);
      fireEvent.click(await train());
      return view;
    }

    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });

    it.each(['recruitment', 'logistics', 'auditor'] as const)('is not offered to %s', async (role) => {
      open(role, {}, DEMO);
      await ready(3);
      await wait(100);

      expect(screen.queryByRole('button', { name: 'Entrenar el modelo' })).toBeNull();
    });

    it('asks first, saying which data: nothing is sent before «Entrenar», and nothing after «Cancelar»', async () => {
      const { writes } = await ask();
      const dialog = screen.getByRole('dialog', { name: 'Entrenar el modelo' });

      expect(within(dialog).getByText('Se entrenará una versión nueva con los datos ficticios. Solo reemplazará a la vigente si su error es menor o si pronostica una serie que la vigente no puede.')).toBeDefined();
      expect(writes()).toEqual([]);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

      expect(screen.queryByRole('dialog')).toBeNull();
      await wait(5000);
      expect(writes()).toEqual([]);
    });

    it('names the real data when those are the ones on screen', async () => {
      open('administrator');
      await ready();
      fireEvent.click(await train());

      expect(screen.getByText('Se entrenará una versión nueva con los datos reales. Solo reemplazará a la vigente si su error es menor o si pronostica una serie que la vigente no puede.')).toBeDefined();
    });

    it('sends one training with its Idempotency-Key, however many times the button is pressed', async () => {
      const { writes } = await ask();
      const button = within(screen.getByRole('dialog')).getByRole('button', { name: 'Entrenar' });

      fireEvent.click(button);
      fireEvent.click(button);

      expect(await screen.findByText('En cola')).toBeDefined();
      expect(writes()).toHaveLength(1);
      expect(writes()[0]).toMatchObject({ method: 'POST', path: '/api/v1/analytics/models/train', body: { dataset: 'DEMO' } });
      expect(writes()[0].idempotencyKey).toMatch(/^[A-Za-z0-9._:-]{8,64}$/);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('follows the run with a wait that grows, says the outcome and reads the forecast again', async () => {
      const { calls } = await ask();
      confirm();
      await screen.findByText('En cola');
      expect(screen.getByText('El entrenamiento espera su turno: solo corre uno a la vez.')).toBeDefined();

      // 1 s, then 2 s, then 4 s. The checks leave room: the clock of the test also moves with the real one.
      await wait(500);
      expect(runReads(calls)).toBe(0);
      await wait(700);
      expect(runReads(calls)).toBe(1);
      await wait(1300);
      expect(runReads(calls)).toBe(1);
      await wait(1000);
      expect(runReads(calls)).toBe(2);
      expect(await screen.findByText('Entrenando…')).toBeDefined();
      await wait(2800);
      expect(runReads(calls)).toBe(2);
      await wait(1500);
      expect(runReads(calls)).toBe(3);

      expect(await screen.findByText('La versión 5 reemplazó a la anterior.')).toBeDefined();
      expect(screen.getByText('Su error (WAPE) fue menor sobre las mismas semanas, o pronostica una serie que la anterior no podía.')).toBeDefined();
      await ready(5);
      // It ended: nothing reads it again.
      await wait(60_000);
      expect(runReads(calls)).toBe(3);
    });

    it.each([
      ['KEPT_CURRENT', 'La versión 5 no reemplazó a la vigente.', 'Su error (WAPE) no fue menor sobre las mismas semanas. Quedó guardada como rechazada.'],
      ['NO_DATA', 'No se creó ninguna versión.', 'Ninguna serie tiene todavía 4 semanas de historia.'],
      ['FAILED', 'El entrenamiento falló.', 'La base de datos analítica no respondió. El pronóstico vigente no cambió.'],
    ] as const)('says how a run that ends as %s ended, and why', async (outcome, title, detail) => {
      await ask({ outcome, runReads: 0 });
      confirm();
      await screen.findByText('En cola');

      await wait(1200);

      expect(await screen.findByText(title)).toBeDefined();
      expect(screen.getByText(detail)).toBeDefined();
    });

    it('says a failure it does not know without the code that came', async () => {
      const failed = { id: '4c5d6e7f-8a9b-4c0d-9e1f-2a3b4c5d6e7f', dataset: 'DEMO', trigger: 'MANUAL', status: 'FAILED', requestedAt: '2027-01-11T15:00:00Z', errorCode: 'OUT_OF_MEMORY' };
      await ask({ runReads: 0, intercept: ({ path }) => (path.includes('/models/runs/') ? Response.json(failed) : undefined) });
      confirm();
      await screen.findByText('En cola');

      await wait(1200);

      expect(await screen.findByText('El entrenamiento falló.')).toBeDefined();
      expect(screen.getByText('El pronóstico vigente no cambió.')).toBeDefined();
      expect(screen.queryByText(/OUT_OF_MEMORY/)).toBeNull();
    });

    it('stops following the run when the screen is left', async () => {
      const { calls, view } = await ask();
      confirm();
      await screen.findByText('En cola');

      view.unmount();
      await wait(60_000);

      expect(runReads(calls)).toBe(0);
    });

    it('503 on asking: says so, and asking again sends the same key', async () => {
      let down = true;
      const { writes } = await ask({ intercept: ({ method }) => (method === 'POST' && down ? UNAVAILABLE() : undefined) });
      confirm();

      expect(await screen.findByText('Los indicadores no están disponibles.')).toBeDefined();
      down = false;
      fireEvent.click(await train());
      confirm();

      expect(await screen.findByText('En cola')).toBeDefined();
      expect(writes()).toHaveLength(2);
      expect(writes()[1].idempotencyKey).toBe(writes()[0].idempotencyKey);
    });

    it('uses a new key for a new training, once the one before was accepted', async () => {
      const { writes } = await ask({ runReads: 0 });
      confirm();
      await screen.findByText('En cola');
      await wait(1200);
      await screen.findByText('La versión 5 reemplazó a la anterior.');

      fireEvent.click(await train());
      confirm();

      await waitFor(() => expect(writes()).toHaveLength(2));
      expect(writes()[1].idempotencyKey).not.toBe(writes()[0].idempotencyKey);
    });

    it.each([
      [() => gateway(401), 'Tu sesión expiró.'],
      [() => gateway(403), 'Sin permiso'],
      [() => gateway(429, { 'Retry-After': '30' }), 'Demasiadas solicitudes en poco tiempo.'],
      [() => problem(ANALYTICS_PROBLEMS.keyReused), 'No pudimos enviar la solicitud.'],
      [() => problem(UNKNOWN), 'No se pudo completar la acción.'],
    ])('says why a training was not taken (%#)', async (answer, title) => {
      await ask({ intercept: ({ method }) => (method === 'POST' ? answer() : undefined) });
      confirm();

      expect(await screen.findByText(title)).toBeDefined();
      expect(screen.queryByText('En cola')).toBeNull();
      expect(screen.queryByText(/Ya hay uno/)).toBeNull();
    });

    it('says when the run cannot be read, and goes on from «Reintentar»', async () => {
      let down = true;
      const { calls } = await ask({ runReads: 0, intercept: ({ path }) => (path.includes('/models/runs/') && down ? UNAVAILABLE() : undefined) });
      confirm();
      await screen.findByText('En cola');

      await wait(1200);
      expect(await screen.findByText('No pudimos consultar el entrenamiento')).toBeDefined();
      // It does not hammer a service that is down.
      await wait(60_000);
      expect(runReads(calls)).toBe(1);

      down = false;
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
      await wait(1200);

      expect(await screen.findByText('La versión 5 reemplazó a la anterior.')).toBeDefined();
    });
  });
});
