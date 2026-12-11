import { formatLocalDate, parseProblem, type PointPageResponse, type PointResponse, type PointType } from '@yawar/shared';

/** The mark of the point the donor chose in the profile (YAW-248). */
export const PREFERRED_POINT_MARK = 'Tu punto preferido';

/** Points per page asked of the API (its default; the maximum is 50). */
export const POINTS_PAGE_SIZE = 20;

/** The list is fresh for 30 s: going back to the screen does not hit the gateway again for every visit. */
export const POINTS_STALE_TIME_MS = 30_000;

/** The longest a failed read waits before its retry, whatever Retry-After says. */
export const MAX_RETRY_DELAY_SECONDS = 10;

/**
 * How long to wait before retrying a read: the Retry-After the gateway sent (503 busy-try-again), at most
 * MAX_RETRY_DELAY_SECONDS, otherwise the usual doubling from one second.
 */
export function retryDelayMs(failureCount: number, error: unknown): number {
  const seconds = parseProblem(error).retryAfterSeconds;
  if (seconds !== undefined) return Math.min(seconds, MAX_RETRY_DELAY_SECONDS) * 1000;
  return Math.min(1000 * 2 ** failureCount, 30_000);
}

/** "lunes 14 de diciembre" as "Lunes 14 de diciembre": every weekday and day label starts with a capital. */
export function capitalizeFirst(text: string): string {
  return text.charAt(0).toLocaleUpperCase('es-EC') + text.slice(1);
}

/** "3 cupos", "1 cupo" or "Sin cupos". */
export function seatsLabel(free: number): string {
  if (free <= 0) return 'Sin cupos';
  return free === 1 ? '1 cupo' : `${free} cupos`;
}

export const POINT_TYPE_LABEL: Readonly<Record<PointType, string>> = {
  FIXED: 'Fijo',
  TEMPORARY: 'Temporal',
};

/** "Del 14 de diciembre de 2026 al 18 de diciembre de 2026" for a temporary point; undefined for a fixed one. */
export function validityLabel(point: Pick<PointResponse, 'type' | 'validFrom' | 'validTo'>): string | undefined {
  if (point.type !== 'TEMPORARY') return undefined;
  if (point.validFrom && point.validTo) {
    return `Del ${formatLocalDate(point.validFrom)} al ${formatLocalDate(point.validTo)}`;
  }
  if (point.validTo) return `Hasta el ${formatLocalDate(point.validTo)}`;
  if (point.validFrom) return `Desde el ${formatLocalDate(point.validFrom)}`;
  return undefined;
}

/**
 * A plain https link to OpenStreetMap centred on the point: no script, no embedded map, nothing about the visitor is sent
 * but the usual request. Undefined when the coordinates are not usable.
 */
export function directionsUrl(lat: number, lon: number): string | undefined {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return undefined;
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;
}

/** The points of every page loaded so far, without repeats (a point that moved between pages is listed once). */
export function pointsOf(pages: readonly Pick<PointPageResponse, 'items'>[]): PointResponse[] {
  const seen = new Set<string>();
  return pages
    .flatMap((page) => page.items)
    .filter((point) => {
      if (seen.has(point.id)) return false;
      seen.add(point.id);
      return true;
    });
}

/** The age of the oldest answer, when any page came from the gateway's cache (X-Data-Age). */
export function oldestDataAge(ages: readonly (number | undefined)[]): number | undefined {
  const known = ages.filter((age): age is number => age !== undefined && Number.isFinite(age));
  return known.length === 0 ? undefined : Math.max(...known);
}

/** Spanish text for a failed read of the points. Branches on the problem code, never on the text of the service. */
export function pointsErrorMessage(error: unknown): string {
  const { status, code } = parseProblem(error);
  if (status === 401) return 'Tu sesión expiró. Vuelve a ingresar.';
  if (status === 429) return 'Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.';
  if (code === 'busy-try-again') return 'El servicio está ocupado. Inténtalo de nuevo en unos segundos.';
  return 'No pudimos cargar los puntos de donación. El servicio no está disponible en este momento.';
}

/** Said after "Cargar más" when the page held no point that was not already on the screen. */
export const NO_NEW_POINTS = 'Ya ves todos los puntos disponibles.';

/** Spanish text for a failed "Cargar más": the points already shown stay. */
export const LOAD_MORE_ERROR = 'No pudimos cargar más puntos. Los que ya ves siguen disponibles; pulsa «Cargar más» para intentarlo de nuevo.';
