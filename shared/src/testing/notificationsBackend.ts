import { isIdempotencyKey } from '../idempotencyKey';
import { CHANNELS, UNSUBSCRIBE_CODE_MAX, type Channel, type ContactRequest, type Notification, type NotificationSettings, type Reachability } from '../notifications';
import { canAskForContact, DELIVERY_ROLES } from '../notificationsAccess';
import {
  CONTACT_REQUEST, DELIVERIES, DONOR_MESSAGES, HOSPITAL_MESSAGES, NOTIFICATION_PROBLEMS as PROBLEMS, NOTIFICATIONS_NOW, SETTINGS_EMAIL, SETTINGS_TELEGRAM, STAFF_MESSAGES, TELEGRAM_LINK, UNSUBSCRIBE_CODE,
} from './notificationsFixtures';
import { tracePageOf } from './traceabilityFixtures';

/**
 * A simulated ms-notifications written by hand from contracts/ms-notifications.openapi.yaml, in memory: one inbox, the channel of
 * a donor with its version, the bot of Telegram (`linkTelegram` is the donor pressing Start), the log and the contact requests.
 * The unit tests of the screens use it as a `fetch` and the end-to-end tests behind page.route
 * (web/e2e-mock/notificationsBackend.ts). Test code only (subpath "./testing/notificationsBackend").
 */
export interface NotificationCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body?: unknown;
  ifMatch?: string | null;
  idempotencyKey?: string | null;
}

export interface NotificationAnswer {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** The schema of the contract the body must follow. */
  schema?: string;
}

export interface NotificationData {
  /** The inbox; by default the one of the first role that asks. */
  messages?: readonly Notification[];
  settings?: NotificationSettings;
  /** Whether the donors can be reached. */
  reachability?: Reachability;
}

const BASE = '/api/v1/notifications';
const refused = (body: { status: number }): NotificationAnswer => ({ status: body.status, body, schema: 'Problem' });
const invalid = (...fields: string[]) => refused({ ...PROBLEMS.invalidRequest, fields } as { status: number });
const localDate = (instant: string) => new Date(Date.parse(instant) - 5 * 3_600_000).toISOString().slice(0, 10);

