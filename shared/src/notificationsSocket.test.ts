import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectNotifications, socketUrl } from './notificationsSocket';
import { DONOR_MESSAGES } from './testing/notificationsFixtures';

/** What a browser gives: the test plays the server. */
class FakeSocket {
  static all: FakeSocket[] = [];
  sent: string[] = [];
  closed = false;
  onopen?: () => void;
  onmessage?: (event: { data: unknown }) => void;
  onclose?: (event: { code: number }) => void;
  readonly args: unknown[];
  constructor(...args: unknown[]) {
    this.args = args;
    FakeSocket.all.push(this);
  }
  send(text: string) {
    this.sent.push(text);
  }
  close() {
    this.closed = true;
  }
  receive(frame: unknown) {
    this.onmessage?.({ data: typeof frame === 'string' ? frame : JSON.stringify(frame) });
  }
}
const sockets = () => FakeSocket.all;
const last = () => FakeSocket.all.at(-1)!;
const flush = () => vi.advanceTimersByTimeAsync(0);
const READY = { type: 'ready', expiresAt: '2026-12-23T15:05:00Z' };

let token: string | undefined;
const heard = { onReady: vi.fn(), onUnread: vi.fn(), onNotification: vi.fn() };
let stop = () => {};
async function connect() {
  stop = connectNotifications({ apiUrl: 'https://api.example.test', getToken: async () => token, ...heard });
  await flush();
}
/** The page of a browser, which the test hides and shows. Node has none: without it everything is on screen. */
function fakePage() {
  const listeners = new Set<() => void>();
  const page = {
    visibilityState: 'visible',
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal('document', page);
  const turn = (state: string) => {
    page.visibilityState = state;
    [...listeners].forEach((listener) => listener());
  };
  return { hide: () => turn('hidden'), show: () => turn('visible'), listeners };
}
async function ready() {
  await connect();
  last().onopen!();
  last().receive(READY);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.spyOn(Math, 'random').mockReturnValue(1);
  FakeSocket.all = [];
  token = 'jwt-1';
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('socketUrl', () => {
  it('is /ws of the host of the API, over TLS when the API is', () => {
    expect(socketUrl('https://api.example.test')).toBe('wss://api.example.test/ws');
    expect(socketUrl('http://localhost:8000/')).toBe('ws://localhost:8000/ws');
  });
});

describe('connectNotifications', () => {
  it('sends the token in the first message, never in the address nor in a subprotocol', async () => {
    const log = vi.spyOn(console, 'log');
    await connect();
    expect(last().args).toEqual(['wss://api.example.test/ws']);
    expect(last().sent).toEqual([]);

    last().onopen!();

    expect(last().sent).toEqual([JSON.stringify({ type: 'auth', token: 'jwt-1' })]);
    expect(log).not.toHaveBeenCalled();
  });

  it('tells when it is ready, the count and each new message', async () => {
    await ready();
    last().receive({ type: 'unread-count', unread: 3 });
    last().receive({ type: 'notification', notification: DONOR_MESSAGES[0] });

    expect(heard.onReady).toHaveBeenCalledTimes(1);
    expect(heard.onUnread).toHaveBeenCalledWith(3);
    expect(heard.onNotification).toHaveBeenCalledWith(DONOR_MESSAGES[0]);
  });

  it('ignores an unknown type and a frame that is not JSON', async () => {
    await ready();
    for (const frame of [{ type: 'new-thing' }, 'not json', 'null', '3', { type: 'unread-count' }, { type: 'notification' }]) expect(() => last().receive(frame)).not.toThrow();

    expect(heard.onUnread).not.toHaveBeenCalled();
    expect(heard.onNotification).not.toHaveBeenCalled();
  });

  it('does not connect without a session', async () => {
    token = undefined;
    await connect();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sockets()).toHaveLength(0);
  });

  it.each([1001, 1006, 1012, 4408, 1011])('connects again after a %i, waiting longer each time and 30 s at most', async (code) => {
    await connect();
    const waits: number[] = [];
    for (let attempt = 0; attempt < 7; attempt++) {
      const before = sockets().length;
      last().onclose!({ code });
      let waited = 0;
      while (sockets().length === before) {
        await vi.advanceTimersByTimeAsync(500);
        waited += 500;
      }
      waits.push(waited);
    }
    expect(waits).toEqual([1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]);
  });

  it('spreads the clients: the wait has jitter, from half of it', async () => {
    vi.mocked(Math.random).mockReturnValue(0);
    await connect();
    last().onclose!({ code: 1006 });
    await vi.advanceTimersByTimeAsync(499);
    expect(sockets()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets()).toHaveLength(2);
  });

  it('starts from the short wait again once a connection was ready', async () => {
    await connect();
    last().onclose!({ code: 1006 });
    await vi.advanceTimersByTimeAsync(1000);
    last().onclose!({ code: 1006 });
    await vi.advanceTimersByTimeAsync(2000);
    last().onopen!();
    last().receive(READY);
    last().onclose!({ code: 1006 });
    await vi.advanceTimersByTimeAsync(1000);

    expect(sockets()).toHaveLength(4);
  });

  it('connects at once with a new token when the one it had expired (4401)', async () => {
    await ready();
    token = 'jwt-2';
    last().onclose!({ code: 4401 });
    await flush();

    expect(sockets()).toHaveLength(2);
    last().onopen!();
    expect(last().sent[0]).toContain('jwt-2');
  });

  it('waits when the new token is refused too, instead of asking in a loop', async () => {
    await connect();
    last().onclose!({ code: 4401 });
    await flush();
    expect(sockets()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets()).toHaveLength(2);
  });

  it('stops when the session ended', async () => {
    await ready();
    token = undefined;
    last().onclose!({ code: 4401 });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sockets()).toHaveLength(1);
  });

  // The timer of the session does not renew the token of a page nobody looks at, and listening must not do it either.
  it('does not ask for a new token while the page is hidden, and connects when somebody looks at it again', async () => {
    const page = fakePage();
    const getToken = vi.fn(async () => token);
    stop = connectNotifications({ apiUrl: 'https://api.example.test', getToken, ...heard });
    await flush();
    last().onopen!();
    last().receive(READY);

    page.hide();
    last().onclose!({ code: 4401 });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(getToken).toHaveBeenCalledTimes(1);
    expect(sockets()).toHaveLength(1);

    page.show();
    await flush();
    expect(getToken).toHaveBeenCalledTimes(2);
    expect(sockets()).toHaveLength(2);
    last().onopen!();
    last().receive(READY);
    expect(heard.onReady).toHaveBeenCalledTimes(2);
    expect(page.listeners.size).toBe(0);
  });

  it('does not connect again while hidden after the connection is lost, and forgets the page on stop', async () => {
    const page = fakePage();
    await ready();
    page.hide();
    last().onclose!({ code: 1006 });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sockets()).toHaveLength(1);
    expect(page.listeners.size).toBe(1);

    stop();
    expect(page.listeners.size).toBe(0);
    page.show();
    await flush();
    expect(sockets()).toHaveLength(1);
  });

  it.each([4400, 4403])('does not repeat after a %i', async (code) => {
    await ready();
    last().onclose!({ code });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sockets()).toHaveLength(1);
  });

  it('closes on stop, and nothing is heard or repeated after it', async () => {
    await ready();
    const socket = last();
    stop();
    expect(socket.closed).toBe(true);
    socket.receive({ type: 'unread-count', unread: 9 });
    socket.onclose!({ code: 1006 });
    await vi.advanceTimersByTimeAsync(120_000);

    expect(heard.onUnread).not.toHaveBeenCalled();
    expect(sockets()).toHaveLength(1);
  });

  it.each([
    ['wss://site.example.test', 'wss://site.example.test/ws'],
    ['ws://localhost:8086', 'ws://localhost:8086/ws'],
    [undefined, 'wss://api.example.test/ws'],
    ['', 'wss://api.example.test/ws'],
  ])('connects to its own host when there is one (%j)', async (wsUrl, address) => {
    stop = connectNotifications({ apiUrl: 'https://api.example.test', wsUrl, getToken: async () => token, ...heard });
    await flush();

    expect(last().args).toEqual([address]);
  });

  it('opens nothing when it is stopped while waiting, or while the token is on its way', async () => {
    await connect();
    last().onclose!({ code: 1006 });
    expect(vi.getTimerCount()).toBe(1);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sockets()).toHaveLength(1);

    connectNotifications({ apiUrl: 'https://api.example.test', getToken: async () => token, ...heard })();
    await flush();
    expect(sockets()).toHaveLength(1);
  });

  it('tries again when the token cannot be renewed now or the browser refuses the address', async () => {
    let failures = 1;
    stop = connectNotifications({ apiUrl: 'https://api.example.test', getToken: async () => (failures-- > 0 ? Promise.reject(new Error('offline')) : 'jwt'), ...heard });
    await flush();
    expect(sockets()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets()).toHaveLength(1);
  });
});
