import type { Role } from '@yawar/shared';
import { ANALYTICS_NOW, ANALYTICS_PROBLEMS, REPORT_CSV } from '@yawar/shared/testing/analytics';
import { createAnalyticsBackend, type ServeAnalytics } from '@yawar/shared/testing/analyticsBackend';
import { gateway, problem } from '@yawar/shared/testing/inventoryBackend';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffReports } from './StaffReports';

const saveFile = vi.hoisted(() => vi.fn());
vi.mock('./saveFile', () => ({ saveFile }));

const PATH = '/staff/analytics/reports';
const NOTICE = 'El reporte saldrá con cifras de demostración: no describen la red real.';
/** An answer the contract does not describe. */
const UNKNOWN = { type: 'https://yawar.ec/problems/report-too-big', title: 'Muy grande', detail: 'Texto nuevo', status: 409 };

function open(role: Role = 'logistics', serve: Partial<ServeAnalytics> = {}) {
  const backend = createAnalyticsBackend({ roles: [role], ...serve });
  return { ...backend, ...renderScreens([{ path: PATH, element: <StaffReports /> }], PATH, backend.fetch, [role]) };
}
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const set = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
const download = () => screen.getByRole('button', { name: 'Descargar el reporte' }) as HTMLButtonElement;
const reports = (calls: ReadonlyArray<{ path: string; query: URLSearchParams }>) => calls.filter((call) => call.path.endsWith('/reports')).map(({ query }) => query.toString());
/** A download that wrongly started would be over by now, so that none was asked for means something. */
async function nothingAsked(calls: ReadonlyArray<{ path: string; query: URLSearchParams }>) {
  await import('./saveFile');
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(reports(calls)).toEqual([]);
  expect(saveFile).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(ANALYTICS_NOW));
  saveFile.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('StaffReports', () => {
  it.each(['recruitment', 'logistics', 'administrator', 'auditor'] as const)('lets %s download the report of the last 30 days as CSV', async (role) => {
    const { calls } = open(role);

    expect(screen.getByRole('heading', { level: 1, name: 'Reportes de indicadores' })).toBeDefined();
    fireEvent.click(download());

    expect(await screen.findByText('Reporte descargado: yawar-indicadores-2026-12-13-2027-01-11.csv')).toBeDefined();
    expect(reports(calls)).toEqual(['format=csv&from=2026-12-13&to=2027-01-11']);
    expect(saveFile).toHaveBeenCalledTimes(1);
    const [file] = saveFile.mock.calls[0];
    expect(file.fileName).toBe('yawar-indicadores-2026-12-13-2027-01-11.csv');
    expect(await file.blob.text()).toBe(REPORT_CSV);
  });

  it('tells a role the gateway refuses that it has no permission, and hands over no file', async () => {
    open('hospital');

    fireEvent.click(download());

    expect(await screen.findByText('No pudimos generar el reporte')).toBeDefined();
    expect(screen.getByText('Sin permiso. Tu cuenta no tiene permiso para ver estos datos.')).toBeDefined();
    expect(saveFile).not.toHaveBeenCalled();
  });

  it('opens on the last 30 days, the real data and CSV, and asks for nothing by itself', async () => {
    const { calls } = open();

    expect(field('Desde').value).toBe('2026-12-13');
    expect(field('Hasta').value).toBe('2027-01-11');
    expect((screen.getByRole('radio', { name: 'Datos reales' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('radio', { name: 'CSV (hoja de cálculo)' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText(NOTICE)).toBeNull();
    expect(screen.getByRole('link', { name: 'Volver al tablero' }).getAttribute('href')).toBe('/staff/analytics');
    await nothingAsked(calls);
  });

  it('asks for the period, the dataset and the format that were chosen', async () => {
    const { calls } = open('auditor');
    set('Desde', '2026-01-11');
    set('Hasta', '2027-01-11');
    pick('Datos ficticios');
    pick('PDF (para imprimir)');

    expect(screen.getByText(NOTICE)).toBeDefined();
    fireEvent.click(download());

    expect(await screen.findByText('Reporte descargado: yawar-indicadores-2026-01-11-2027-01-11.pdf')).toBeDefined();
    expect(reports(calls)).toEqual(['format=pdf&from=2026-01-11&to=2027-01-11&dataset=DEMO']);
    expect(await saveFile.mock.calls[0][0].blob.text()).toContain('DATOS FICTICIOS');
  });

  it.each([
    ['', '2027-01-11', 'Elige las dos fechas.'],
    ['2027-01-11', '', 'Elige las dos fechas.'],
    ['2027-01-11', '2027-01-10', 'La fecha inicial no puede ser posterior a la final.'],
    ['2027-01-05', '2027-01-12', 'El período no puede incluir días que todavía no llegan.'],
    ['2026-01-10', '2027-01-11', 'El período no puede pasar de 366 días.'],
  ])('asks for nothing from «%s» to «%s»: %s', async (from, to, text) => {
    const { calls } = open();
    set('Desde', from);
    set('Hasta', to);

    fireEvent.click(download());

    expect(await screen.findByText(text)).toBeDefined();
    expect(field('Desde').getAttribute('aria-invalid')).toBe('true');
    await nothingAsked(calls);
  });

  it('forgets the error once the period is corrected', async () => {
    open();
    set('Desde', '2027-01-11');
    set('Hasta', '2027-01-10');
    fireEvent.click(download());
    await screen.findByText('La fecha inicial no puede ser posterior a la final.');

    set('Desde', '2027-01-01');

    expect(screen.queryByText('La fecha inicial no puede ser posterior a la final.')).toBeNull();
    fireEvent.click(download());
    expect(await screen.findByText(/^Reporte descargado: /)).toBeDefined();
  });

  it('asks once however many times the button is pressed, and says it is working', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const { calls } = open('logistics', { intercept: async () => (await held, undefined) });

    fireEvent.click(download());
    fireEvent.click(download());

    await waitFor(() => expect(screen.getByRole('button', { name: /Descargar el reporte|Generando/ }).getAttribute('aria-busy')).toBe('true'));
    release();
    await screen.findByText(/^Reporte descargado: /);
    expect(reports(calls)).toHaveLength(1);
    expect(saveFile).toHaveBeenCalledTimes(1);
  });

  it('stops saying «descargado» once something of the form changes', async () => {
    open();
    fireEvent.click(download());
    await screen.findByText(/^Reporte descargado: /);

    pick('PDF (para imprimir)');

    expect(screen.queryByText(/^Reporte descargado: /)).toBeNull();
  });

  describe('when the report cannot be made', () => {
    it('503: says so and sends the same request again on «Reintentar»', async () => {
      let down = true;
      const { calls } = open('logistics', { intercept: () => (down ? problem(ANALYTICS_PROBLEMS.unavailable, { 'Retry-After': '0' }) : undefined) });
      fireEvent.click(download());

      expect(await screen.findByText('No pudimos generar el reporte')).toBeDefined();
      expect(saveFile).not.toHaveBeenCalled();

      down = false;
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

      expect(await screen.findByText(/^Reporte descargado: /)).toBeDefined();
      expect(screen.queryByText('No pudimos generar el reporte')).toBeNull();
      // A download is not repeated by itself: one request per press.
      expect(reports(calls)).toHaveLength(2);
    });

    it('401: offers to sign in again and comes back to the reports', async () => {
      const { auth } = open('logistics', { intercept: () => gateway(401) });
      fireEvent.click(download());

      expect(await screen.findByText('Tu sesión expiró. Vuelve a ingresar para continuar.')).toBeDefined();
      fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));
      expect(auth.login).toHaveBeenCalledWith(PATH);
    });

    it('429: waits what the gateway says before offering «Reintentar»', async () => {
      open('logistics', { intercept: () => gateway(429, { 'Retry-After': '30' }) });
      fireEvent.click(download());

      expect(await screen.findByText('Podrás reintentar en 30 s.')).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    });

    it.each([
      // The client says a reversed period in the words its own form uses.
      ['rangeInverted', 'La fecha inicial no puede ser posterior a la final.'],
      ['tooLong', 'El período no puede pasar de 366 días.'],
    ] as const)('400 %s: says what the service says about the period', async (name, detail) => {
      open('logistics', { intercept: () => problem(ANALYTICS_PROBLEMS[name]) });
      fireEvent.click(download());

      expect(await screen.findByText('No pudimos generar el reporte')).toBeDefined();
      expect(screen.getByText(new RegExp(detail.replace('.', '\\.')))).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    });

    it('404 and an error the contract does not name get the generic words', async () => {
      open('logistics', { intercept: () => problem(UNKNOWN) });
      fireEvent.click(download());

      expect(await screen.findByText('No se pudo completar la acción. Inténtalo de nuevo más tarde.')).toBeDefined();
      expect(screen.queryByText(/Texto nuevo|Muy grande/)).toBeNull();
    });

    it('says when the file arrived and could not be handed over', async () => {
      saveFile.mockRejectedValueOnce(new Error('disk full'));
      open();
      fireEvent.click(download());

      // The request was fine: the words are about this device, not about the service or the application.
      expect(await screen.findByText('No pudimos guardar el reporte')).toBeDefined();
      expect(screen.getByText('El archivo llegó, pero este dispositivo no lo pudo guardar. Inténtalo de nuevo.')).toBeDefined();
      expect(screen.queryByText('No pudimos generar el reporte')).toBeNull();
      expect(screen.queryByText(/disk full/)).toBeNull();
      expect(screen.queryByText(/^Reporte descargado: /)).toBeNull();
    });
  });
});
