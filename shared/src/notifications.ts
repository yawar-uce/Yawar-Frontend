import type { ApiClient, ApiResponse } from './api';
import { isIdempotencyKey } from './idempotencyKey';
import type { Page } from './traceability';

/**
 * The messages (ms-notifications): the inbox of every role, the channel of the donor, the delivery log and the request to a donor
 * to contact the blood bank, typed exactly as contracts/ms-notifications.openapi.yaml says (notifications.contract.test.ts keeps
 * both equal). Import it from `@yawar/shared/notifications`, never from the barrel: the first load does not need it.
 */
export const NOTIFICATION_KINDS = [
  'APPOINTMENT_BOOKED', 'APPOINTMENT_RESCHEDULED', 'APPOINTMENT_REMINDER', 'APPOINTMENT_CANCELLED', 'DONATION_THANKS', 'CAN_DONATE_AGAIN', 'CONTACT_BLOOD_BANK', 'CAMPAIGN_INVITATION',
  'STOCK_CRITICAL', 'REQUEST_RESERVED', 'REQUEST_DISPATCHED', 'REQUEST_DELIVERED', 'REQUEST_REJECTED', 'REQUEST_CANCELLED', 'REQUEST_FAILED',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** What a donor can choose. PUSH does not exist yet: it is delivered by email. */
export const CHANNELS = ['EMAIL', 'TELEGRAM', 'PUSH'] as const;
export type Channel = (typeof CHANNELS)[number];
/** What a message really goes out by. */
export const DELIVERY_CHANNELS = ['EMAIL', 'TELEGRAM'] as const;
export type DeliveryChannel = (typeof DELIVERY_CHANNELS)[number];
export const DELIVERY_STATUSES = ['PENDING', 'SENT', 'FAILED', 'CANCELLED'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];
export const CONTACT_STATUSES = ['PENDING', 'SENT', 'FAILED', 'IN_APP_ONLY'] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];
export const REACHABILITIES = ['REACHABLE', 'IN_APP_ONLY', 'UNREACHABLE', 'UNKNOWN'] as const;
export type Reachability = (typeof REACHABILITIES)[number];

/** One message of the inbox (schema Notification). `title` and `body` are Spanish text without markup. */
export interface Notification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  /** Path of this app where to go on; see `internalLink`. */
  link?: string | null;
  createdAt: string;
  /** When this caller read it; null when unread. */
  readAt?: string | null;
}

export interface UnreadCount {
  unread: number;
}

export interface TelegramSettings {
  /** This environment has a bot; when false only email is offered. */
  available: boolean;
  linked: boolean;
  chatId?: string | null;
  linkedAt?: string | null;
}

export interface NotificationConsents {
  /** The messages of the appointments depend on this one. */
  dataProcessing: boolean;
  /** «Ya puedes volver a donar» depends on this one. */
  communications: boolean;
}

export interface ReminderAppointment {
  appointmentId: string;
  date: string;
  startsAt?: string | null;
  pointName?: string | null;
  pointAddress?: string | null;
  reminderAt?: string | null;
}

/** Everything the service stores about the donor, except the messages (schema Settings). */
export interface NotificationSettings {
  donorId: string;
  channel: Channel;
  /** Null: only the inbox, because there is no verified email nor linked chat. */
  effectiveChannel?: DeliveryChannel | null;
  email?: string | null;
  telegram: TelegramSettings;
  consents: NotificationConsents;
  eligible?: boolean | null;
  /**
   * False: the person asked not to receive campaign invitations. The contract always sends it; it is optional here because a service
   * deployed before the invitations (YAW-410 of the backend) does not, and then the screen offers no switch.
   */
  campaignInvitations?: boolean;
  appointments: ReminderAppointment[];
  /** The ETag is `"<version>"`. */
  version: number;
}

/** A one-time link: it holds a code, so it is never stored nor logged. */
export interface TelegramLink {
  url: string;
  expiresAt: string;
}

/** One entry of the delivery log (schema Delivery): never an address nor a text. */
export interface Delivery {
  id: string;
  notificationId: string;
  donorId?: string | null;
  kind: NotificationKind;
  channel: DeliveryChannel;
  status: DeliveryStatus;
  attempts: number;
  errorCode?: string | null;
  createdAt: string;
  nextAttemptAt?: string | null;
  sentAt?: string | null;
}

/** A request to a donor to contact the blood bank (schema ContactRequest). Never a reason. */
export interface ContactRequest {
  id: string;
  donorId: string;
  requestedBy: string;
  requestedAt: string;
  status: ContactStatus;
}

export interface ContactRequestPage extends Page<ContactRequest> {
  donorId: string;
  reachability: Reachability;
}

export const NOTIFICATION_PAGE_SIZE = 20;
export const NOTIFICATION_PAGE_SIZE_MAX = 50;
export const NOTIFICATION_PAGE_MAX = 10_000;

export interface DeliveryFilters {
  status?: DeliveryStatus;
  channel?: DeliveryChannel;
  donorId?: string;
  /** Local dates of Ecuador (yyyy-mm-dd), both included. */
  from?: string;
  to?: string;
}

