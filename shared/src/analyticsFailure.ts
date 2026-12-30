import { ApiError } from './api';
import type { FailureContext, FailureText, InventoryFailure, InventoryFailureKind } from './inventoryFailure';
import { parseProblem } from './problem';

/**
 * What a failed call of ms-analytics means (contracts/ms-analytics.openapi.yaml), in the shape of `inventoryFailure`: the same
 * kinds, so the screens treat them alike. Only the codes and the statuses the contract names are read: any other answer is
 * `unknown` and gets the generic words, never guessed ones. Staff code: import it from `@yawar/shared/analyticsFailure`.
 */
export type AnalyticsFailure = InventoryFailure & {
  /** `invalid-request` because of the dates: `date-range-inverted` or `date-range-too-long`. */
  range?: string;
};

/** The codes of the contract, with the status each one comes with. */
const BY_CODE: Readonly<Record<string, readonly [status: number, kind: InventoryFailureKind]>> = {
  'invalid-request': [400, 'invalid-request'],
  // The key is made by this client: a refused one is its own mistake.
  'idempotency-key-required': [400, 'client-bug'],
  'idempotency-key-invalid': [400, 'client-bug'],
  'idempotency-key-reused': [422, 'client-bug'],
  'training-run-not-found': [404, 'not-found'],
  // The service says that nothing was done, even for a write.
  'analytics-unavailable': [503, 'unavailable'],
};
/** What the API Gateway answers by itself, without a code. */
const BY_STATUS: Readonly<Record<number, InventoryFailureKind>> = { 401: 'session-expired', 403: 'forbidden', 404: 'not-found', 429: 'rate-limited', 503: 'unavailable' };

export function analyticsFailure(error: unknown, { write = false }: FailureContext = {}): AnalyticsFailure {
  // Anything else was thrown before sending: a programming error.
  if (!(error instanceof ApiError)) return { kind: 'client-bug', status: 0, fields: [] };
  const { status, code, title, detail, fields, retryAfterSeconds } = parseProblem(error);
  const named = code !== undefined && Object.hasOwn(BY_CODE, code) && BY_CODE[code][0] === status ? BY_CODE[code][1] : undefined;
  const lost: InventoryFailureKind | undefined = status === 0 || status >= 500 ? (write ? 'unknown-outcome' : status === 0 ? 'unreachable' : 'unavailable') : undefined;
  // A code this client does not know says something it cannot read: the status alone is not trusted then.
  const byStatus = code === undefined || status === 401 || status === 403 || status === 429 ? BY_STATUS[status] : undefined;
  const { code: range } = (error.problem ?? {}) as { code?: unknown };
  return {
    kind: named ?? byStatus ?? lost ?? 'unknown',
    status, code, title, detail, fields, retryAfterSeconds,
    ...(named === 'invalid-request' && typeof range === 'string' && { range }),
  };
}

const GENERIC: FailureText = { title: 'No se pudo completar la acción.', detail: 'Inténtalo de nuevo más tarde.' };

/** The answers that carry no text of their own, or for which this client says something better. */
const FIXED: Partial<Record<InventoryFailureKind, FailureText>> = {
  'session-expired': { title: 'Tu sesión expiró.', detail: 'Vuelve a ingresar para continuar.' },
  forbidden: { title: 'Sin permiso', detail: 'Tu cuenta no tiene permiso para ver estos datos.' },
  unavailable: { title: 'Los indicadores no están disponibles.', detail: 'No pudimos consultarlos. Inténtalo de nuevo en unos segundos.' },
  unreachable: { title: 'No pudimos conectar con el servicio.', detail: 'Revisa tu conexión e inténtalo de nuevo.' },
  'unknown-outcome': { title: 'No sabemos si el entrenamiento empezó.', detail: 'El servicio tardó demasiado en responder. Puedes pedirlo de nuevo: no se iniciará dos veces.' },
  'client-bug': { title: 'No pudimos enviar la solicitud.', detail: 'Es un error de la aplicación. Recarga la página e inténtalo de nuevo.' },
};

/** The Spanish text of a failure: a fixed one, the one of the service for a code the contract names, or the generic one. */
export function analyticsFailureText({ kind, code, title, detail, retryAfterSeconds, range }: AnalyticsFailure): FailureText {
  if (kind === 'rate-limited') {
    const wait = retryAfterSeconds !== undefined && retryAfterSeconds > 0 ? `${retryAfterSeconds} s` : 'un minuto';
    return { title: 'Demasiadas solicitudes en poco tiempo.', detail: `Espera ${wait} y vuelve a intentarlo.` };
  }
  if (FIXED[kind]) return FIXED[kind];
  // The screens refuse a reversed period before asking, in these words: the answer of the service says it the same way.
  if (title && range === 'date-range-inverted') return { title, detail: 'La fecha inicial no puede ser posterior a la final.' };
  if (kind !== 'unknown' && code !== undefined && title) return { title, detail };
  return GENERIC;
}

/** True when asking again is a reasonable next step. A training asked again with the same key never starts twice. */
export const canRepeat = ({ kind }: AnalyticsFailure): boolean => ['rate-limited', 'unavailable', 'unreachable', 'unknown-outcome'].includes(kind);
