import type { BrowserContext, Page, Route, WebSocketRoute } from '@playwright/test';
import type { Notification } from '@yawar/shared/notifications';
import { asInSnapshot } from '@yawar/shared/testing/notifications';
import { createNotificationsService, type NotificationData } from '@yawar/shared/testing/notificationsBackend';
import { readContract } from '../../shared/src/testing/contractDocument';
import { validateAgainstSchema } from '../../shared/src/testing/openapiSchema';
import { checkProblemText, reportViolation } from './contractGuard';

// contracts/ms-notifications.openapi.yaml is a byte-equal copy of the backend's docs/openapi/ms-notifications.yaml.
const CONTRACT = readContract('ms-notifications');
const BASE = '/api/v1/notifications';

/** The roles of the token, read the way a gateway does: the payload only, the signature is not the mock's business. */
function rolesOf(authorization: string): string[] {
  const payload = authorization.slice('Bearer '.length).split('.')[1];
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { realm_access?: { roles?: string[] } };
  return claims.realm_access?.roles ?? [];
}

/**
 * The simulated ms-notifications (@yawar/shared/testing/notificationsBackend, the same the unit tests use) behind the gateway of a
 * test. Every body it serves is checked against the contract (contractGuard.ts). Add it AFTER `mockBackend`. `calls` holds the
 * calls, in order, as «METHOD /path?query» under /api/v1/notifications; `down(true)` makes the gateway answer 503. The WebSocket `/ws`
 * follows docs/asyncapi/ms-notifications.yaml of the backend: `sockets` holds what each connection sent, `push` delivers a message
 * through it and `disconnect` closes it with a code.
 */
export async function notificationsBackend(page: Page | BrowserContext, { origin = 'http://localhost:5173', ...data }: NotificationData & { origin?: string } = {}) {
  const CORS = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization,content-type,accept,if-match,idempotency-key',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'Access-Control-Expose-Headers': 'ETag,Retry-After',
  };
  const service = createNotificationsService(data);
  const calls: string[] = [];
  let unavailable = false;

  await page.route(/^http:\/\/localhost:8000\/api\/v1\/notifications(\/|\?|$)/, async (route: Route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const { authorization, 'if-match': ifMatch, 'idempotency-key': idempotencyKey } = request.headers();
    const url = new URL(request.url());
    // The unsubscribe of a campaign link is public (agreed for YAW-410 of the backend): the gateway asks for no token there.
    const open = request.method() === 'POST' && url.pathname === `${BASE}/campaigns/unsubscribe`;
    if (!authorization && !open) return route.fulfill({ status: 401, headers: CORS });

    const where = `${request.method()} ${url.pathname}`;
    calls.push(`${request.method()} ${url.pathname.slice(BASE.length)}${url.search}`);
    if (unavailable) return route.fulfill({ status: 503, headers: CORS });
    const call = { method: request.method(), path: url.pathname, query: url.searchParams, body: request.postDataJSON() as unknown, ifMatch, idempotencyKey };
    const { status, body, schema, headers } = service.handle(call, authorization ? rolesOf(authorization) : []);
    // `asInSnapshot`: the members agreed after the snapshot are left out of the check, and only those.
    if (schema) for (const problem of validateAgainstSchema(CONTRACT, schema, asInSnapshot(schema, body))) reportViolation('ms-notifications', where, problem);
    if (schema === 'Problem') checkProblemText('ms-notifications', where, body);
    return route.fulfill({
      status,
      headers: { ...CORS, 'Content-Type': status < 400 ? 'application/json' : 'application/problem+json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  });

  const sockets: Array<{ url: string; frames: string[] }> = [];
  const open = new Set<WebSocketRoute>();
  const send = (socket: WebSocketRoute, frame: object) => socket.send(JSON.stringify(frame));
  await page.routeWebSocket(/^wss?:\/\/[^/]+\/ws$/, (socket) => {
    const connection = { url: socket.url(), frames: [] as string[] };
    sockets.push(connection);
    socket.onMessage((text) => {
      connection.frames.push(String(text));
      const frame = JSON.parse(String(text)) as { type?: string; token?: string };
      // The first frame is the token and there is no other.
      if (connection.frames.length > 1 || frame.type !== 'auth' || !frame.token) return void socket.close({ code: 4400, reason: 'invalid-message' });
      open.add(socket);
      send(socket, { type: 'ready', expiresAt: '2026-12-23T15:20:00Z' });
      send(socket, { type: 'unread-count', unread: service.unread() });
    });
    socket.onClose(() => void open.delete(socket));
  });

  return {
    ...service,
    calls,
    sockets,
    connected: () => open.size,
    push: (message: Notification) => {
      for (const problem of validateAgainstSchema(CONTRACT, 'Notification', message)) reportViolation('ms-notifications', '/ws notification', problem);
      service.push(message);
      for (const socket of open) {
        send(socket, { type: 'notification', notification: message });
        send(socket, { type: 'unread-count', unread: service.unread() });
      }
    },
    disconnect: async (code: number) => {
      const closing = [...open];
      open.clear();
      await Promise.all(closing.map((socket) => socket.close({ code })));
    },
    down: (value: boolean) => {
      unavailable = value;
    },
  };
}
