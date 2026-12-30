import type { Role } from './roles';

/**
 * Who may read what of ms-analytics, as the role table of contracts/ms-analytics.openapi.yaml says. UI guard only: the API
 * Gateway and the service enforce the roles again. Staff code: import it from `@yawar/shared/analyticsAccess`.
 */

/** The dashboard, the forecast, the model versions and the reports. */
export const ANALYTICS_READ_ROLES: readonly Role[] = ['recruitment', 'logistics', 'administrator', 'auditor'];

/** The units at risk of expiring: recruitment does not see them. */
export const EXPIRY_RISK_ROLES: readonly Role[] = ['logistics', 'administrator', 'auditor'];

/** Train the forecast again and follow the run. */
export const TRAIN_ROLES: readonly Role[] = ['administrator'];

const has = (allowed: readonly Role[], roles: readonly string[]) => roles.some((role) => (allowed as readonly string[]).includes(role));

/** A caller with several roles gets the widest of them. */
export const canSeeExpiryRisk = (roles: readonly string[]): boolean => has(EXPIRY_RISK_ROLES, roles);
export const canTrainModels = (roles: readonly string[]): boolean => has(TRAIN_ROLES, roles);
