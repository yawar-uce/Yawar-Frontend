import { parseProblem, summarizeSchedule, type PointResponse, type PointStatus } from '@yawar/shared';
import { capitalizeFirst, pointsErrorMessage, validityLabel } from './pointsView';

/** Routes of the staff screens that manage the donation points (HU-10). */
export const STAFF_POINTS_PATH = '/staff/points';
export const NEW_POINT_PATH = '/staff/points/new';
export const editPointPath = (id: string) => `/staff/points/${encodeURIComponent(id)}/edit`;

export const POINT_STATUS_LABEL: Readonly<Record<PointStatus, string>> = {
  ACTIVE: 'Activo',
  CLOSED: 'Cerrado',
};

/**
 * The API lists only the points that are open for booking: a closed or expired point is never returned, and there is no
 * filter to ask for them (FALTA EN API). The screen says it instead of pretending the list is complete.
 */
export const CLOSED_NOT_LISTED = 'Los puntos cerrados ya no aparecen en esta lista.';

/** What happened on the screen the user comes from; carried by the router state, never stored in the browser. */
export type PointsNotice = 'created' | 'updated' | 'closed';

export const NOTICE_TEXT: Readonly<Record<PointsNotice, string>> = {
  created: 'Punto creado. Ya aparece en la lista y los donantes pueden verlo.',
  updated: 'Cambios guardados.',
  closed: 'Punto cerrado. Ya no aparece en la lista ni se ofrece a los donantes.',
};

/** The notice in a router state, or undefined when the state holds anything else. */
export function noticeOf(state: unknown): PointsNotice | undefined {
  const notice = (state as { notice?: unknown } | null)?.notice;
  return notice === 'created' || notice === 'updated' || notice === 'closed' ? notice : undefined;
}

/** "Permanente" for a fixed point; the dates of a temporary one. */
export function validitySummary(point: Pick<PointResponse, 'type' | 'validFrom' | 'validTo'>): string {
  if (point.type !== 'TEMPORARY') return 'Permanente';
  return validityLabel(point) ?? 'Sin fechas';
}

/** One line per group of days: "Lunes a jueves: 08:00 a 12:00, 14:00 a 18:00". Empty when the point has no schedule. */
export function scheduleLines(point: Pick<PointResponse, 'schedules'>): string[] {
  return summarizeSchedule(point.schedules).map((line) => `${capitalizeFirst(line.days)}: ${line.windows.join(', ')}`);
}

/** Spanish text for a failed read of the list of the staff screen. Branches on the status and the code, never on the text. */
export function staffPointsErrorMessage(error: unknown): string {
  if (parseProblem(error).status === 403) return 'Tu cuenta no tiene permiso para gestionar puntos de donación.';
  return pointsErrorMessage(error);
}
