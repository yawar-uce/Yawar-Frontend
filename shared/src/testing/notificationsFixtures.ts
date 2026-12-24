import type { ProblemDetail } from '../api';
import type { ContactRequest, Delivery, Notification, NotificationSettings, TelegramLink } from '../notifications';
import { DISTRIBUTION_REQUESTS } from './distributionFixtures';
import { DONOR_ID } from './traceabilityFixtures';

/**
 * Canonical payloads of ms-notifications, written from contracts/ms-notifications.openapi.yaml. notifications.contract.test.ts
 * validates them against the snapshot. Test data only (subpath "./testing/notifications").
 */
export const NOTIFICATIONS_NOW = '2026-12-23T15:05:00Z';

const message = (n: number, kind: Notification['kind'], title: string, body: string, link: string | null, readAt: string | null = null): Notification => ({
  id: `e1${String(n).padStart(6, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`,
  kind,
  title,
  body,
  link,
  createdAt: new Date(Date.parse('2026-12-23T15:00:00Z') - n * 3_600_000).toISOString().replace('.000', ''),
  readAt,
});

/** The inbox of the donor, the newest first: three without reading. */
export const DONOR_MESSAGES: readonly Notification[] = [
  message(1, 'APPOINTMENT_BOOKED', 'Tu cita para donar está confirmada', 'Te esperamos el viernes 8 de enero de 2027 a las 09:30 en Centro de Donación Norte, Av. de la Prensa N45-12, Quito.', '/donor/appointments'),
  message(2, 'DONATION_THANKS', 'Gracias por donar', 'Tu donación ya está en la red. Gracias por ayudar.', null),
  message(3, 'CONTACT_BLOOD_BANK', 'Comunícate con el banco de sangre', 'El banco de sangre necesita hablar contigo. Llama al 02 000 0000, de lunes a viernes de 08:00 a 16:00.', null),
  message(4, 'APPOINTMENT_REMINDER', 'Mañana tienes tu cita', 'Te esperamos mañana a las 09:30 en Centro de Donación Norte.', '/donor/appointments', '2026-12-23T11:30:00Z'),
];

/** The messages of the staff: a hospital, logistics and administration. */
export const HOSPITAL_MESSAGES: readonly Notification[] = [
  message(11, 'REQUEST_RESERVED', 'Tu solicitud tiene unidades reservadas', 'Reservamos 2 unidades para tu solicitud. Las despacharemos pronto.', `/staff/requests/${DISTRIBUTION_REQUESTS[0].id}`),
  message(12, 'STOCK_CRITICAL', 'Existencias críticas de O-', 'Quedan pocas unidades de O- en la red.', '/staff/stock', '2026-12-23T04:00:00Z'),
];
export const STAFF_MESSAGES: readonly Notification[] = [
  message(21, 'STOCK_CRITICAL', 'Existencias críticas de O-', 'Quedan 1 unidad de O- y el mínimo es 5.', '/staff/inventory'),
  message(22, 'REQUEST_FAILED', 'Una solicitud no se pudo atender', 'La reserva venció varias veces sin despacho.', `/staff/requests/${DISTRIBUTION_REQUESTS[0].id}`),
];

export const SETTINGS_EMAIL: NotificationSettings = {
  donorId: DONOR_ID,
  channel: 'EMAIL',
  effectiveChannel: 'EMAIL',
  email: 'persona@example.com',
  telegram: { available: true, linked: false, chatId: null, linkedAt: null },
  consents: { dataProcessing: true, communications: false },
  eligible: true,
  campaignInvitations: true,
  appointments: [
    {
      appointmentId: '1c9d3a77-0b0e-4a0b-9f59-7f0e8f6a5d01',
      date: '2027-01-08',
      startsAt: '2027-01-08T14:30:00Z',
      pointName: 'Centro de Donación Norte',
      pointAddress: 'Av. de la Prensa N45-12, Quito',
      reminderAt: '2027-01-07T14:30:00Z',
    },
  ],
  version: 4,
};
export const SETTINGS_TELEGRAM: NotificationSettings = {
  ...SETTINGS_EMAIL,
  channel: 'TELEGRAM',
  effectiveChannel: 'TELEGRAM',
  telegram: { available: true, linked: true, chatId: '123456789', linkedAt: '2026-12-23T15:04:00Z' },
  version: 5,
};
/**
 * Agreed with the backend for its YAW-410 and not in docs/openapi/ms-notifications.yaml yet (that file is compared with what the
 * service serves, so it changes together with the implementation): `Settings.campaignInvitations` (boolean, always present, true
 * by default), `UpdateSettings.campaignInvitations` (optional: absent, no change) and the public
 * `POST /notifications/campaigns/unsubscribe` with `{ code }` (1 to 200 characters): 204 always, 400 `invalid-request`, 429.
 * notifications.contract.test.ts fails on purpose the day the snapshot brings them: then this list is emptied.
 */
export const AGREED_NOT_IN_SNAPSHOT: Readonly<Record<string, readonly string[]>> = { Settings: ['campaignInvitations'] };

/** A body as the snapshot knows it, without the members agreed after it: only to validate it against the snapshot. */
export function asInSnapshot(schema: string, body: unknown): unknown {
  const agreed = AGREED_NOT_IN_SNAPSHOT[schema];
  if (!agreed || typeof body !== 'object' || body === null) return body;
  return Object.fromEntries(Object.entries(body).filter(([name]) => !agreed.includes(name)));
}

