/** The screens of the messages (ms-notifications): routes and query keys. */
export const DONOR_INBOX_PATH = '/donor/notifications';
export const STAFF_INBOX_PATH = '/staff/notifications';

/** Every query of the messages starts with this key, so one invalidation refreshes the bell and the inbox. */
export const NOTIFICATIONS_QUERY_KEY = ['notifications'] as const;
