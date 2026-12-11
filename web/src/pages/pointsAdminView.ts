import { parseProblem, summarizeSchedule, type ParsedProblem, type PointResponse } from '@yawar/shared';
import { capitalizeFirst, pointsErrorMessage, validityLabel } from './pointsView';

/** Routes of the staff screens that manage the donation points (HU-10). */
export const STAFF_POINTS_PATH = '/staff/points';
export const NEW_POINT_PATH = '/staff/points/new';
export const editPointPath = (id: string) => `/staff/points/${encodeURIComponent(id)}/edit`;

/**
 * The API lists only the points that are open for booking: a closed point or a drive whose last day has passed is never
 * returned, and there is no filter to ask for them (FALTA EN API). The screen says it instead of pretending the list is
 * complete. Every point it shows is therefore open, so it has no "Estado" column.
 */
export const CLOSED_NOT_LISTED = 'Los puntos cerrados y las jornadas que ya terminaron no aparecen en esta lista.';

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

export const CLOSE_DIALOG_TITLE = '¿Cerrar este punto?';

/**
 * What closing does: the point is closed for good, no longer offered to donors, and cannot be edited or reopened. The
 * appointments already booked at it are cancelled (RN-04, HU-10 scenario 2: the product owner decided it applies) and each
 * donor sees it in «Mis citas» as «Cancelada porque el punto cerró» (YAW-239). Nothing says the donor is notified: there is
 * no notifications service yet, so the text promises no message. The OpenAPI description of the PUT still says existing
 * appointments are honoured, which contradicts it (contracts/README.md, ms-appointments, question 9).
 */
export function closeDescription(name: string): string {
  return `Vas a cerrar «${name}». Es definitivo: un punto cerrado ya no se ofrece a los donantes, no se puede editar ni volver a abrir, y desaparece de esta lista. Las citas ya reservadas en este punto se cancelarán y cada donante lo verá en «Mis citas».`;
}

/** Spanish text for a failed close. Branches on the status and the code, never on the text of the service. */
export function closeFailureMessage(problem: Pick<ParsedProblem, 'status' | 'code'>): string {
  const { status, code } = problem;
  if (status === 412) return 'Otra persona modificó este punto mientras lo cerrabas. No se cerró. Vuelve a intentarlo: se usará su versión actual.';
  if (status === 409 && code === 'concurrent-change') return 'El punto se estaba modificando al mismo tiempo. No se cerró nada: vuelve a intentarlo.';
  // The PUT of a close repeats the data of the point: a stored point the service no longer accepts cannot be closed.
  if (status === 400 || (status === 422 && code === 'invalid-point')) {
    return 'No se pudo cerrar: el punto tiene datos que el servidor no acepta. Edítalo y vuelve a intentarlo.';
  }
  if (status === 404) return 'Este punto ya no existe.';
  if (status === 403) return 'Tu cuenta no tiene permiso para cerrar puntos de donación.';
  if (status === 401) return 'Tu sesión expiró. Vuelve a ingresar.';
  if (status === 429) return 'Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.';
  return 'No pudimos cerrar el punto. El servicio no está disponible en este momento; inténtalo de nuevo.';
}
