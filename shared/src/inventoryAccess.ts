import type { Role } from './roles';

/**
 * Who may do what in the inventory, exactly as the role table of contracts/ms-inventory.openapi.yaml says. UI guard only: the
 * API Gateway and the service enforce the roles again. Staff code: import it from `@yawar/shared/inventoryAccess`.
 */

/** GET /stock: the aggregated stock. The only inventory operation a hospital may call. */
export const STOCK_ROLES: readonly Role[] = ['hospital', 'logistics', 'administrator', 'auditor'];

/** GET /stock/summary, GET /units, GET /units/{id} and GET /thresholds. An auditor only reads. */
export const INVENTORY_READ_ROLES: readonly Role[] = ['logistics', 'administrator', 'auditor'];

/** PATCH /units/{id}/state and POST /units/{id}/release. */
export const UNIT_WRITE_ROLES: readonly Role[] = ['logistics'];

/** PUT /thresholds. */
export const THRESHOLD_WRITE_ROLES: readonly Role[] = ['administrator'];

const some = (roles: readonly string[], allowed: readonly Role[]) => roles.some((role) => (allowed as readonly string[]).includes(role));

/** May read the aggregated stock. */
export const canReadStock = (roles: readonly string[]): boolean => some(roles, STOCK_ROLES);

/** May read the summary, the units and the thresholds. */
export const canReadInventory = (roles: readonly string[]): boolean => some(roles, INVENTORY_READ_ROLES);

/** May release, quarantine and discard a unit. */
export const canWriteUnits = (roles: readonly string[]): boolean => some(roles, UNIT_WRITE_ROLES);

/** May replace the stock thresholds. */
export const canEditThresholds = (roles: readonly string[]): boolean => some(roles, THRESHOLD_WRITE_ROLES);
