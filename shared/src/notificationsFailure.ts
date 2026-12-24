import { inventoryFailure, inventoryFailureText, type FailureContext, type FailureText, type InventoryFailure, type InventoryFailureKind } from './inventoryFailure';

/**
 * What a failed call of ms-notifications means. The gateway, the lost answers and the codes every service shares are read by
 * `inventoryFailure`; here are only the codes of this service (contracts/ms-notifications.openapi.yaml). Import it from
 * `@yawar/shared/notificationsFailure`.
 */
const KINDS: ReadonlyMap<string | undefined, InventoryFailureKind> = new Map<string, InventoryFailureKind>([
  ['idempotency-key-required', 'client-bug'],
  ['idempotency-key-invalid', 'client-bug'],
  ['idempotency-key-reused', 'already-sent'],
  // A 403 with a code is about the hospital of the account: its text says what to do, unlike the bare 403 of the gateway.
  ['hospital-site-missing', 'rejected'],
  ['hospital-site-invalid', 'rejected'],
  ['notification-not-found', 'not-found'],
  ['donor-not-found', 'not-found'],
  // Seconds after the first sign-in: nothing was done, the same call can be repeated.
  ['donor-not-ready', 'concurrent-change'],
  ['telegram-not-linked', 'rejected'],
  ['telegram-not-available', 'rejected'],
  ['donor-not-reachable', 'rejected'],
  ['stale-settings', 'stale'],
]);

export function notificationsFailure(error: unknown, context?: FailureContext): InventoryFailure {
  const failure = inventoryFailure(error, context);
  return { ...failure, kind: KINDS.get(failure.code) ?? failure.kind };
}

/** The Spanish text of a failure: the one of the service as it comes, except where this client says something better. */
export function notificationsFailureText(failure: InventoryFailure): FailureText {
  if (failure.kind === 'stale') return { title: 'Tus preferencias cambiaron, se recargaron.', detail: 'Revísalas y repite el cambio si aún lo quieres.' };
  if (failure.kind === 'already-sent') return { title: 'Esta solicitud ya fue enviada.', detail: 'Actualiza para ver su estado.' };
  // Its own limit, by the hour: the words of the gateway's limit («en poco tiempo») would be wrong.
  if (failure.code === 'telegram-link-limit' && failure.title) return { title: failure.title, detail: failure.detail };
  return inventoryFailureText(failure, 'stock');
}
