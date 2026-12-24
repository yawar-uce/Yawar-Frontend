import { inventoryFailure, type InventoryFailure } from './inventoryFailure';

export function traceabilityFailure(error: unknown): InventoryFailure {
  return inventoryFailure(error);
}
