import { formatLocalDate, type Role } from '@yawar/shared';
import { dataSinceText, seriesName, updatedAtText } from '@yawar/shared/analyticsView';
import { POINT_FIXED } from '@yawar/shared/testing';
import { ANALYTICS_POINT, ANALYTICS_PROBLEMS, DASHBOARD } from '@yawar/shared/testing/analytics';
import { createAnalyticsBackend, type ServeAnalytics } from '@yawar/shared/testing/analyticsBackend';
import { gateway, problem } from '@yawar/shared/testing/inventoryBackend';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pointCatalog } from './campaigns/campaignsHarness';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffAnalytics } from './StaffAnalytics';

const PATH = '/staff/analytics';
/** A read that fails without a Retry-After is repeated once, a second later: its error takes that long to show. */
const AFTER_THE_REPEAT = { timeout: 4000 };
const UNAVAILABLE = () => problem(ANALYTICS_PROBLEMS.unavailable, { 'Retry-After': '0' });

function open(role: Role = 'logistics', serve: Partial<ServeAnalytics> = {}, entry = PATH) {
  const points = pointCatalog([{ ...POINT_FIXED, id: ANALYTICS_POINT }]);
  const backend = createAnalyticsBackend({ roles: [role], next: points.next, ...serve });
  return { ...backend, ...renderScreens([{ path: PATH, element: <StaffAnalytics /> }], entry, backend.fetch, [role]) };
}
const ready = () => screen.findByText('Del 13 de diciembre de 2026 al 11 de enero de 2027', { selector: '[role="status"] *' });
const tile = (name: string) => screen.getByText(name, { selector: 'dt' }).nextElementSibling?.textContent;
const figures = () => screen.queryAllByRole('definition').map((value) => value.textContent);
const rowsOf = (name: string) => within(screen.getByRole('table', { name })).getAllByRole('row').slice(1).map((row) => Array.from(row.querySelectorAll('th, td'), (cell) => cell.textContent));
const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const apply = () => fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
const address = () => screen.getByText(/^Dirección: /).textContent;
const asked = (calls: ReadonlyArray<{ path: string; query: URLSearchParams }>, path: string) => calls.filter((call) => call.path.endsWith(path)).map(({ query }) => Object.fromEntries(query));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('StaffAnalytics', () => {
  it.each(['logistics', 'administrator', 'auditor'] as const)('shows the indicators and the units at risk to %s', async (role) => {
    const { log } = open(role);

    await ready();
    expect(screen.getByRole('heading', { level: 1, name: 'Tablero de indicadores' })).toBeDefined();
    expect(tile('Donaciones registradas')).toBe('37');
    expect(await screen.findByRole('table', { name: 'Unidades en riesgo de caducar' })).toBeDefined();
    expect(log().sort()).toEqual(['GET /dashboard', 'GET /expiry-risk']);
  });

  it('links the forecast of the demand and the reports', async () => {
    open('recruitment');
    await ready();

    expect(screen.getByRole('link', { name: 'Ver el pronóstico de demanda' }).getAttribute('href')).toBe('/staff/analytics/forecast');
    expect(screen.getByRole('link', { name: 'Descargar un reporte' }).getAttribute('href')).toBe('/staff/analytics/reports');
  });

  it('shows the indicators to recruitment without the units at risk, which are not even asked for', async () => {
    const { log } = open('recruitment');

    await ready();
    expect(tile('Donaciones registradas')).toBe('37');
    expect(screen.queryByText('Unidades en riesgo de caducar')).toBeNull();
    expect(log()).toEqual(['GET /dashboard']);
  });

  it('tells a role the gateway refuses that it has no permission, and shows no figure', async () => {
    open('hospital');

    expect(await screen.findByText('El tablero no está disponible')).toBeDefined();
    expect(screen.getByText('Sin permiso. Tu cuenta no tiene permiso para ver estos datos.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    expect(figures()).toEqual([]);
  });

  it('says it is loading, then the period, when the data were updated and since when there are data', async () => {
    open();

    expect(screen.getByRole('status').textContent).toContain('Cargando los indicadores…');
    await ready();
    expect(screen.getByText(updatedAtText(DASHBOARD.updatedAt))).toBeDefined();
    expect(screen.getByText(dataSinceText(DASHBOARD.dataSince))).toBeDefined();
    expect(dataSinceText(DASHBOARD.dataSince)).toMatch(/^Datos desde el \d/);
    // A unit that has not moved since then is not in the stock table: the screen says so, instead of showing it as none.
    expect(screen.getByText('Solo se cuentan las unidades con movimientos desde el 1 de diciembre de 2026. De las anteriores no hay datos, lo que no quiere decir que no existan.')).toBeDefined();
  });

  it('gives every indicator of the period in words and numbers', async () => {
    open();
    await ready();

    expect(tile('Tasa de caducidad')).toBe('7,5 %');
    expect(screen.getByText('3 de las 40 unidades que salieron del stock habían caducado.')).toBeDefined();
    expect([tile('Solicitudes de hospitales'), tile('Unidades solicitadas'), tile('Entregas')]).toEqual(['21', '48', '17']);
    expect([tile('Tiempo hasta la entrega (mediana)'), tile('Tiempo hasta la entrega (9 de cada 10)')]).toEqual(['5,5 h', '20 h']);
    expect([tile('Alertas de stock crítico'), tile('Excursiones de temperatura')]).toEqual(['4', '1']);
    expect([tile('Campañas lanzadas'), tile('Campañas cerradas')]).toEqual(['2', '1']);
    // A total published as «fewer than 5» was added as zero: the sums are a lower bound, and say so.
    expect([tile('Personas invitadas'), tile('Citas por campañas'), tile('Donaciones por campañas')]).toEqual(['Al menos 100', 'Al menos 12', 'Al menos 0']);
    expect(screen.getByText('Algún total se publicó como «menos de 5», así que estas sumas son un mínimo.')).toBeDefined();
  });

  it('draws the donations and the demand per week, each with its summary and its table', async () => {
    open();
    await ready();

    // The chart is a chunk of its own: it arrives after the figures.
    const donations = await screen.findByRole('figure', { name: 'Donaciones por semana' });
    const demand = await screen.findByRole('figure', { name: 'Unidades solicitadas por semana' });
    expect(within(donations).getByText(/^6 semanas, 37 donaciones en total\./)).toBeDefined();
    expect(within(demand).getByText(/^6 semanas, 48 unidades en total\./)).toBeDefined();
    expect(rowsOf('Donaciones por semana').map(([, value]) => value)).toEqual(['4', '8', '0', '7', '9', '9']);
    expect(rowsOf('Unidades solicitadas por semana').map(([, value]) => value)).toEqual(['6', '10', '0', '9', '13', '10']);
  });

  it('lists the stock by blood type and component, and sends to the inventory to operate with it', async () => {
    open();
    await ready();

    expect(rowsOf('Existencias por tipo y componente').slice(0, 2)).toEqual([[seriesName('O_NEG', 'RBC'), '4', '1'], [seriesName('O_POS', 'RBC'), '31', '6']]);
    expect(rowsOf('Existencias por tipo y componente')).toHaveLength(6);
    expect(screen.getByText('2 unidades con datos incompletos no están en esta tabla.')).toBeDefined();
    expect(screen.getByText(/El stock con el que se opera es el del inventario\./)).toBeDefined();
    expect(screen.getByRole('link', { name: 'Ver las existencias en el inventario' }).getAttribute('href')).toBe('/staff/inventory');
  });

  it('gives recruitment, which has no inventory, the sentence without the link', async () => {
    open('recruitment');
    await ready();

    expect(screen.getByText(/El stock con el que se opera es el del inventario\./)).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Ver las existencias en el inventario' })).toBeNull();
  });

  it('says «Sin datos», never a zero, while the service has heard nothing', async () => {
    open('logistics', { empty: true });

    await ready();
    expect(screen.getByText('Todavía no hay datos')).toBeDefined();
    expect(screen.getByText('Sin actualizaciones todavía')).toBeDefined();
    expect(figures()).toHaveLength(14);
    expect(new Set(figures())).toEqual(new Set(['Sin datos']));
    // No chart, and none on its way.
    expect(screen.queryByRole('figure')).toBeNull();
    expect(screen.queryByText('Cargando el gráfico…')).toBeNull();
    expect(screen.queryByRole('table', { name: 'Existencias por tipo y componente' })).toBeNull();
    expect(await screen.findByText('No hay unidades disponibles, así que ninguna está en riesgo.')).toBeDefined();
  });

  it('says «Sin datos» for a rate and for times that cannot be computed, beside real zeros', async () => {
    const quiet = { ...DASHBOARD, expiry: { expired: 0, ended: 0, rate: null }, demand: { ...DASHBOARD.demand, delivered: 0, medianHoursToDelivery: null, p90HoursToDelivery: null } };
    open('recruitment', { intercept: ({ path }) => (path.endsWith('/dashboard') ? Response.json(quiet) : undefined) });
    await ready();

    expect([tile('Tasa de caducidad'), tile('Tiempo hasta la entrega (mediana)'), tile('Tiempo hasta la entrega (9 de cada 10)')]).toEqual(['Sin datos', 'Sin datos', 'Sin datos']);
    expect(screen.getByText('Ninguna unidad salió del stock en este período.')).toBeDefined();
    expect(tile('Entregas')).toBe('0');
  });

  describe('the units at risk of expiring', () => {
    it('says how many, and for each type and component its first expiry and the demand it was compared with', async () => {
      open();
      await screen.findByRole('table', { name: 'Unidades en riesgo de caducar' });

      expect(screen.getByText('5 unidades disponibles caducarían antes de usarse, según la demanda prevista.')).toBeDefined();
      expect(rowsOf('Unidades en riesgo de caducar')).toEqual([
        [seriesName('AB_POS', 'PLATELETS'), '5', '3', formatLocalDate('2027-01-13'), '2,4'],
        [seriesName('A_POS', 'WHOLE_BLOOD'), '3', '2', formatLocalDate('2027-01-15'), 'Sin pronóstico'],
        [seriesName('O_POS', 'RBC'), '31', '0', formatLocalDate('2027-01-30'), '9,5'],
      ]);
    });

    it('fails alone: the indicators stay', async () => {
      open('auditor', { intercept: ({ path }) => (path.endsWith('/expiry-risk') ? UNAVAILABLE() : undefined) });

      expect(await screen.findByText('No pudimos cargar las unidades en riesgo', undefined, AFTER_THE_REPEAT)).toBeDefined();
      expect(tile('Donaciones registradas')).toBe('37');
    });
  });

  describe('the filters', () => {
    it('asks for the period and the point of the address', async () => {
      const { calls } = open('logistics', {}, `${PATH}?desde=2026-12-07&hasta=2026-12-20&punto=${ANALYTICS_POINT}`);

      await screen.findByText('Del 7 de diciembre de 2026 al 20 de diciembre de 2026', { selector: '[role="status"] *' });
      expect(asked(calls, '/dashboard')).toEqual([{ from: '2026-12-07', to: '2026-12-20', pointId: ANALYTICS_POINT }]);
      expect((screen.getByLabelText('Desde') as HTMLInputElement).value).toBe('2026-12-07');
      expect((screen.getByLabelText('Hasta') as HTMLInputElement).value).toBe('2026-12-20');
      expect((screen.getByLabelText('Punto') as HTMLSelectElement).value).toBe(ANALYTICS_POINT);
      // With a point, some figures are still the network's: the screen says which.
      expect(screen.getByText(/La demanda, las excursiones y las campañas son de toda la red\./)).toBeDefined();
      await screen.findByRole('figure', { name: 'Donaciones por semana' });
      expect(rowsOf('Donaciones por semana').map(([, value]) => value)).toEqual(['2', '4']);
    });

    it('keeps the point it is given in the address, and asks again', async () => {
      const { calls } = open();
      await ready();
      await within(screen.getByLabelText('Punto')).findByRole('option', { name: POINT_FIXED.name });

      set('Punto', ANALYTICS_POINT);

      await waitFor(() => expect(address()).toBe(`Dirección: ${PATH}?punto=${ANALYTICS_POINT}`));
      await waitFor(() => expect(asked(calls, '/dashboard')).toEqual([{}, { pointId: ANALYTICS_POINT }]));
      expect(screen.queryByText(/son de toda la red/)).not.toBeNull();
    });

    it('keeps the period it is given in the address, and asks again', async () => {
      const { calls } = open();
      await ready();

      set('Desde', '2026-12-07');
      set('Hasta', '2026-12-20');
      apply();

      await waitFor(() => expect(address()).toBe(`Dirección: ${PATH}?desde=2026-12-07&hasta=2026-12-20`));
      await waitFor(() => expect(asked(calls, '/dashboard')).toEqual([{}, { from: '2026-12-07', to: '2026-12-20' }]));
    });

    it.each([
      ['2026-12-20', '2026-12-07', 'La fecha inicial no puede ser posterior a la final.'],
      ['2026-12-07', '2099-01-01', 'El período no puede incluir días que todavía no llegan.'],
      ['2025-01-01', '2026-12-20', 'El período no puede pasar de 366 días.'],
      ['2026-12-07', '', 'Elige las dos fechas.'],
    ])('does not ask for the period %s to %s: it says why', async (from, to, message) => {
      const { calls } = open();
      await ready();

      set('Desde', from);
      set('Hasta', to);
      apply();

      expect(await screen.findByText(message)).toBeDefined();
      expect(address()).toBe(`Dirección: ${PATH}`);
      expect(asked(calls, '/dashboard')).toEqual([{}]);
    });

    it('goes back to the last 30 days when the two dates are emptied', async () => {
      open('logistics', {}, `${PATH}?desde=2026-12-07&hasta=2026-12-20`);
      await screen.findByText('Del 7 de diciembre de 2026 al 20 de diciembre de 2026', { selector: '[role="status"] *' });

      set('Desde', '');
      set('Hasta', '');
      apply();

      await ready();
      expect(address()).toBe(`Dirección: ${PATH}`);
    });

    it('does not send what the address has wrong: it shows the last 30 days and says so', async () => {
      const { calls } = open('logistics', {}, `${PATH}?desde=2026-12-20&hasta=2026-12-07&punto=7`);

      await ready();
      expect(asked(calls, '/dashboard')).toEqual([{}]);
      expect(screen.getByText('El período de la dirección no es válido: se muestran los últimos 30 días.')).toBeDefined();
    });
  });

  describe('when the dashboard cannot be read', () => {
    it('503: says it is unavailable, shows no figure and reads again on «Reintentar»', async () => {
      let down = true;
      open('logistics', { intercept: () => (down ? UNAVAILABLE() : undefined) });

      expect(await screen.findByText('El tablero no está disponible', undefined, AFTER_THE_REPEAT)).toBeDefined();
      expect(screen.getByText('Los indicadores no están disponibles. No pudimos consultarlos. Inténtalo de nuevo en unos segundos.')).toBeDefined();
      expect(figures()).toEqual([]);

      down = false;
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

      await ready();
      expect(tile('Donaciones registradas')).toBe('37');
    });

    it('a refresh that fails takes the figures away: an old figure is never shown as current', async () => {
      let down = false;
      open('recruitment', { intercept: () => (down ? UNAVAILABLE() : undefined) });
      await ready();
      expect(tile('Donaciones registradas')).toBe('37');

      down = true;
      fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));

      expect(await screen.findByText('No pudimos actualizar los indicadores. No mostramos las cifras anteriores porque pueden haber cambiado.', undefined, AFTER_THE_REPEAT)).toBeDefined();
      expect(figures()).toEqual([]);
      expect(screen.queryByRole('figure')).toBeNull();
      expect(screen.queryByText('Cargando el gráfico…')).toBeNull();
      expect(screen.queryByText(/Lo que ves es la última lectura/)).toBeNull();

      down = false;
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
      await waitFor(() => expect(tile('Donaciones registradas')).toBe('37'));
    });

    it('401: offers to sign in again and comes back to this screen', async () => {
      const { auth } = open('logistics', { intercept: () => gateway(401) });

      expect(await screen.findByText('Tu sesión expiró. Vuelve a ingresar para continuar.')).toBeDefined();
      fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));
      expect(auth.login).toHaveBeenCalledWith(PATH);
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    });

    it('404: says it with the generic words, without «Reintentar»', async () => {
      open('logistics', { intercept: () => gateway(404) });

      expect(await screen.findByText('El tablero no está disponible')).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
      expect(figures()).toEqual([]);
    });

    it('429: waits what the gateway says before offering «Reintentar»', async () => {
      open('logistics', { intercept: () => gateway(429, { 'Retry-After': '30' }) });

      expect(await screen.findByText('Podrás reintentar en 30 s.', undefined, AFTER_THE_REPEAT)).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    });

    it('an error the contract does not name gets the generic words, never the ones that came', async () => {
      const unknown = { type: 'https://yawar.ec/problems/training-in-progress', title: 'Ya hay un entrenamiento', detail: 'Texto que este cliente no conoce.', status: 409 };
      open('logistics', { intercept: () => problem(unknown) });

      expect(await screen.findByText('No se pudo completar la acción. Inténtalo de nuevo más tarde.')).toBeDefined();
      expect(screen.queryByText(/Ya hay un entrenamiento|no conoce/)).toBeNull();
    });
  });
});