/** The code of the unsubscribe link the donor of the settings received; any other code belongs to nobody. */
export const UNSUBSCRIBE_CODE = 'b3B0LW91dC1kZS1wcnVlYmEtMDAx';
export const TELEGRAM_LINK: TelegramLink = { url: 'https://t.me/yawar_bot?start=ONE-TIME-CODE', expiresAt: '2026-12-23T15:15:00Z' };

const delivery = (n: number, fields: Partial<Delivery>): Delivery => ({
  id: `f1${String(n).padStart(6, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`,
  notificationId: DONOR_MESSAGES[0].id,
  donorId: DONOR_ID,
  kind: 'APPOINTMENT_BOOKED',
  channel: 'TELEGRAM',
  status: 'SENT',
  attempts: 1,
  errorCode: null,
  createdAt: DONOR_MESSAGES[0].createdAt,
  nextAttemptAt: null,
  sentAt: '2026-12-23T14:00:01Z',
  ...fields,
});
export const DELIVERIES: readonly Delivery[] = [
  delivery(1, {}),
  delivery(2, { channel: 'EMAIL', status: 'PENDING', attempts: 2, errorCode: 'TIMEOUT', nextAttemptAt: '2026-12-23T15:10:00Z', sentAt: null }),
  delivery(3, { kind: 'CONTACT_BLOOD_BANK', status: 'FAILED', attempts: 5, errorCode: 'BLOCKED', createdAt: '2026-12-22T14:00:00Z', sentAt: null }),
  delivery(4, { kind: 'CAN_DONATE_AGAIN', channel: 'EMAIL', status: 'CANCELLED', attempts: 0, donorId: null, createdAt: '2026-12-21T14:00:00Z', sentAt: null }),
];

export const CONTACT_REQUEST: ContactRequest = {
  id: '71d3c9b0-3c5b-4d8e-8b7a-6f5e4d3c2b1a',
  donorId: DONOR_ID,
  requestedBy: '0b7f6a3e-58c1-4a0e-9c36-1f2d3e4a5b6c',
  requestedAt: '2026-12-23T15:00:00Z',
  status: 'PENDING',
};

const BASE = '/api/v1/notifications';
const problem = (status: number, code: string, title: string, detail: string, path: string, extra: Partial<ProblemDetail> & { code?: string } = {}) => ({
  type: `https://yawar.ec/problems/${code}`,
  title,
  status,
  detail,
  instance: BASE + path,
  ...extra,
});
/** Problem bodies of the service, with its words (the examples of the contract and the answers of the backend, YAW-393). */
export const NOTIFICATION_PROBLEMS = {
  invalidRequest: problem(400, 'invalid-request', 'Datos no válidos', 'Revisa los datos enviados.', '', { fields: ['size'] }),
  keyRequired: problem(400, 'idempotency-key-required', 'Falta Idempotency-Key', 'Envía en Idempotency-Key una clave única para esta solicitud.', '/contact-requests'),
  keyInvalid: problem(400, 'idempotency-key-invalid', 'Idempotency-Key no válida', 'La clave debe tener de 8 a 64 letras, dígitos o los signos . _ : -', '/contact-requests'),
  siteMissing: problem(403, 'hospital-site-missing', 'Cuenta sin hospital asignado', 'Tu cuenta no tiene un hospital asignado. Pide al administrador que registre tu sede.', ''),
  siteInvalid: problem(403, 'hospital-site-invalid', 'Hospital no válido', 'La sede de tu cuenta no tiene un formato válido. Pide al administrador que la corrija.', ''),
  notFound: problem(404, 'notification-not-found', 'Mensaje no encontrado', 'No encontramos ese mensaje en tu bandeja.', '/x/read'),
  donorNotFound: problem(404, 'donor-not-found', 'Donante no encontrado', 'No existe un donante con ese id.', '/contact-requests'),
  notReady: problem(409, 'donor-not-ready', 'Tu perfil se está preparando', 'Estamos terminando de preparar tu perfil. Intenta de nuevo en unos segundos.', '/settings'),
  notLinked: problem(409, 'telegram-not-linked', 'Telegram sin vincular', 'Vincula primero tu cuenta de Telegram.', '/settings'),
  noBot: problem(409, 'telegram-not-available', 'Telegram no disponible', 'Por ahora solo podemos escribirte por correo.', '/telegram-links'),
  notReachable: problem(409, 'donor-not-reachable', 'Donante no contactable', 'La persona eliminó su cuenta y no conservamos sus datos de contacto.', '/contact-requests'),
  stale: problem(412, 'stale-settings', 'Tus preferencias cambiaron', 'Tus preferencias cambiaron desde que las leíste. Vuelve a cargarlas y repite el cambio.', '/settings'),
  keyReused: problem(422, 'idempotency-key-reused', 'Clave de idempotencia ya usada', 'Esa clave ya se usó para una solicitud con otros datos.', '/contact-requests'),
  ifMatch: problem(428, 'if-match-required', 'Falta If-Match', 'Envía en If-Match la versión que estás editando.', '/settings'),
  linkLimit: problem(429, 'telegram-link-limit', 'Demasiados enlaces', 'Pediste demasiados enlaces en la última hora. Espera un momento e inténtalo de nuevo.', '/telegram-links'),
} as const;
