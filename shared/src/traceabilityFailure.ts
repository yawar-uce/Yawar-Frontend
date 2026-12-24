import { inventoryFailure, type InventoryFailure } from './inventoryFailure';

/**
 * What a failed read of ms-traceability means. Its answers are the ones `inventoryFailure` already reads (the gateway, a lost
 * answer, `invalid-request`, `unit-not-found`), and `inventoryFailureText` writes them; only `donor-filter-not-allowed` is its own:
 * a 403 with a text that says why. Import it from `@yawar/shared/traceabilityFailure`.
 */
export function traceabilityFailure(error: unknown): InventoryFailure {
  const failure = inventoryFailure(error);
  return failure.code === 'donor-filter-not-allowed' ? { ...failure, kind: 'rejected' } : failure;
}