export function createNotificationsService({ messages, settings: initial = SETTINGS_EMAIL, reachability = 'REACHABLE' }: NotificationData = {}) {
  let inbox: Notification[] | undefined = messages && [...messages];
  let settings: NotificationSettings = { ...initial };
  const contacts: ContactRequest[] = [];
  const keys = new Map<string, ContactRequest>();

  const messagesOf = (roles: readonly string[]) => (inbox ??= [...(roles.includes('hospital') ? HOSPITAL_MESSAGES : roles.every((role) => role === 'donor') ? DONOR_MESSAGES : STAFF_MESSAGES)]);
  const change = (fields: Partial<NotificationSettings>) => {
    settings = { ...settings, ...fields, version: settings.version + 1 };
  };
  const settingsAnswer = (): NotificationAnswer => ({ status: 200, body: settings, headers: { ETag: `"${settings.version}"` }, schema: 'Settings' });
  const effective = (channel: Channel) => (channel === 'TELEGRAM' ? 'TELEGRAM' : settings.email ? 'EMAIL' : null);

  const forDonor = (operation: string, { body, ifMatch }: NotificationCall): NotificationAnswer | undefined => {
    switch (operation) {
      case 'GET /settings':
        return settingsAnswer();
      case 'PUT /settings': {
        const channel = (body as { channel?: Channel } | undefined)?.channel;
        if (!ifMatch) return refused(PROBLEMS.ifMatch);
        if (ifMatch !== `"${settings.version}"`) return refused(PROBLEMS.stale);
        if (!channel || !CHANNELS.includes(channel)) return invalid('channel');
        if (channel === 'TELEGRAM' && !settings.telegram.linked) return refused(PROBLEMS.notLinked);
        // Agreed for YAW-410 (AGREED_NOT_IN_SNAPSHOT): optional, and absent it does not change.
        const invitations = (body as { campaignInvitations?: unknown }).campaignInvitations;
        if (invitations !== undefined && typeof invitations !== 'boolean') return invalid('campaignInvitations');
        change({ channel, effectiveChannel: effective(channel), ...(invitations !== undefined && { campaignInvitations: invitations }) });
        return settingsAnswer();
      }
      case 'POST /telegram-links':
        return settings.telegram.available ? { status: 201, body: TELEGRAM_LINK, schema: 'TelegramLink' } : refused(PROBLEMS.noBot);
      case 'DELETE /telegram-link': {
        const channel = settings.channel === 'TELEGRAM' ? 'EMAIL' : settings.channel;
        if (settings.telegram.linked) change({ channel, effectiveChannel: effective(channel), telegram: { ...settings.telegram, linked: false, chatId: null, linkedAt: null } });
        return { status: 204 };
      }
      default:
        return undefined;
    }
  };

  const contact = ({ method, query, body, idempotencyKey }: NotificationCall): NotificationAnswer => {
    if (method === 'GET') {
      const donorId = query.get('donorId');
      if (!donorId) return invalid('donorId');
      const answer = { donorId, reachability, ...tracePageOf(contacts.filter((request) => request.donorId === donorId).map((request) => ({ ...request, status: request.status === 'PENDING' ? 'SENT' : request.status }))) };
      return { status: 200, body: answer, schema: 'ContactRequestPage' };
    }
    if (!idempotencyKey) return refused(PROBLEMS.keyRequired);
    if (!isIdempotencyKey(idempotencyKey)) return refused(PROBLEMS.keyInvalid);
    const { donorId } = (body ?? {}) as { donorId?: string };
    if (!donorId) return invalid('donorId');
    const stored = keys.get(idempotencyKey);
    if (stored) return stored.donorId === donorId ? { status: 201, body: stored, schema: 'ContactRequest' } : refused(PROBLEMS.keyReused);
    if (reachability === 'UNREACHABLE') return refused(PROBLEMS.notReachable);
    if (reachability === 'UNKNOWN') return refused(PROBLEMS.donorNotFound);
    const request: ContactRequest = { ...CONTACT_REQUEST, id: `71d3c9b0-3c5b-4d8e-8b7a-${String(contacts.length).padStart(12, '0')}`, donorId, status: reachability === 'IN_APP_ONLY' ? 'IN_APP_ONLY' : 'PENDING' };
    contacts.unshift(request);
    keys.set(idempotencyKey, request);
    return { status: 201, body: request, schema: 'ContactRequest' };
  };

  const unreadOf = (list: readonly Notification[]) => list.filter(({ readAt }) => !readAt).length;

  const handle = (call: NotificationCall, roles: readonly string[]): NotificationAnswer => {
    const { method, path, query } = call;
    const operation = path.slice(BASE.length);
    const has = (allowed: readonly string[]) => roles.some((role) => allowed.includes(role));
    const size = Number(query.get('size') ?? 20);
    const page = Number(query.get('page') ?? 0);
    if (!(size >= 1 && size <= 50)) return invalid('size');

    // Public (agreed for YAW-410): the same 204 for a good, a used and a made-up code, so it never says whose a code is.
    if (method === 'POST' && operation === '/campaigns/unsubscribe') {
      const code = (call.body as { code?: unknown } | undefined)?.code;
      if (typeof code !== 'string' || code.length < 1 || code.length > UNSUBSCRIBE_CODE_MAX) return invalid('code');
      if (code === UNSUBSCRIBE_CODE && settings.campaignInvitations !== false) change({ campaignInvitations: false });
      return { status: 204 };
    }
    if (/^\/(settings|telegram-links?)$/.test(operation)) return (has(['donor']) && forDonor(`${method} ${operation}`, call)) || { status: 403 };
    if (operation === '/contact-requests') return canAskForContact(roles) ? contact(call) : { status: 403 };
    if (operation === '/deliveries') {
      if (!has(DELIVERY_ROLES)) return { status: 403 };
      const [from, to] = [query.get('from') ?? '', query.get('to') ?? '9999'];
      if (from > to) return refused({ ...PROBLEMS.invalidRequest, fields: ['from', 'to'], code: 'date-range-inverted' } as { status: number });
      const found = DELIVERIES.filter(
        ({ status, channel, donorId, createdAt }) =>
          status === (query.get('status') ?? status) && channel === (query.get('channel') ?? channel) && donorId === (query.get('donorId') ?? donorId) && localDate(createdAt) >= from && localDate(createdAt) <= to,
      );
      return { status: 200, body: tracePageOf(found, page, size), schema: 'DeliveryPage' };
    }

    const list = messagesOf(roles);
    if (method === 'GET' && operation === '') {
      return { status: 200, body: tracePageOf(query.get('unread') === 'true' ? list.filter(({ readAt }) => !readAt) : list, page, size), schema: 'NotificationPage' };
    }
    if (method === 'GET' && operation === '/unread-count') return { status: 200, body: { unread: unreadOf(list) }, schema: 'UnreadCount' };
    const id = operation === '/read-all' ? undefined : operation.split('/')[1];
    if (id !== undefined && !list.some((message) => message.id === id)) return refused(PROBLEMS.notFound);
    inbox = list.map((message) => (id === undefined || message.id === id ? { ...message, readAt: message.readAt ?? NOTIFICATIONS_NOW } : message));
    return { status: 204 };
  };

  return {
    handle,
    /** A message arrives. */
    push: (message: Notification) => {
      inbox = [message, ...(inbox ?? DONOR_MESSAGES)];
    },
    unread: () => unreadOf(inbox ?? DONOR_MESSAGES),
    /** The donor opened the link and pressed Start in Telegram. */
    linkTelegram: () => change({ channel: 'TELEGRAM', effectiveChannel: 'TELEGRAM', telegram: SETTINGS_TELEGRAM.telegram }),
    /** Somebody else (another tab) changed the settings: their version moves on. */
    touchSettings: () => change({}),
  };
}

export interface ServeNotifications extends NotificationData {
  roles: readonly string[];
  /** Answers a call instead of the simulated API when it returns a response. */
  intercept?: (call: NotificationCall) => Response | undefined | Promise<Response | undefined>;
  /** Answers the calls of the other services; without it they are 404. */
  next?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

/** The simulated service as a `fetch`. */
export function createNotificationsBackend({ roles, intercept, next = async () => new Response(null, { status: 404 }), ...data }: ServeNotifications) {
  const service = createNotificationsService(data);
  const calls: NotificationCall[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    if (!url.pathname.startsWith(BASE)) return next(input, init);
    const headers = new Headers(init?.headers);
    const call: NotificationCall = {
      method: init?.method ?? 'GET',
      path: url.pathname,
      query: url.searchParams,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      ifMatch: headers.get('If-Match'),
      idempotencyKey: headers.get('Idempotency-Key'),
    };
    calls.push(call);
    const custom = await intercept?.(call);
    if (custom) return custom;
    const { status, body, headers: extra } = service.handle(call, roles);
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { ...(body !== undefined && { 'Content-Type': status < 400 ? 'application/json' : 'application/problem+json' }), ...extra },
    });
  };
  /** The calls, in order, as «METHOD /path?query» under /api/v1/notifications. */
  const log = () => calls.map(({ method, path, query }) => `${method} ${path.slice(BASE.length)}${query.size > 0 ? `?${query.toString()}` : ''}`);
  return { ...service, fetch, calls, log };
}
