import { inventoryFailure, inventoryFailureText, type FailureContext, type FailureText, type InventoryFailure } from './inventoryFailure';

export const notificationsFailure = (error: unknown, context?: FailureContext): InventoryFailure => inventoryFailure(error, context);
export const notificationsFailureText = (failure: InventoryFailure): FailureText => inventoryFailureText(failure, 'stock');
