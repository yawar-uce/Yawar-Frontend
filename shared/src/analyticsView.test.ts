import { describe, expect, it } from 'vitest';
import { DATASETS, FORECAST_METHODS, MODEL_STATUSES, type Forecast, type TrainingRun } from './analytics';
import { weekSeries } from './analyticsSeries';
import { forecastNote, isRunOver, mapeText, methodText, METRIC_HELP, modelStatusText, runPollDelayMs, runText } from './analyticsForecastView';
import { defaultPeriod, periodError, periodErrorText, periodText } from './analyticsPeriod';
import { campaignSumText, countText, dataSinceText, datasetText, hoursText, NO_DATA, percentText, seriesName, seriesSummaryText, unitsNumberText, updatedAtText, weekShortText, weekText } from './analyticsView';
import { ANALYTICS_NOW, DASHBOARD, DASHBOARD_EMPTY, FORECASTS_DEMO, FORECASTS_REAL, FORECASTS_UNTRAINED, RUNS } from './testing/analyticsFixtures';

describe('a figure in words', () => {
  it('says «Sin datos» for what is not known, never 0', () => {
    expect(NO_DATA).toBe('Sin datos');
    for (const unknown of [null, undefined, Number.NaN]) {
      expect(countText(unknown)).toBe(NO_DATA);
      expect(percentText(unknown)).toBe(NO_DATA);
      expect(hoursText(unknown)).toBe(NO_DATA);
    }
  });

  it('writes a real zero as a zero', () => {
    expect(countText(0)).toBe('0');
    expect(percentText(0)).toBe('0 %');
    expect(hoursText(0)).toBe('0 h');
  });

  it('writes counts, fractions as percentages and hours the Spanish way', () => {
    expect(countText(37)).toBe('37');
    expect(countText(12345)).toBe('12.345');
    expect(percentText(0.075)).toBe('7,5 %');
    expect(percentText(0.14)).toBe('14 %');
    expect(percentText(9 / 380)).toBe('2,4 %');
    expect(percentText(1)).toBe('100 %');
    expect(hoursText(5.5)).toBe('5,5 h');
    expect(hoursText(20)).toBe('20 h');
    expect(unitsNumberText(41.2)).toBe('41,2');
    expect(unitsNumberText(9.5)).toBe('9,5');
    expect(unitsNumberText(13)).toBe('13');
  });

  it('says that a sum with masked totals is a lower bound', () => {
    expect(campaignSumText(100, DASHBOARD.campaigns.masked)).toBe('Al menos 100');
    expect(campaignSumText(0, true)).toBe('Al menos 0');
    expect(campaignSumText(12, false)).toBe('12');
  });
});

describe('what a read says about itself', () => {
  it('names the dataset, and the series', () => {
    expect(DATASETS.map(datasetText)).toEqual(['Datos reales', 'Datos ficticios']);
    expect(seriesName('O_POS', 'RBC')).toBe('O+ · Glóbulos rojos');
    expect(seriesName('AB_NEG', 'PLATELETS')).toBe('AB- · Plaquetas');
  });

  it('says since when there are data and when they were updated, in the time of Ecuador', () => {
    expect(dataSinceText(DASHBOARD.dataSince)).toBe('Datos desde el 1 de diciembre de 2026');
    expect(updatedAtText(DASHBOARD.updatedAt)).toBe('Actualizado el 11 de enero de 2027, 09:59');
    // 03:00Z is still the day before in Ecuador.
    expect(dataSinceText('2026-12-01T03:00:00Z')).toBe('Datos desde el 30 de noviembre de 2026');
  });

  it('says that nothing has arrived yet instead of a date', () => {
    expect(dataSinceText(DASHBOARD_EMPTY.dataSince)).toBe('Todavía no hay datos');
    expect(updatedAtText(DASHBOARD_EMPTY.updatedAt)).toBe('Sin actualizaciones todavía');
  });

  it('writes a period and a week', () => {
    expect(periodText(DASHBOARD.period)).toBe('Del 13 de diciembre de 2026 al 11 de enero de 2027');
    expect(periodText({ from: '2027-01-11', to: '2027-01-11' })).toBe('El 11 de enero de 2027');
    expect(weekText('2027-01-04')).toBe('Semana del 4 de enero de 2027');
    expect(weekShortText('2027-01-04')).toBe('4 ene');
    expect(weekShortText('2026-12-28')).toBe('28 dic');
  });
});

