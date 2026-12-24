import { ANALYTICS_DAYS_MAX, periodDays, type Forecast, type Period, type TrainingRun } from './analytics';
import { addDays, summarize, type WeekPoint } from './analyticsSeries';
import { ecuadorDayKey, formatEcuadorDateTime, formatLocalDate } from './guayaquilTime';
import { bloodTypeText, unitComponentText } from './inventoryView';

/**
 * How the screens WRITE what ms-analytics answers, in Spanish. Presentation only: the service computes every figure. What is
 * not known is «Sin datos», never 0. Staff code: import it from `@yawar/shared/analyticsView`.
 */
export const NO_DATA = 'Sin datos';

const LOCALE = 'es-EC';
const whole = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0, useGrouping: 'always' });
const oneDecimal = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1, useGrouping: 'always' });
const shortDay = new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', day: 'numeric', month: 'short' });
const known = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value);
const lookup = <Value>(table: Readonly<Record<string, Value>>, key: string): Value | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);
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
export const periodText = ({ from, to }: Period): string => (from === to ? `El ${formatLocalDate(from)}` : `Del ${formatLocalDate(from)} al ${formatLocalDate(to)}`);
export const weekText = (weekStart: string): string => `Semana del ${formatLocalDate(weekStart)}`;
/** «4 ene»: the label of a week under an axis. */
export function weekShortText(weekStart: string): string {
  const date = new Date(`${weekStart}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? weekStart : shortDay.format(date).replace('.', '');
}

/** The period a dashboard opens with: the last 30 days of Ecuador, today included. */
export function defaultPeriod(now: string | Date): Period {
  const to = ecuadorDayKey(now);
  return { from: addDays(to, -29), to };
}

export type PeriodError = 'missing' | 'invalid' | 'inverted' | 'future' | 'too-long';

/** Why a period cannot be asked for; null when it can. `today`: the local date of Ecuador. */
export function periodError({ from, to }: Period, today: string): PeriodError | null {
  if (from === '' || to === '') return 'missing';
  const days = periodDays(from, to);
  if (Number.isNaN(days)) return 'invalid';
  if (days === 0) return 'inverted';
  if (to > today) return 'future';
  return days > ANALYTICS_DAYS_MAX ? 'too-long' : null;
}

const PERIOD_ERROR_TEXT: Readonly<Record<PeriodError, string>> = {
  missing: 'Elige las dos fechas.',
  invalid: 'Escribe las fechas completas.',
  inverted: 'La fecha inicial no puede ser posterior a la final.',
  future: 'El período no puede incluir días que todavía no llegan.',
  'too-long': `El período no puede pasar de ${ANALYTICS_DAYS_MAX} días.`,
};
export const periodErrorText = (error: PeriodError): string => PERIOD_ERROR_TEXT[error];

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

const METHOD_TEXT: Readonly<Record<string, string>> = {
  MOVING_AVERAGE: 'Promedio móvil',
  HOLT: 'Holt (nivel y tendencia)',
  HOLT_WINTERS: 'Holt-Winters (nivel, tendencia y época del año)',
};
/** A method in words; one this client does not know (a newer service) is shown as it came. */
export const methodText = (method: string | null): string => (method === null ? NO_DATA : (lookup(METHOD_TEXT, method) ?? method));

/** Each acronym in plain words. */
export const METRIC_HELP = {
  mape: 'MAPE: error porcentual medio. En promedio, cuánto se alejó el pronóstico de lo que pasó, como porcentaje de cada semana.',
  wape: 'WAPE: error ponderado. La suma de todos los errores dividida para la demanda total; las semanas con poca demanda no lo distorsionan.',
} as const;

/** The MAPE, with what was left out of it; or why there is none. */
export function mapeText({ mape, mapeSkippedWeeks: skipped }: Pick<Forecast, 'mape' | 'mapeSkippedWeeks'>): { value: string; reason?: string } {
  if (known(mape)) return { value: percentText(mape), ...(skipped > 0 && { reason: `Se ${skipped === 1 ? 'dejó fuera 1 semana' : `dejaron fuera ${skipped} semanas`} con demanda cero.` }) };
  if (skipped === 0) return { value: NO_DATA, reason: 'No se pudo calcular: no hay semanas suficientes para probar el pronóstico.' };
  const weeks = skipped === 1 ? 'la única semana de la prueba tuvo' : `las ${skipped} semanas de la prueba tuvieron`;
  return { value: NO_DATA, reason: `No se pudo calcular: ${weeks} demanda cero, y no se puede dividir para cero.` };
}

/** What must be said next to a forecast: there is no number, or it rests on a short history. */
export function forecastNote({ status, shortHistory, weeksUsed }: Pick<Forecast, 'status' | 'shortHistory' | 'weeksUsed'>): { kind: 'short' | 'insufficient'; text: string } | undefined {
  if (status === 'INSUFFICIENT_DATA') {
    const has = weeksUsed > 0 ? `hay ${plural(weeksUsed, 'semana', 'semanas')} de historia y se necesitan al menos 4` : 'todavía no hay historia y se necesitan al menos 4 semanas';
    return { kind: 'insufficient', text: `Datos insuficientes: ${has} para pronosticar.` };
  }
  return shortHistory ? { kind: 'short', text: `Poca historia: ${plural(weeksUsed, 'semana', 'semanas')}. Con menos de 12 solo se puede usar el promedio móvil.` } : undefined;
}

const MODEL_STATUS_TEXT: Readonly<Record<string, string>> = { CURRENT: 'Vigente', REPLACED: 'Reemplazada', REJECTED: 'Rechazada' };
export const modelStatusText = (status: string): string => lookup(MODEL_STATUS_TEXT, status) ?? status;

export interface RunText {
  tone: 'info' | 'success' | 'warning' | 'danger';
  title: string;
  detail: string;
}

const UNCHANGED = 'El pronóstico vigente no cambió.';
const RUN_ERROR_TEXT: Readonly<Record<string, string>> = { DATABASE_UNAVAILABLE: 'La base de datos analítica no respondió. ', INTERNAL: 'Ocurrió un error interno. ' };

/** Where a training is, and, once it ended, whether the new version replaced the one before and why. */
export function runText({ status, outcome, modelVersion, errorCode }: TrainingRun): RunText {
  switch (status) {
    case 'QUEUED':
      return { tone: 'info', title: 'En cola', detail: 'El entrenamiento espera su turno: solo corre uno a la vez.' };
    case 'RUNNING':
      return { tone: 'info', title: 'Entrenando…', detail: 'Puede tardar unos segundos.' };
    case 'FAILED':
      return { tone: 'danger', title: 'El entrenamiento falló.', detail: `${lookup(RUN_ERROR_TEXT, errorCode ?? '') ?? ''}${UNCHANGED}` };
    case 'SUCCEEDED':
      if (outcome === 'PROMOTED') return { tone: 'success', title: `La versión ${modelVersion} reemplazó a la anterior.`, detail: 'Su error (WAPE) fue menor sobre las mismas semanas.' };
      if (outcome === 'KEPT_CURRENT') {
        return { tone: 'warning', title: `La versión ${modelVersion} no reemplazó a la vigente.`, detail: 'Su error (WAPE) no fue menor sobre las mismas semanas. Quedó guardada como rechazada.' };
      }
      if (outcome === 'NO_DATA') return { tone: 'warning', title: 'No se creó ninguna versión.', detail: 'Ninguna serie tiene todavía 4 semanas de historia.' };
      return { tone: 'info', title: 'El entrenamiento terminó.', detail: 'Actualiza para ver el resultado.' };
    default:
      return { tone: 'info', title: status, detail: '' };
  }
}

/** True once a run will not change any more. */
export const isRunOver = ({ status }: Pick<TrainingRun, 'status'>): boolean => status === 'SUCCEEDED' || status === 'FAILED';

/** How long to wait before reading a run again: 1 s, then double each time, 15 s at most. `attempt` counts from 0. */
export const runPollDelayMs = (attempt: number): number => Math.min(15_000, 1000 * 2 ** Math.max(0, Math.min(attempt, 10)));
