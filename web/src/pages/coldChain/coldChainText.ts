import { ApiError } from '@yawar/shared';
import type { FridgeDashboardItem, FridgeOverview, FridgeStatus } from '@yawar/shared/coldChain';
import { FRIDGE_STATUS_TEXT } from '@yawar/shared/coldChainView';
import { CircleCheck, CircleHelp, CircleX, TriangleAlert, type LucideIcon } from 'lucide-react';

/** The cold-chain screen of logistics staff (YAW-249, HU-14, HU-16). Spanish copy and the small decisions of the view. */
export const COLD_CHAIN_PATH = '/staff/cold-chain';

/** Every query of the screen starts with this key, so one invalidation refreshes them all. */
export const COLD_CHAIN_QUERY_KEY = ['cold-chain'] as const;

/** How long what was read counts as fresh. The screen has no timer: it reads again on focus and on «Actualizar». */
export const COLD_STALE_TIME_MS = 30_000;

/** The two periods of the detail: 6 hours (default) and 24 hours. They live here, not in the detail, so the list does not load it. */
export const DETAIL_HOURS = [6, 24] as const;
export type DetailHours = (typeof DETAIL_HOURS)[number];
export const DEFAULT_DETAIL_HOURS: DetailHours = 6;

/** The 5-minute buckets of the detail are served up to about 10 minutes late (the aggregate leaves the open bucket out). */
export const NOTE_BUCKET_LAG = 'Los tramos de 5 minutos llegan con hasta 10 min de retraso.';

/** The icon of each status the server gives; the status is always icon plus words, never colour alone. */
export const STATUS_ICON: Readonly<Record<FridgeStatus, LucideIcon>> = {
  IN_RANGE: CircleCheck,
  EXCURSION: TriangleAlert,
  NO_DATA: CircleHelp,
};

export const STATUS_LABEL: Readonly<Record<FridgeStatus, string>> = FRIDGE_STATUS_TEXT;

/** An open excursion that lasted the allowed time (the server decides it: `exceededAllowedTime`): icon plus these words. */
export const EXCEEDED_ICON: LucideIcon = CircleX;
export const EXCEEDED_ALLOWED_TEXT = 'Tiempo permitido superado';

/** A fridge of a demonstration (`demo`): nothing it reports is about real blood. */
export const DEMO_TEXT = 'Demostración';
export const NOTE_DEMO = 'Los totales incluyen las unidades de demostración: sus lecturas vienen de un simulador, no de sangre real.';

/** The name of a unit inside a sentence, where the mark has to be words. */
export const unitInText = (fridge: Pick<FridgeDashboardItem, 'label' | 'demo'>) => (fridge.demo ? `${fridge.label} (demostración)` : fridge.label);

/** A unit the server says is in excursion (the last fresh reading is out of range) before its excursion is registered. */
export const EXCURSION_NOT_REGISTERED = 'Fuera de rango (excursión aún no registrada)';

/** The totals and the lists are read apart, so they can differ for a moment. */
export const NOTE_DIFFER = 'Los totales y las listas pueden diferir unos segundos.';

/** There is no WebSocket client in the app yet: the screen says so instead of letting the user wait for alerts. */
export const ALERTS_INACTIVE =
  'Las alertas automáticas aún no están activas en esta pantalla: pulsa Actualizar para ver el estado actual.';

export const NOTE_TIME =
  'Los horarios son hora de Ecuador. El estado de cada unidad lo calcula el servicio con su última lectura.';

export const NO_OPEN_EXCURSIONS = 'No hay excursiones abiertas';
export const NO_OPEN_EXCURSIONS_DETAIL = 'Ninguna unidad tiene una excursión de temperatura en curso.';

/** The summary says there are units in excursion but the list of open excursions has none (they differ for a moment, or it failed). */
export function openMismatchText(count: number): string {
  const units = count === 1 ? '1 unidad en excursión' : `${count} unidades en excursión`;
  return `El resumen cuenta ${units}, pero la lista aún no las muestra. Pulsa Actualizar para leerla de nuevo.`;
}

export const NO_UNITS ='No hay refrigeradores registrados';
export const NO_UNITS_DETAIL = 'Cuando se registre uno, aparecerá aquí con su temperatura.';

/** What «Sin datos» means; the number of minutes is the server's decision, so the text does not give one. */
export const NO_DATA_NOTE = 'Sin datos: la unidad no tiene lecturas recientes.';

export type StatusFilter = 'ALL' | FridgeStatus;
export const STATUS_FILTERS: ReadonlyArray<{ value: StatusFilter; label: string }> = [
  { value: 'ALL', label: 'Todos' },
  { value: 'EXCURSION', label: STATUS_LABEL.EXCURSION },
  { value: 'NO_DATA', label: STATUS_LABEL.NO_DATA },
  { value: 'IN_RANGE', label: STATUS_LABEL.IN_RANGE },
];

/** «Ninguna unidad coincide con el filtro» when the filter leaves nothing. */
export const NO_MATCH = 'Ninguna unidad coincide con ese estado.';

export const LOAD_MORE_ERROR =
  'No pudimos cargar más unidades. Las que ya ves siguen disponibles; pulsa «Cargar más» para intentarlo de nuevo.';

const status = (error: unknown) => (error instanceof ApiError ? error.status : 0);

/** Spanish text for a failed read; it branches on the status, never on the text of the service. */
export function coldChainErrorMessage(error: unknown): string {
  const code = status(error);
  if (code === 401) return 'Tu sesión expiró. Vuelve a ingresar.';
  if (code === 403) return 'Tu cuenta no tiene acceso a la cadena de frío.';
  if (code === 404) return 'No encontramos esa unidad.';
  if (code === 429) {
    // The gateway says how long its limit lasts; without it the bucket refills in at most a minute.
    const seconds = error instanceof ApiError ? error.retryAfterSeconds : undefined;
    return seconds !== undefined && seconds > 0
      ? `Hiciste demasiadas solicitudes en poco tiempo. Espera ${seconds} s y vuelve a intentarlo.`
      : 'Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.';
  }
  return 'No pudimos cargar la cadena de frío. El servicio no está disponible en este momento.';
}

/** «4 unidades: 1 en rango, 2 en excursión, 1 sin datos.», the sentence of the polite region once the counts are in. */
export function summaryText(overview: FridgeOverview): string {
  const units = overview.fridges === 1 ? '1 unidad' : `${overview.fridges} unidades`;
  return `${units}: ${overview.byStatus.inRange} en rango, ${overview.byStatus.excursion} en excursión, ${overview.byStatus.noData} sin datos.`;
}

/** What the alert region says about an alert that arrived by the WebSocket. */
export function alertText(type: 'TemperatureExcursionDetected' | 'ExcursionClosed' | 'SensorSilent', unit: string): string {
  if (type === 'TemperatureExcursionDetected') return `Alerta: ${unit} salió de su rango de temperatura.`;
  if (type === 'ExcursionClosed') return `${unit} volvió a su rango de temperatura.`;
  return `Alerta: ${unit} dejó de enviar lecturas.`;
}