describe('the period a person chooses', () => {
  const TODAY = '2027-01-11';

  it('starts with the last 30 days of Ecuador', () => {
    expect(defaultPeriod(ANALYTICS_NOW)).toEqual(DASHBOARD.period);
    // 03:00Z of the 12th is still the 11th in Ecuador.
    expect(defaultPeriod('2027-01-12T03:00:00Z')).toEqual(DASHBOARD.period);
  });

  it.each([
    ['2026-12-13', '2027-01-11', null],
    ['2027-01-11', '2027-01-11', null],
    ['2026-01-11', '2027-01-11', null],
    ['', '2027-01-11', 'missing'],
    ['2026-12-13', '', 'missing'],
    ['13/12/2026', '2027-01-11', 'invalid'],
    ['2026-12-13', '2027-02-30', 'invalid'],
    ['2027-01-11', '2027-01-10', 'inverted'],
    ['2026-12-13', '2027-01-12', 'future'],
    ['2027-01-12', '2027-01-13', 'future'],
    ['2026-01-10', '2027-01-11', 'too-long'],
  ] as const)('from «%s» to «%s» is %s', (from, to, error) => {
    expect(periodError({ from, to }, TODAY)).toBe(error);
  });

  it('explains each refusal', () => {
    expect((['missing', 'invalid', 'inverted', 'future', 'too-long'] as const).map(periodErrorText)).toEqual([
      'Elige las dos fechas.',
      'Escribe las fechas completas.',
      'La fecha inicial no puede ser posterior a la final.',
      'El período no puede incluir días que todavía no llegan.',
      'El período no puede pasar de 366 días.',
    ]);
  });
});

describe('the summary of a series', () => {
  const noun = { one: 'donación', many: 'donaciones' };
  const series = (rows: Array<[string, number]>) => weekSeries(rows.map(([weekStart, value]) => ({ weekStart, value })));

  it('says the total, the highest week and the last one', () => {
    expect(seriesSummaryText(weekSeries(DASHBOARD.donations.byWeek.map(({ weekStart, count }) => ({ weekStart, value: count }))), noun)).toBe(
      '6 semanas, 37 donaciones en total. La semana con más fue la del 4 de enero de 2027, con 9. La última, la del 11 de enero de 2027, tuvo 9.',
    );
  });

  it('says how many weeks have no data', () => {
    expect(seriesSummaryText(series([['2026-12-07', 4], ['2026-12-28', 1]]), noun)).toBe(
      '4 semanas, 5 donaciones en total. La semana con más fue la del 7 de diciembre de 2026, con 4. La última, la del 28 de diciembre de 2026, tuvo 1. 2 semanas sin datos.',
    );
  });

  it('is short for one point, for a period of zeros and for no data', () => {
    expect(seriesSummaryText(series([['2027-01-04', 1]]), noun)).toBe('1 semana, la del 4 de enero de 2027: 1 donación.');
    expect(seriesSummaryText(weekSeries(DASHBOARD_EMPTY.donations.byWeek.map(({ weekStart, count }) => ({ weekStart, value: count }))), noun)).toBe('6 semanas sin donaciones.');
    expect(seriesSummaryText([], noun)).toBe('Sin datos en este período.');
    expect(seriesSummaryText([{ weekStart: '2027-01-04', value: null }], noun)).toBe('Sin datos en este período.');
  });
});

