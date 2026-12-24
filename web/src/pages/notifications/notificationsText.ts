/** The screens of the messages (ms-notifications): routes and query keys. */
export const DONOR_INBOX_PATH = '/donor/notifications';
export const CHANNELS_PATH = '/donor/notifications/settings';
export const STAFF_INBOX_PATH = '/staff/notifications';
export const DELIVERIES_PATH = '/staff/notifications/deliveries';

/** Every query of the messages starts with this key, so one invalidation refreshes the bell and the inbox. */
export const NOTIFICATIONS_QUERY_KEY = ['notifications'] as const;

export const TITLE_INBOX = 'Notificaciones';
export const TITLE_CHANNELS = 'Canal de los avisos';
export const TITLE_DELIVERIES = 'Envíos de mensajes';

/** What the link of a message opens, in words. */
export function linkText(link: string): string {
  if (link.startsWith('/donor/appointments')) return 'Ver mis citas';
  if (link.startsWith('/staff/requests/')) return 'Ver la solicitud';
  if (/^\/staff\/(stock|inventory)/.test(link)) return 'Ver las existencias';
  return 'Ver más';
}

/** «Mostrando 1–20 de 21 mensajes». */
export function shownText({ page, size, items, totalItems }: { page: number; size: number; items: readonly unknown[]; totalItems: number }, one: string, many: string): string {
  if (items.length === 0) return '';
  const first = page * size + 1;
  return `Mostrando ${first}–${first + items.length - 1} de ${totalItems} ${totalItems === 1 ? one : many}`;
}
