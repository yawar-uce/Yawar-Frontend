import type { Forecast, TrainingRun } from './analytics';
import { countText, NO_DATA, percentText } from './analyticsView';

/**
 * How the forecast screen WRITES a method, its errors, a version and a training. Apart from `analyticsView` so that the
 * dashboard does not download it. Staff code: import it from `@yawar/shared/analyticsForecastView`.
 */

const lookup = <Value>(table: Readonly<Record<string, Value>>, key: string): Value | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);
const plural = (count: number, one: string, many: string) => `${countText(count)} ${count === 1 ? one : many}`;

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
  if (typeof mape === 'number') return { value: percentText(mape), ...(skipped > 0 && { reason: `Se ${skipped === 1 ? 'dejó fuera 1 semana' : `dejaron fuera ${skipped} semanas`} con demanda cero.` }) };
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
      // The versions of a dataset count from 1, and the first one is promoted with nothing to compare it with.
      if (outcome === 'PROMOTED' && modelVersion === 1) return { tone: 'success', title: 'La versión 1 quedó como la vigente.', detail: 'Es la primera de estos datos: no había otra con la que compararla.' };
      if (outcome === 'PROMOTED') return { tone: 'success', title: `La versión ${modelVersion} reemplazó a la anterior.`, detail: 'Su error (WAPE) fue menor sobre las mismas semanas, o pronostica una serie que la anterior no podía.' };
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
