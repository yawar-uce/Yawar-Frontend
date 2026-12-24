import type { Role } from './roles';

/**
 * Who may do what in the traceability, as the role table of contracts/ms-traceability.openapi.yaml says. UI guard only: the API
 * Gateway and the service enforce the roles again. Staff code: import it from `@yawar/shared/traceabilityAccess`.
 */

/** GET /traceability/units and /traceability/units/{id}. */
export const TRACE_ROLES: readonly Role[] = ['logistics', 'administrator', 'auditor'];

/** GET /traceability/events, its export and /traceability/integrity; and the filter `donorId`. */
export const LEDGER_ROLES: readonly Role[] = ['administrator', 'auditor'];

/** May read the ledger and see `donorId`: a caller with several roles gets the widest of them. */
export const canSeeDonor = (roles: readonly string[]): boolean => roles.some((role) => (LEDGER_ROLES as readonly string[]).includes(role));
