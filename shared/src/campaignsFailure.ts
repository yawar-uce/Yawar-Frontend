import { ApiError } from './api';
import type { FailureContext, FailureText, InventoryFailure, InventoryFailureKind } from './inventoryFailure';
import { parseProblem } from './problem';

/**
 * What a failed call of ms-campaigns means (contracts/ms-campaigns.openapi.yaml), in the shape of `inventoryFailure`: the same
 * kinds, so the screens treat them alike. Staff code: import it from `@yawar/shared/campaignsFailure`.
 */
export type CampaignsFailure = InventoryFailure & {
  /** `campaign-already-open`: the campaign that is open for that blood type and point. */
  campaignId?: string;
};

const BY_CODE: ReadonlyMap<string | undefined, InventoryFailureKind> = new Map<string, InventoryFailureKind>([
  ['stale-campaign', 'stale'],
  // The copy of the screen is old too: somebody launched, closed or cancelled the campaign meanwhile.
  ['invalid-campaign-transition', 'stale'],
  ['concurrent-change', 'concurrent-change'],
  ['if-match-required', 'client-bug'],
  ['idempotency-key-required', 'client-bug'],
  ['idempotency-key-invalid', 'client-bug'],
  ['idempotency-key-reused', 'already-sent'],
]);
const BY_STATUS: Readonly<Record<number, InventoryFailureKind>> = {
  400: 'invalid-request', 401: 'session-expired', 403: 'forbidden', 404: 'not-found', 409: 'rejected', 412: 'stale', 422: 'rejected', 428: 'client-bug', 429: 'rate-limited',
  // The service and the gateway say that nothing was done, even for a write.
  503: 'unavailable',
};

export function campaignsFailure(error: unknown, { write = false }: FailureContext = {}): CampaignsFailure {
  // Anything else was thrown before sending: a programming error.
  if (!(error instanceof ApiError)) return { kind: 'client-bug', status: 0, fields: [] };
  const { status, code, title, detail, fields, retryAfterSeconds } = parseProblem(error);
  const lost: InventoryFailureKind | undefined = status === 0 || status >= 500 ? (write ? 'unknown-outcome' : status === 0 ? 'unreachable' : 'unavailable') : undefined;
  const { campaignId } = (error.problem ?? {}) as { campaignId?: unknown };
  return {
    kind: BY_CODE.get(code) ?? BY_STATUS[status] ?? lost ?? 'unknown',
    status, code, title, detail, fields, retryAfterSeconds,
    ...(typeof campaignId === 'string' && { campaignId }),
  };
}

/** The answers that carry no text of their own, or for which this client says something better. */
const FIXED: Partial<Record<InventoryFailureKind, FailureText>> = {
  'session-expired': { title: 'Tu sesión expiró.', detail: 'Vuelve a ingresar para continuar.' },
  forbidden: { title: 'Sin permiso', detail: 'Tu cuenta no tiene permiso para esta acción.' },
  unavailable: { title: 'El servicio no está disponible.', detail: 'No se hizo ningún cambio. Inténtalo de nuevo.' },
  unreachable: { title: 'No pudimos conectar con el servicio.', detail: 'Revisa tu conexión e inténtalo de nuevo.' },
  'unknown-outcome': { title: 'No sabemos si el cambio se guardó.', detail: 'El servicio tardó demasiado en responder. Recargamos la campaña: revísala antes de repetir la acción.' },
  // Also a refused transition, whose detail names the statuses in English.
  stale: { title: 'La campaña cambió, se recargó.', detail: 'Revisa cómo quedó y repite la acción si aún la quieres.' },
  'already-sent': { title: 'Esta campaña ya fue enviada.', detail: 'Actualiza la lista para verla.' },
  'client-bug': { title: 'No pudimos enviar la solicitud.', detail: 'Es un error de la aplicación. Recarga la página e inténtalo de nuevo.' },
};

/** The Spanish text of a failure: the one of the service as it comes, or a fixed one. */
export function campaignsFailureText({ kind, title, detail, retryAfterSeconds }: CampaignsFailure): FailureText {
  if (kind === 'rate-limited') {
    const wait = retryAfterSeconds !== undefined && retryAfterSeconds > 0 ? `${retryAfterSeconds} s` : 'un minuto';
    return { title: 'Demasiadas solicitudes en poco tiempo.', detail: `Espera ${wait} y vuelve a intentarlo.` };
  }
  if (FIXED[kind]) return FIXED[kind];
  if (title) return { title, detail };
  // A 404 of the gateway, without words.
  if (kind === 'not-found') return { title: 'No encontramos esa campaña.', detail: 'Puede que el enlace esté incompleto.' };
  return { title: 'No se pudo completar la acción.', detail: 'Inténtalo de nuevo más tarde.' };
}

/** True when the screen must read the campaign again before anything else: its copy is old, or a write may have been applied. */
export const needsReload = ({ kind }: CampaignsFailure): boolean => kind === 'stale' || kind === 'unknown-outcome';

/** True when repeating the same call is a reasonable next step (after the reload, when `needsReload` says so). */
export const canRepeat = ({ kind }: CampaignsFailure): boolean => ['rate-limited', 'unavailable', 'unreachable', 'unknown-outcome', 'stale', 'concurrent-change'].includes(kind);