const BASE = '/api/v1/notifications';

/** The path with the parameters that are set. */
function withParams(path: string, params: object): `/${string}` {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (value !== undefined && value !== '') query.set(name, String(value));
  return `${BASE}${path}?${query.toString()}`;
}

function pageOf(page = 0, size = NOTIFICATION_PAGE_SIZE) {
  if (!Number.isInteger(page) || page < 0 || page > NOTIFICATION_PAGE_MAX) throw new RangeError(`The page must be an integer from 0 to ${NOTIFICATION_PAGE_MAX}`);
  if (!Number.isInteger(size) || size < 1 || size > NOTIFICATION_PAGE_SIZE_MAX) throw new RangeError(`The size must be an integer from 1 to ${NOTIFICATION_PAGE_SIZE_MAX}`);
  return { page, size };
}

/** The inbox of the caller, the newest message first. */
export function listNotifications(api: ApiClient, { unread, page, size }: { unread?: boolean; page?: number; size?: number } = {}, signal?: AbortSignal): Promise<ApiResponse<Page<Notification>>> {
  return api.request(withParams('', { unread: unread || undefined, ...pageOf(page, size) }), { signal });
}

/** The number for the bell. */
export const getUnreadCount = (api: ApiClient, signal?: AbortSignal): Promise<ApiResponse<UnreadCount>> => api.request(`${BASE}/unread-count`, { signal });

/** Marks a message as read by the caller; repeating it changes nothing. */
export function markRead(api: ApiClient, id: string): Promise<ApiResponse<void>> {
  if (id === '') throw new RangeError('A message is required');
  return api.request(`${BASE}/${encodeURIComponent(id)}/read`, { method: 'POST' });
}

export const markAllRead = (api: ApiClient): Promise<ApiResponse<void>> => api.request(`${BASE}/read-all`, { method: 'POST' });

export const getSettings = (api: ApiClient, signal?: AbortSignal): Promise<ApiResponse<NotificationSettings>> => api.request(`${BASE}/settings`, { signal });

/**
 * Chooses the channel and, when `more` says so, whether campaign invitations are received (left out, they do not change). `read` is
 * the answer being changed: its ETag goes in If-Match (412 `stale-settings` when it is old).
 */
export function updateSettings(
  api: ApiClient,
  channel: Channel,
  read: Pick<ApiResponse<NotificationSettings>, 'etag' | 'data'>,
  more: Pick<NotificationSettings, 'campaignInvitations'> = {},
): Promise<ApiResponse<NotificationSettings>> {
  const body = { channel, ...(more.campaignInvitations !== undefined && { campaignInvitations: more.campaignInvitations }) };
  return api.request(`${BASE}/settings`, { method: 'PUT', body, headers: { 'If-Match': read.etag ?? `"${read.data.version}"` } });
}

/** A one-time link to connect Telegram; a new one cancels the one before. The settings say when it was used. */
export const createTelegramLink = (api: ApiClient): Promise<ApiResponse<TelegramLink>> => api.request(`${BASE}/telegram-links`, { method: 'POST' });

export const deleteTelegramLink = (api: ApiClient): Promise<ApiResponse<void>> => api.request(`${BASE}/telegram-link`, { method: 'DELETE' });

/** The delivery log, the newest first. */
export function listDeliveries(api: ApiClient, { page, size, ...filters }: DeliveryFilters & { page?: number; size?: number } = {}, signal?: AbortSignal): Promise<ApiResponse<Page<Delivery>>> {
  return api.request(withParams('/deliveries', { ...filters, ...pageOf(page, size) }), { signal });
}

/** Asks a donor to contact the blood bank. `key`: one per intent, the same on every retry of it. No reason nor text exists. */
export function createContactRequest(api: ApiClient, donorId: string, key: string): Promise<ApiResponse<ContactRequest>> {
  if (!isIdempotencyKey(key)) throw new RangeError('The Idempotency-Key is not valid');
  return api.request(`${BASE}/contact-requests`, { method: 'POST', body: { donorId }, headers: { 'Idempotency-Key': key } });
}

/** The requests already made to a donor, the newest first, and whether the donor can be reached. */
export function listContactRequests(api: ApiClient, donorId: string, signal?: AbortSignal): Promise<ApiResponse<ContactRequestPage>> {
  return api.request(withParams('/contact-requests', { donorId, ...pageOf() }), { signal });
}

/** The longest code of an unsubscribe link the service takes. */
export const UNSUBSCRIBE_CODE_MAX = 200;

/**
 * Stops the campaign invitations of whoever received the link with this code. Public: it needs no session. The service answers 204
 * whether the code is good, used, expired or made up, so the answer never says whose it was.
 */
export function unsubscribeFromCampaigns(api: ApiClient, code: string): Promise<ApiResponse<void>> {
  if (code.length < 1 || code.length > UNSUBSCRIBE_CODE_MAX) throw new RangeError(`An unsubscribe code has 1 to ${UNSUBSCRIBE_CODE_MAX} characters`);
  return api.request(`${BASE}/campaigns/unsubscribe`, { method: 'POST', body: { code } });
}