describe('the forecast in words', () => {
  const [zeroWeeks, short, insufficient] = FORECASTS_REAL.items;
  const [seasonal] = FORECASTS_DEMO.items;

  it('names every method and explains each acronym in plain words', () => {
    expect(FORECAST_METHODS.map(methodText)).toEqual(['Promedio móvil', 'Holt (nivel y tendencia)', 'Holt-Winters (nivel, tendencia y época del año)']);
    expect(methodText(null)).toBe(NO_DATA);
    expect(methodText('PROPHET')).toBe('PROPHET');
    expect(METRIC_HELP).toEqual({
      mape: 'MAPE: error porcentual medio. En promedio, cuánto se alejó el pronóstico de lo que pasó, como porcentaje de cada semana.',
      wape: 'WAPE: error ponderado. La suma de todos los errores dividida para la demanda total; las semanas con poca demanda no lo distorsionan.',
    });
  });

  it('gives the MAPE, or says why it could not be computed', () => {
    expect(mapeText(seasonal)).toEqual({ value: '14 %' });
    expect(mapeText(short)).toEqual({ value: '21 %', reason: 'Se dejó fuera 1 semana con demanda cero.' });
    expect(mapeText(zeroWeeks)).toEqual({ value: NO_DATA, reason: 'No se pudo calcular: las 4 semanas de la prueba tuvieron demanda cero, y no se puede dividir para cero.' });
    expect(mapeText({ ...zeroWeeks, mapeSkippedWeeks: 1 })).toEqual({ value: NO_DATA, reason: 'No se pudo calcular: la única semana de la prueba tuvo demanda cero, y no se puede dividir para cero.' });
    expect(mapeText(insufficient)).toEqual({ value: NO_DATA, reason: 'No se pudo calcular: no hay semanas suficientes para probar el pronóstico.' });
  });

  it('says when the history is short and when there is no number at all', () => {
    expect(forecastNote(seasonal)).toBeUndefined();
    expect(forecastNote(short)).toEqual({ kind: 'short', text: 'Poca historia: 6 semanas. Con menos de 12 solo se puede usar el promedio móvil.' });
    expect(forecastNote(insufficient)).toEqual({ kind: 'insufficient', text: 'Datos insuficientes: hay 2 semanas de historia y se necesitan al menos 4 para pronosticar.' });
    expect(forecastNote({ ...insufficient, weeksUsed: 1 })?.text).toBe('Datos insuficientes: hay 1 semana de historia y se necesitan al menos 4 para pronosticar.');
    expect(forecastNote(FORECASTS_UNTRAINED.items[0] as Forecast)?.text).toBe('Datos insuficientes: todavía no hay historia y se necesitan al menos 4 semanas para pronosticar.');
  });

  it('names the status of a version', () => {
    expect(MODEL_STATUSES.map(modelStatusText)).toEqual(['Vigente', 'Reemplazada', 'Rechazada']);
    expect(modelStatusText('ARCHIVED')).toBe('ARCHIVED');
  });
});

describe('a training in words', () => {
  it('says where a run is, and whether the new version replaced the one before and why', () => {
    expect(runText(RUNS.queued)).toEqual({ tone: 'info', title: 'En cola', detail: 'El entrenamiento espera su turno: solo corre uno a la vez.' });
    expect(runText(RUNS.running)).toEqual({ tone: 'info', title: 'Entrenando…', detail: 'Puede tardar unos segundos.' });
    expect(runText(RUNS.promoted)).toEqual({ tone: 'success', title: 'La versión 4 reemplazó a la anterior.', detail: 'Su error (WAPE) fue menor sobre las mismas semanas, o pronostica una serie que la anterior no podía.' });
    expect(runText(RUNS.kept)).toEqual({
      tone: 'warning', title: 'La versión 4 no reemplazó a la vigente.', detail: 'Su error (WAPE) no fue menor sobre las mismas semanas. Quedó guardada como rechazada.',
    });
    expect(runText(RUNS.noData)).toEqual({ tone: 'warning', title: 'No se creó ninguna versión.', detail: 'Ninguna serie tiene todavía 4 semanas de historia.' });
    expect(runText(RUNS.failed)).toEqual({ tone: 'danger', title: 'El entrenamiento falló.', detail: 'La base de datos analítica no respondió. El pronóstico vigente no cambió.' });
  });

  it('does not say that the first version replaced another one, nor that its error was lower', () => {
    // The first version of a dataset is promoted with nothing to compare it with.
    expect(runText({ ...RUNS.promoted, modelVersion: 1 })).toEqual({
      tone: 'success', title: 'La versión 1 quedó como la vigente.', detail: 'Es la primera de estos datos: no había otra con la que compararla.',
    });
  });

  it('does not guess about what it does not know', () => {
    expect(runText({ ...RUNS.failed, errorCode: 'OUT_OF_MEMORY' }).detail).toBe('El pronóstico vigente no cambió.');
    expect(runText({ ...RUNS.failed, errorCode: 'INTERNAL' }).detail).toBe('Ocurrió un error interno. El pronóstico vigente no cambió.');
    expect(runText({ ...RUNS.promoted, outcome: 'ARCHIVED' as TrainingRun['outcome'] })).toEqual({ tone: 'info', title: 'El entrenamiento terminó.', detail: 'Actualiza para ver el resultado.' });
    expect(runText({ ...RUNS.queued, status: 'PAUSED' as TrainingRun['status'] })).toEqual({ tone: 'info', title: 'PAUSED', detail: '' });
  });

  it('knows when a run is over', () => {
    expect(Object.values(RUNS).map(isRunOver)).toEqual([false, false, true, true, true, true]);
  });

  it('waits longer each time before reading a run again, up to 15 s', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 20].map(runPollDelayMs)).toEqual([1000, 2000, 4000, 8000, 15_000, 15_000, 15_000, 15_000]);
    expect(runPollDelayMs(-1)).toBe(1000);
  });
});
