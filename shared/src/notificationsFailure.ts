import { ApiError } from './api';
import type { FailureContext, FailureText, InventoryFailure, InventoryFailureKind } from './inventoryFailure';
import { parseProblem } from './problem';

/**
 * What a failed call of ms-notifications means (contracts/ms-notifications.openapi.yaml), in the shape of `inventoryFailure`: the
 * same kinds, so the screens treat them alike. It takes only the types of that module: the donor reads messages too, and the
 * code of the inventory must not travel with them. Import it from `@yawar/shared/notificationsFailure`.
 */
export type NotificationsFailure = InventoryFailure;

const BY_CODE: ReadonlyMap<string | undefined, InventoryFailureKind> = new Map<string, InventoryFailureKind>([
  ['if-match-required', 'client-bug'],
  ['idempotency-key-required', 'client-bug'],
  ['idempotency-key-invalid', 'client-bug'],
  ['idempotency-key-reused', 'already-sent'],
  // A 403 with a code is about the hospital of the account: its text says what to do, unlike the bare 403 of the gateway.
  ['hospital-site-missing', 'rejected'],
  ['hospital-site-invalid', 'rejected'],
  // Seconds after the first sign-in: nothing was done, the same call can be repeated.
  ['donor-not-ready', 'concurrent-change'],
]);
const BY_STATUS: Readonly<Record<number, InventoryFailureKind>> = {
  400: 'invalid-request', 401: 'session-expired', 403: 'forbidden', 404: 'not-found', 409: 'rejected', 412: 'stale', 422: 'rejected', 428: 'client-bug', 429: 'rate-limited',
  // The gateway says that nothing was done, even for a write.
  503: 'unavailable',
};

export function notificationsFailure(error: unknown, { write = false }: FailureContext = {}): NotificationsFailure {
  // Anything else was thrown before sending: a programming error.
  if (!(error instanceof ApiError)) return { kind: 'client-bug', status: 0, fields: [] };
  const { status, code, title, detail, fields, reason, retryAfterSeconds } = parseProblem(error);
  const lost: InventoryFailureKind | undefined = status === 0 || status >= 500 ? (write ? 'unknown-outcome' : status === 0 ? 'unreachable' : 'unavailable') : undefined;
  return { kind: BY_CODE.get(code) ?? BY_STATUS[status] ?? lost ?? 'unknown', status, code, title, detail, fields, reason, retryAfterSeconds };
}

/** The answers that carry no text of their own, or for which this client says something better. */
const FIXED: Partial<Record<InventoryFailureKind, FailureText>> = {
  'session-expired': { title: 'Tu sesión expiró.', detail: 'Vuelve a ingresar para continuar.' },
  forbidden: { title: 'Sin permiso', detail: 'Tu cuenta no tiene permiso para esta acción.' },
  unavailable: { title: 'El servicio no está disponible.', detail: 'No se hizo ningún cambio. Inténtalo de nuevo.' },
  unreachable: { title: 'No pudimos conectar con el servicio.', detail: 'Revisa tu conexión e inténtalo de nuevo.' },
  'unknown-outcome': { title: 'No sabemos si el cambio se guardó.', detail: 'El servicio tardó demasiado en responder. Revisa los datos antes de repetir la acción.' },
  stale: { title: 'Tus preferencias cambiaron, se recargaron.', detail: 'Revísalas y repite el cambio si aún lo quieres.' },
  'already-sent': { title: 'Esta solicitud ya fue enviada.', detail: 'Actualiza para ver su estado.' },
  'client-bug': { title: 'No pudimos enviar la solicitud.', detail: 'Es un error de la aplicación. Recarga la página e inténtalo de nuevo.' },
};

/** The Spanish text of a failure: the one of the service as it comes, or a fixed one. */
export function notificationsFailureText(failure: NotificationsFailure): FailureText {
  const { kind, title, detail } = failure;
  // The service has its own limit, by the hour, and says so; the one of the gateway comes without a code.
  if (kind === 'rate-limited' && !(failure.code === 'telegram-link-limit' && title)) return { title: 'Demasiadas solicitudes en poco tiempo.', detail: 'Espera un minuto y vuelve a intentarlo.' };
  return FIXED[kind] ?? (title ? { title, detail } : { title: 'No se pudo completar la acción.', detail: 'Inténtalo de nuevo más tarde.' });
}

/** True when repeating the same call is a reasonable next step. */
export const canRepeat = ({ kind }: NotificationsFailure): boolean => ['rate-limited', 'unavailable', 'unreachable', 'unknown-outcome', 'stale', 'concurrent-change'].includes(kind);
