import type { Role } from './roles';

/**
 * Who may do what in the messages, as the role table of contracts/ms-notifications.openapi.yaml says. UI guard only: the API
 * Gateway and the service enforce the roles again. Import it from `@yawar/shared/notificationsAccess`.
 */

/** The delivery log (GET /notifications/deliveries). */
export const DELIVERY_ROLES: readonly Role[] = ['administrator', 'auditor'];

/** Asks a donor to contact the blood bank (POST and GET /notifications/contact-requests). */
export const canAskForContact = (roles: readonly string[]): boolean => roles.includes('administrator');
