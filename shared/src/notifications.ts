import type { ApiClient, ApiResponse } from './api';
import type { Page } from './traceability';

/**
 * The messages (ms-notifications): the inbox of every role, the channel of the donor, the delivery log and the request to a donor
 * to contact the blood bank, typed exactly as contracts/ms-notifications.openapi.yaml says (notifications.contract.test.ts keeps
 * both equal). Import it from `@yawar/shared/notifications`, never from the barrel: the first load does not need it.
 */
export const NOTIFICATION_KINDS = [
  'APPOINTMENT_BOOKED', 'APPOINTMENT_RESCHEDULED', 'APPOINTMENT_REMINDER', 'APPOINTMENT_CANCELLED', 'DONATION_THANKS', 'CAN_DONATE_AGAIN', 'CONTACT_BLOOD_BANK',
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

const todo = (...used: unknown[]): never => {
  throw new Error(`not implemented (${used.length})`);
};
export const listNotifications = (api: ApiClient, page: { unread?: boolean; page?: number; size?: number } = {}, signal?: AbortSignal): Promise<ApiResponse<Page<Notification>>> => todo(api, page, signal);
export const getUnreadCount = (api: ApiClient, signal?: AbortSignal): Promise<ApiResponse<UnreadCount>> => todo(api, signal);
export const markRead = (api: ApiClient, id: string): Promise<ApiResponse<void>> => todo(api, id);
export const markAllRead = (api: ApiClient): Promise<ApiResponse<void>> => todo(api);
export const getSettings = (api: ApiClient, signal?: AbortSignal): Promise<ApiResponse<NotificationSettings>> => todo(api, signal);
export const updateSettings = (api: ApiClient, channel: Channel, read: Pick<ApiResponse<NotificationSettings>, 'etag' | 'data'>): Promise<ApiResponse<NotificationSettings>> => todo(api, channel, read);
export const createTelegramLink = (api: ApiClient): Promise<ApiResponse<TelegramLink>> => todo(api);
export const deleteTelegramLink = (api: ApiClient): Promise<ApiResponse<void>> => todo(api);
export const listDeliveries = (api: ApiClient, filters: DeliveryFilters & { page?: number; size?: number } = {}, signal?: AbortSignal): Promise<ApiResponse<Page<Delivery>>> => todo(api, filters, signal);
export const createContactRequest = (api: ApiClient, donorId: string, key: string): Promise<ApiResponse<ContactRequest>> => todo(api, donorId, key);
export const listContactRequests = (api: ApiClient, donorId: string, signal?: AbortSignal): Promise<ApiResponse<ContactRequestPage>> => todo(api, donorId, signal);
