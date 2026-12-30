import type { Channel, ContactStatus, DeliveryStatus, NotificationKind, Reachability } from './notifications';

/** How the screens WRITE the messages. `title` and `body` come from the service. Import it from `@yawar/shared/notificationsView`. */

/** What the bell says to a screen reader. */
export function unreadText(unread: number): string {
  if (unread === 0) return 'Sin mensajes nuevos';
  return unread === 1 ? '1 mensaje sin leer' : `${unread} mensajes sin leer`;
}

/** The count on the bell: it never takes more than three characters. */
export const badgeText = (unread: number): string => (unread > 99 ? '99+' : String(unread));

/** The link of a message when it is a path of the donor or of the staff screens; anything else is not followed. */
export const internalLink = (link: string | null | undefined): string | undefined => (link && /^\/(donor|staff)\/(?!.*\.\.)[\w\-./?=&%]+$/.test(link) ? link : undefined);

const lookup = (table: Readonly<Record<string, string>>, key: string): string => (Object.hasOwn(table, key) ? table[key] : key);

const KIND_TEXT: Readonly<Record<NotificationKind, string>> = {
  APPOINTMENT_BOOKED: 'Cita reservada',
  APPOINTMENT_RESCHEDULED: 'Cita reprogramada',
  APPOINTMENT_REMINDER: 'Recordatorio de cita',
  APPOINTMENT_CANCELLED: 'Cita cancelada',
  DONATION_THANKS: 'Agradecimiento por donar',
  CAN_DONATE_AGAIN: 'Ya puede volver a donar',
  CONTACT_BLOOD_BANK: 'Pedido de comunicarse con el banco',
  CAMPAIGN_INVITATION: 'Invitación a donar',
  STOCK_CRITICAL: 'Existencias críticas',
  REQUEST_RESERVED: 'Solicitud reservada',
  REQUEST_DISPATCHED: 'Solicitud despachada',
  REQUEST_DELIVERED: 'Solicitud entregada',
  REQUEST_REJECTED: 'Solicitud rechazada',
  REQUEST_CANCELLED: 'Solicitud cancelada',
  REQUEST_FAILED: 'Solicitud fallida',
};
export const kindText = (kind: string): string => lookup(KIND_TEXT, kind);

const CHANNEL_TEXT: Readonly<Record<Channel, string>> = { EMAIL: 'Correo electrónico', TELEGRAM: 'Telegram', PUSH: 'Avisos en el teléfono' };
export const channelText = (channel: string): string => lookup(CHANNEL_TEXT, channel);

const STATUS_TEXT: Readonly<Record<DeliveryStatus, string>> = { PENDING: 'Pendiente', SENT: 'Enviado', FAILED: 'Fallido', CANCELLED: 'Cancelado' };
export const deliveryStatusText = (status: string): string => lookup(STATUS_TEXT, status);

const ERROR_TEXT: Readonly<Record<string, string>> = {
  TIMEOUT: 'El canal tardó demasiado en responder',
  UNAVAILABLE: 'El canal no estaba disponible',
  RATE_LIMITED: 'El canal pidió esperar',
  BLOCKED: 'La persona bloqueó el bot',
  REJECTED: 'El canal rechazó el mensaje',
  NO_ADDRESS: 'No hay una dirección verificada',
  EXPIRED: 'La cita empezó antes de poder enviarlo',
};
export const deliveryErrorText = (code: string): string => lookup(ERROR_TEXT, code);

/** The fixed message a donor receives when the administrator asks them to call. The service writes it; no text can be added. */
export const CONTACT_MESSAGE = 'Comunícate con el banco de sangre';

const CONTACT_STATUS_TEXT: Readonly<Record<ContactStatus, string>> = { PENDING: 'En camino', SENT: 'Entregado', FAILED: 'No se pudo entregar', IN_APP_ONLY: 'Solo en la aplicación' };
export const contactStatusText = (status: string): string => lookup(CONTACT_STATUS_TEXT, status);

const REACHABILITY_TEXT: Readonly<Record<Reachability, string>> = {
  REACHABLE: 'Recibirá el mensaje por el canal que eligió y en sus notificaciones.',
  IN_APP_ONLY: 'Solo lo verá en la aplicación: no tiene un correo verificado ni un Telegram vinculado.',
  UNREACHABLE: 'Ya no es posible contactar a esta persona: eliminó su cuenta.',
  UNKNOWN: 'No tenemos datos de contacto de esta persona.',
};
export const reachabilityText = (reachability: string): string => lookup(REACHABILITY_TEXT, reachability);
