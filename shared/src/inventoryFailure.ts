import { ApiError } from './api';
import { parseProblem } from './problem';

/**
 * What a failed call of the inventory means, as a value a screen can switch on. The kind comes from the HTTP status and from
 * the stable error code (the last segment of the problem `type`), never from the text of the message.
 *
 * Two sources answer (contracts/ms-inventory.openapi.yaml): the service, with a code and a Spanish `title` and `detail` that
 * are shown as they come; and the API Gateway, with `type: about:blank` and no code, where only the status decides.
 */
export type InventoryFailureKind =
  /** 401: the token is missing or expired; signing in again is the way forward. */
  | 'session-expired'
  /** 403: the token has none of the roles of the operation. */
  | 'forbidden'
  /** 429: over the rate limit of the gateway; wait `retryAfterSeconds`. */
  | 'rate-limited'
  /** 503 (and any other 5xx of a read): nothing was done; the request can be repeated. */
  | 'unavailable'
  /** No answer at all on a read: the gateway could not be reached or the request timed out. */
  | 'unreachable'
  /** A WRITE whose outcome is unknown (504: cut after 2 s; no answer; another 5xx): read the resource again before repeating. */
  | 'unknown-outcome'
  /** 412 `stale-unit` / `stale-thresholds`: somebody wrote first; read again and repeat. */
  | 'stale'
  /** 409 `concurrent-change`: nothing was saved; repeat the same request. */
  | 'concurrent-change'
  /** 400 `invalid-request`: `fields` names what was rejected. */
  | 'invalid-request'
  /** 404 `unit-not-found`. */
  | 'not-found'
  /** 409 `invalid-unit-transition` and every 422: a business rule said no; `title` and `detail` say why. */
  | 'rejected'
  /** 409 `saga-step-in-progress` (ms-distribution, distributionFailure.ts): ms-inventory has not answered the last step yet. */
  | 'step-in-progress'
  /** 422 `idempotency-key-reused` (ms-distribution): the key of this intent already created a request. */
  | 'already-sent'
  /** 428 `if-match-required` (or an error that is not an ApiError): a bug of this client, to be logged, not something staff can fix. */
  | 'client-bug'
  /** A code this version of the client does not know, or a status it has no reading for: a generic text, never the service's. */
  | 'unknown';

export interface InventoryFailure {
  kind: InventoryFailureKind;
  /** HTTP status; 0 when there was no answer. */
  status: number;
  /** The stable code of the service, when it sent one. */
  code?: string;
  /** User-facing Spanish text of the service, shown as it comes. */
  title?: string;
  detail?: string;
  /** `invalid-request`: the names of the invalid fields or parameters. Always an array. */
  fields: string[];
  /** `invalid-thresholds`: the rule that failed (English, for logs). */
  reason?: string;
  /** Seconds of Retry-After (429, 503). */
  retryAfterSeconds?: number;
}

export interface FailureContext {
  /** True for PATCH, POST and PUT: a lost answer then means "maybe applied". */
  write?: boolean;
}

/** Codes every Yawar service answers besides its own (no such path, wrong method or media type): the status says enough. */
const GENERIC_CODES: ReadonlySet<string> = new Set(['not-found', 'method-not-allowed', 'unsupported-media-type']);

/** Reads any error thrown by an inventory call. */
export function inventoryFailure(error: unknown, { write = false }: FailureContext = {}): InventoryFailure {
  // The API client turns every failure of the exchange into an ApiError: anything else was thrown before sending (a refused
  // ETag, a reason out of the contract) and is a programming error.
  if (!(error instanceof ApiError)) return { kind: 'client-bug', status: 0, fields: [] };

  const { status, code, title, detail, fields, reason, retryAfterSeconds } = parseProblem(error);
  const base = { status, code, title, detail, fields, reason, retryAfterSeconds };
  const kind = (value: InventoryFailureKind): InventoryFailure => ({ kind: value, ...base });

  if (status === 0) return kind(write ? 'unknown-outcome' : 'unreachable');
  if (status === 401) return kind('session-expired');
  if (status === 403) return kind('forbidden');
  if (status === 429) return kind('rate-limited');

  switch (code) {
    case 'stale-unit':
    case 'stale-thresholds':
      return kind('stale');
    case 'concurrent-change':
      return kind('concurrent-change');
    case 'invalid-request':
      return kind('invalid-request');
    case 'unit-not-found':
      return kind('not-found');
    case 'if-match-required':
      return kind('client-bug');
    case 'invalid-unit-transition':
    case 'discard-reason-required':
    case 'state-not-settable':
    case 'blood-type-required':
    case 'unit-expired':
    case 'invalid-thresholds':
      return kind('rejected');
    default:
      break;
  }

  if (status === 412) return kind('stale');
  if (status === 428) return kind('client-bug');
  // 503: the gateway says nothing was done, even for a write. Any other 5xx of a write (504 above all) leaves the outcome open.
  if (status === 503) return kind('unavailable');
  if (status >= 500) return kind(write ? 'unknown-outcome' : 'unavailable');
  // A code this version does not know (a newer service): nothing can be assumed from its status or its text.
  if (code !== undefined && !GENERIC_CODES.has(code)) return kind('unknown');
  if (status === 404) return kind('not-found');
  if (status === 400) return kind('invalid-request');
  if (status === 409 || status === 422) return kind('rejected');
  return kind('unknown');
}

