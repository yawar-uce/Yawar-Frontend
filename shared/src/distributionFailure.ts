import { inventoryFailure, inventoryFailureText, needsReload, type FailureContext, type FailureText, type InventoryFailure, type InventoryFailureKind } from './inventoryFailure';

/**
 * What a failed call of ms-distribution means. The gateway, the lost answers and the codes every service shares are read by
 * `inventoryFailure`; here are only the codes of this service (contracts/ms-distribution.openapi.yaml). Import it from
 * `@yawar/shared/distributionFailure`.
 */
export type DistributionFailureKind =
  | InventoryFailureKind
  /** 409 `saga-step-in-progress`: ms-inventory has not answered the last step yet. */
  | 'step-in-progress'
  /** 422 `idempotency-key-reused`: the key of this intent already created a request. */
  | 'already-sent';

export interface DistributionFailure extends Omit<InventoryFailure, 'kind'> {
  kind: DistributionFailureKind;
}

const KINDS: ReadonlyMap<string | undefined, DistributionFailureKind> = new Map<string, DistributionFailureKind>([
  ['idempotency-key-required', 'client-bug'],
  ['idempotency-key-invalid', 'client-bug'],
  // A 403 with a code is about the hospital of the account: its text says what to do, unlike the bare 403 of the gateway.
  ['hospital-site-missing', 'rejected'],
  ['hospital-site-invalid', 'rejected'],
  ['hospital-not-allowed', 'rejected'],
  ['request-not-found', 'not-found'],
  ['invalid-request-transition', 'rejected'],
  ['saga-step-in-progress', 'step-in-progress'],
  ['idempotency-key-reused', 'already-sent'],
]);

export function distributionFailure(error: unknown, context?: FailureContext): DistributionFailure {
  const failure = inventoryFailure(error, context);
  return { ...failure, kind: KINDS.get(failure.code) ?? failure.kind };
}

/** The Spanish text of a failure: the one of the service as it comes, except where this client says something better. */
export function distributionFailureText(failure: DistributionFailure): FailureText {
  switch (failure.kind) {
    case 'stale':
      return { title: 'La solicitud cambió, se recargaron los datos.', detail: 'Revisa los datos actuales y vuelve a intentarlo.' };
    case 'step-in-progress':
      return { title: 'Hay una acción en curso, espera un momento.' };
    case 'already-sent':
      return { title: 'Esta solicitud ya fue enviada.', detail: 'Búscala en la lista de solicitudes antes de registrar otra.' };
    default:
      return inventoryFailureText(failure as InventoryFailure, 'stock');
  }
}

/** True when the request must be read again before anything else. */
export const mustReload = (failure: DistributionFailure): boolean =>
  failure.kind === 'step-in-progress' || failure.code === 'invalid-request-transition' || needsReload(failure as InventoryFailure);
