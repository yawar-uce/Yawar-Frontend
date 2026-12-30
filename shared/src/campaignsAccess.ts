import type { Role } from './roles';

/**
 * Who may do what in the campaigns, as the role table of contracts/ms-campaigns.openapi.yaml says. UI guard only: the API
 * Gateway and the service enforce the roles again. Staff code: import it from `@yawar/shared/campaignsAccess`.
 */

/** The list, one campaign, the templates and the results. */
export const CAMPAIGN_READ_ROLES: readonly Role[] = ['recruitment', 'administrator', 'auditor'];

/** Create, change, count again, launch, cancel and close. */
export const CAMPAIGN_WRITE_ROLES: readonly Role[] = ['recruitment', 'administrator'];

/** May create, change, launch, cancel and close: a caller with several roles gets the widest of them. */
export const canManageCampaigns = (roles: readonly string[]): boolean => roles.some((role) => (CAMPAIGN_WRITE_ROLES as readonly string[]).includes(role));