/** What the failed call was about, for the words of a 412 and of a 404. */
export type InventorySubject = 'unit' | 'thresholds' | 'stock';

export interface FailureText {
  title: string;
  detail?: string;
}

const STALE_TEXT: Readonly<Record<InventorySubject, string>> = {
  unit: 'La unidad cambió, se recargaron los datos.',
  thresholds: 'Los umbrales cambiaron, se recargaron los datos.',
  stock: 'Los datos cambiaron, se recargaron.',
};

const FORBIDDEN_TEXT = 'Tu cuenta no tiene permiso para esta acción.';

/** "Espera 12 s y vuelve a intentarlo." with the seconds the gateway asked for, or a minute when it gave none. */
export function waitText(retryAfterSeconds: number | undefined): string {
  return retryAfterSeconds !== undefined && retryAfterSeconds > 0
    ? `Espera ${retryAfterSeconds} s y vuelve a intentarlo.`
    : 'Espera un minuto y vuelve a intentarlo.';
}

/**
 * The Spanish text of a failure. The `title` and `detail` of the service are shown AS THEY COME (the contract fixes them as
 * user-facing Spanish); the fixed texts below are for the answers that carry none: the gateway's, a lost answer, a client bug.
 */
export function inventoryFailureText(failure: InventoryFailure, subject: InventorySubject = 'unit'): FailureText {
  switch (failure.kind) {
    case 'session-expired':
      return { title: 'Tu sesión expiró.', detail: 'Vuelve a ingresar para continuar.' };
    case 'forbidden':
      return { title: 'Sin permiso', detail: FORBIDDEN_TEXT };
    case 'rate-limited':
      return { title: 'Demasiadas solicitudes en poco tiempo.', detail: waitText(failure.retryAfterSeconds) };
    case 'unavailable':
      return { title: 'El servicio no está disponible.', detail: 'No se hizo ningún cambio. Inténtalo de nuevo.' };
    case 'unreachable':
      return { title: 'No pudimos conectar con el servicio.', detail: 'Revisa tu conexión e inténtalo de nuevo.' };
    case 'unknown-outcome':
      return {
        title: 'No sabemos si el cambio se guardó.',
        detail: 'El servicio tardó demasiado en responder. Recargamos los datos: revísalos antes de repetir la acción.',
      };
    case 'stale':
      return { title: STALE_TEXT[subject], detail: 'Revisa los datos actuales y vuelve a intentarlo.' };
    case 'concurrent-change':
      return { title: failure.title ?? 'Hubo un cambio al mismo tiempo.', detail: failure.detail ?? 'No se guardó nada. Inténtalo de nuevo.' };
    case 'client-bug':
      return { title: 'No pudimos enviar la solicitud.', detail: 'Es un error de la aplicación. Recarga la página e inténtalo de nuevo.' };
    case 'not-found':
      return { title: failure.title ?? (subject === 'unit' ? 'No encontramos esa unidad.' : 'No encontramos lo que buscas.'), detail: failure.detail };
    case 'invalid-request':
      return { title: failure.title ?? 'Datos no válidos', detail: failure.detail ?? 'Revisa los datos enviados.' };
    case 'rejected':
      return { title: failure.title ?? 'No se pudo completar la acción.', detail: failure.detail };
    default:
      if (failure.code !== undefined) {
        return {
          title: 'No se pudo completar la acción.',
          detail: `El servicio respondió algo que esta versión de la aplicación no reconoce (código ${failure.code}). Recarga la página e inténtalo de nuevo.`,
        };
      }
      return { title: failure.title ?? 'Algo salió mal.', detail: failure.detail ?? 'Inténtalo de nuevo más tarde.' };
  }
}

/**
 * True when the screen must read the resource again before anything else: its copy is old (412, a transition the unit can no
 * longer make, a unit that expired since it was read), or a write may have been applied (504, no answer).
 */
export function needsReload(failure: InventoryFailure): boolean {
  return failure.kind === 'stale' || failure.kind === 'unknown-outcome' || failure.code === 'invalid-unit-transition' || failure.code === 'unit-expired';
}

/** True when repeating the same action is a reasonable next step (after the reload, when `needsReload` says so). */
export function isInventoryRetryable(failure: InventoryFailure): boolean {
  switch (failure.kind) {
    case 'rate-limited':
    case 'unavailable':
    case 'unreachable':
    case 'unknown-outcome':
    case 'stale':
    case 'concurrent-change':
      return true;
    default:
      return false;
  }
}

/** True when signing in again is the way forward. */
export const needsSignIn = (failure: InventoryFailure): boolean => failure.kind === 'session-expired';

/**
 * Reports a failure that only a developer can fix (428: the client sent no If-Match). Never called with personal data: the
 * inventory has none, and only the status and the code are written.
 */
export function logClientBug(failure: InventoryFailure, operation: string, log: (message: string) => void = console.error): void {
  if (failure.kind !== 'client-bug') return;
  log(`[inventory] client bug in ${operation}: status ${failure.status}${failure.code ? `, code ${failure.code}` : ''}`);
}
