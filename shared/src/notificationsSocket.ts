import type { Notification } from './notifications';

/**
 * The real time of the messages: the WebSocket `/ws` of ms-notifications (docs/asyncapi/ms-notifications.yaml of the backend). It
 * only saves a reload, so the screens work the same without it. The browser's own WebSocket; nothing is written to the console,
 * and the token goes in the first message, never in the address. A page nobody looks at does not connect again: that would
 * renew the token, and so the session, of somebody who left; it connects when it is seen again. Import it from
 * `@yawar/shared/notificationsSocket`.
 */
export interface NotificationsSocketOptions {
  /** The address of the API; the channel is `/ws` of the same host unless `wsUrl` says another. */
  apiUrl: string;
  /** Another host for the channel, `ws(s)://<host>[:port]`; without it, the host of the API. */
  wsUrl?: string;
  /** A valid access token, renewed when it is about to expire; undefined without a session. */
  getToken: () => Promise<string | undefined>;
  /** Connected: what arrived meanwhile is not repeated, so the inbox has to be read again. */
  onReady: () => void;
  onUnread: (unread: number) => void;
  onNotification: (notification: Notification) => void;
}

const FIRST_WAIT_MS = 1000;
const LONGEST_WAIT_MS = 30_000;
const TOKEN_EXPIRED = 4401;
/** Repeating would not help: a defect of this client, or a person without an inbox. */
const FINAL_CODES: readonly number[] = [4400, 4403];

/** The address of the channel: on its own host when it has one, else on the host of the API. */
export const socketUrl = (apiUrl: string, wsUrl?: string): string => `${wsUrl || new URL(apiUrl).origin.replace(/^http/, 'ws')}/ws`;

/** Node, and a shell without a page, have no document: there everything is on screen. */
const hidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';

interface Frame {
  type?: unknown;
  unread?: unknown;
  notification?: Notification;
}

function parse(data: unknown): Frame {
  try {
    return (JSON.parse(String(data)) as Frame | null) ?? {};
  } catch {
    return {};
  }
}

/** Connects, and connects again when the connection is lost, until the function it returns is called. */
export function connectNotifications({ apiUrl, wsUrl, getToken, onReady, onUnread, onNotification }: NotificationsSocketOptions): () => void {
  let stopped = false;
  let socket: WebSocket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let attempts = 0;
  let forgetPage: (() => void) | undefined;

  /** Opens when somebody looks at the page again. */
  const whenSeen = () => {
    forgetPage?.();
    const seen = () => {
      if (hidden()) return;
      forgetPage?.();
      void open();
    };
    forgetPage = () => {
      document.removeEventListener('visibilitychange', seen);
      forgetPage = undefined;
    };
    document.addEventListener('visibilitychange', seen);
  };

  const again = () => {
    const wait = Math.min(FIRST_WAIT_MS * 2 ** attempts, LONGEST_WAIT_MS);
    attempts += 1;
    // From half of the wait to all of it, so the clients do not come back at once after a restart.
    timer = setTimeout(open, wait * (0.5 + Math.random() / 2));
  };

  const open = async () => {
    if (hidden()) return whenSeen();
    try {
      const token = await getToken();
      if (stopped || token === undefined) return;
      const current = new WebSocket(socketUrl(apiUrl, wsUrl));
      socket = current;
      let ready = false;
      current.onopen = () => current.send(JSON.stringify({ type: 'auth', token }));
      current.onmessage = ({ data }: { data: unknown }) => {
        if (stopped) return;
        const frame = parse(data);
        if (frame.type === 'ready') {
          ready = true;
          attempts = 0;
          onReady();
        } else if (frame.type === 'unread-count' && typeof frame.unread === 'number') onUnread(frame.unread);
        else if (frame.type === 'notification' && frame.notification) onNotification(frame.notification);
      };
      current.onclose = ({ code }: { code: number }) => {
        if (stopped || FINAL_CODES.includes(code)) return;
        // The token of a good connection expired: go on with a new one. A new one that is refused waits like any other failure.
        if (code === TOKEN_EXPIRED && ready) void open();
        else again();
      };
    } catch {
      if (!stopped) again();
    }
  };

  void open();
  return () => {
    stopped = true;
    forgetPage?.();
    clearTimeout(timer);
    socket?.close();
  };
}
