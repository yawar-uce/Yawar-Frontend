import type { Role } from './roles';

/**
 * Who may do what with the blood requests, as the role table of contracts/ms-distribution.openapi.yaml says. UI guard only: the
 * API Gateway and the service enforce the roles again. Staff code: import it from `@yawar/shared/distributionAccess`.
 */
export const REQUEST_READ_ROLES: readonly Role[] = ['hospital', 'logistics', 'administrator', 'auditor'];

/** POST /requests: a hospital for itself, logistics for the hospital it names. */
export const REQUEST_WRITE_ROLES: readonly Role[] = ['hospital', 'logistics'];

export const canReadRequests = (roles: readonly string[]): boolean => roles.some((role) => (REQUEST_READ_ROLES as readonly string[]).includes(role));

export const canCreateRequests = (roles: readonly string[]): boolean => roles.some((role) => (REQUEST_WRITE_ROLES as readonly string[]).includes(role));

/** A hospital sees and creates only its own requests, whatever other role the account has: the service reads its `site` claim. */
export const ownRequestsOnly = (roles: readonly string[]): boolean => roles.includes('hospital');

export const canCancelRequests = ownRequestsOnly;

/** Dispatch and delivery. */
export const canDispatchRequests = (roles: readonly string[]): boolean => roles.includes('logistics');
