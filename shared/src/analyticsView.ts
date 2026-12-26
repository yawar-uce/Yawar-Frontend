import { summarize, type WeekPoint } from './analyticsSeries';
import { ecuadorDayKey, formatEcuadorDateTime, formatLocalDate } from './guayaquilTime';
import { bloodTypeText, unitComponentText } from './inventoryView';

/**
 * How the screens WRITE what ms-analytics answers, in Spanish. Presentation only: the service computes every figure. What is
 * not known is «Sin datos», never 0. Staff code: import it from `@yawar/shared/analyticsView`.
 * Only what every analytics screen writes lives here; a period is in `analyticsPeriod` and a forecast in `analyticsForecastView`,
 * so that a screen downloads the words of its own job and no more.
 */
export const NO_DATA = 'Sin datos';

const LOCALE = 'es-EC';
const whole = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0, useGrouping: 'always' });
const oneDecimal = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1, useGrouping: 'always' });
const shortDay = new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', day: 'numeric', month: 'short' });
const known = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value);
const plural = (count: number, one: string, many: string) => `${whole.format(count)} ${count === 1 ? one : many}`;

/** A count; «Sin datos» when it is not known. */
export const countText = (value: number | null | undefined): string => (known(value) ? whole.format(value) : NO_DATA);
/** Units of a forecast, which may have a decimal: «41,2». */
export const unitsNumberText = (value: number): string => oneDecimal.format(value);
/** A fraction as a percentage: 0.075 is «7,5 %». */
export const percentText = (fraction: number | null | undefined): string => (known(fraction) ? `${oneDecimal.format(fraction * 100)} %` : NO_DATA);
export const hoursText = (hours: number | null | undefined): string => (known(hours) ? `${oneDecimal.format(hours)} h` : NO_DATA);
/** A sum of campaign totals: with a masked total (added as 0) it is a lower bound, and says so. */
export const campaignSumText = (value: number, masked: boolean): string => (masked ? `Al menos ${whole.format(value)}` : whole.format(value));

export const datasetText = (dataset: string): string => (dataset === 'DEMO' ? 'Datos ficticios' : 'Datos reales');
/** «O+ · Glóbulos rojos». */
export const seriesName = (bloodType: string, component: string): string => `${bloodTypeText(bloodType)} · ${unitComponentText(component)}`;

/** Since when the service knows anything: before it there is nothing, which is not zero. */
export const dataSinceText = (dataSince: string | null): string => (dataSince ? `Datos desde el ${formatLocalDate(ecuadorDayKey(dataSince))}` : 'Todavía no hay datos');
export const updatedAtText = (updatedAt: string | null): string => (updatedAt ? `Actualizado el ${formatEcuadorDateTime(updatedAt)}` : 'Sin actualizaciones todavía');
/** The stock is built from what was heard: a unit that has not moved since then is in no row, which is not the same as none. */
export const stockSinceText = (dataSince: string): string =>
  `Solo se cuentan las unidades con movimientos desde el ${formatLocalDate(ecuadorDayKey(dataSince))}. De las anteriores no hay datos, lo que no quiere decir que no existan.`;

export const weekText = (weekStart: string): string => `Semana del ${formatLocalDate(weekStart)}`;
/** «4 ene»: the label of a week under an axis. */
export function weekShortText(weekStart: string): string {
  const date = new Date(`${weekStart}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? weekStart : shortDay.format(date).replace('.', '');
}

/** A series in one sentence or two, for who does not see the chart. `noun`: what is counted. */
export function seriesSummaryText(points: readonly WeekPoint[], noun: { one: string; many: string }): string {
  const { weeks, known: counted, total, max, last } = summarize(points);
  if (!max || !last) return 'Sin datos en este período.';
  if (total === 0) return `${plural(weeks, 'semana', 'semanas')} sin ${noun.many}.`;
  if (weeks === 1) return `1 semana, la del ${formatLocalDate(max.weekStart)}: ${plural(total, noun.one, noun.many)}.`;
  const gaps = weeks - counted;
  return [
    `${plural(weeks, 'semana', 'semanas')}, ${plural(total, noun.one, noun.many)} en total.`,
    `La semana con más fue la del ${formatLocalDate(max.weekStart)}, con ${countText(max.value)}.`,
    `La última, la del ${formatLocalDate(last.weekStart)}, tuvo ${countText(last.value)}.`,
    ...(gaps > 0 ? [`${plural(gaps, 'semana', 'semanas')} sin datos.`] : []),
  ].join(' ');
}
