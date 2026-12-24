import type { BrowserContext, Page, Route } from '@playwright/test';
import { connectPolicy } from '../../scripts/connectPolicy.mjs';
import { API_CALLS, type Backend } from './mockBackend';

/** The load balancer of that environment, which keeps `/ws`: an execute-api address cannot carry a WebSocket (ADR-051). */
export const BALANCER_WS_URL = 'wss://yawar.example.test';
/** The execute-api address of an environment whose edge is on (`terraform output edge_api_url` of the backend). */
export const EDGE_URL = 'https://abcdef1234.execute-api.us-east-1.amazonaws.com';
const KEYCLOAK_URL = 'http://localhost:8080';

/** What Amazon API Gateway allows in a preflight (gateway.api.corsOrigins and the CORS of the edge in the backend, ADR-051). */
const CORS = {
  'Access-Control-Allow-Headers': 'authorization,content-type,if-match,if-none-match,idempotency-key,x-correlation-id,traceparent,tracestate',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'Access-Control-Expose-Headers': 'ETag,Location,Retry-After,X-Correlation-Id,X-RateLimit-Remaining',
};

export interface EdgeCall {
  /** Scheme and host the app called. */
  origin: string;
  path: string;
  token: string | undefined;
  /** What the edge answered by itself; undefined when the request went on to the services. */
  refused?: 403 | 429;
}

export interface Edge {
  calls: EdgeCall[];
  /** The authorizer takes the tokens issued so far as expired: 403 `{"message"}` (R20). `onRefusal` runs before each answer. */
  expireTokens(onRefusal?: () => void): void;
  /** Every request answers this from now on, whatever its token; null goes back to normal. */
  refuseAll(status: 403 | 429 | null): void;
  /** The addresses the app opened a WebSocket to. */
  sockets: string[];
  /** What the Content-Security-Policy of the page blocked. */
  blocked: string[];
  /** Whether the page came with its own policy (the desktop and Android builds carry it in a meta element). */
  bakedPolicy(): boolean;
}

/**
 * The edge of the backend in front of the simulated services (YAW-332): call it after `mockBackend` and the other simulated
 * services, whose routes it falls back to. It points the app at `apiUrl` the way the web container does (/config.js) and gives
 * the page the Content-Security-Policy of that environment, so a call to any other host fails like in production.
 */
export async function edge(target: Page | BrowserContext, backend: Backend, { origin, apiUrl = EDGE_URL, wsUrl }: { origin: string; apiUrl?: string; wsUrl?: string }): Promise<Edge> {
  const calls: EdgeCall[] = [];
  const blocked: string[] = [];
  const sockets: string[] = [];
  const policy = connectPolicy({ apiUrl, wsUrl, keycloakUrl: KEYCLOAK_URL });
  let expired = new Set<string>();
  let refusing: 403 | 429 | null = null;
  let whenRefused: (() => void) | undefined;
  let baked = false;
  let pointed = false;

  await target.exposeFunction('reportBlocked', (uri: string) => blocked.push(uri));
  await target.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      (window as unknown as { reportBlocked(uri: string): void }).reportBlocked(event.blockedURI);
    });
  });

  await target.route(`${origin}/config.js`, (route) => {
    // The Electron window opens at the home page before this is set: what that page called, or opened, is not of this environment.
    if (!pointed) calls.length = sockets.length = 0;
    pointed = true;
    return route.fulfill({ contentType: 'text/javascript', body: `window.__YAWAR_CONFIG__ = ${JSON.stringify({ apiUrl, wsUrl })};` });
  });
  await target.route(
    (url) => url.origin === origin,
    async (route) => {
      if (route.request().resourceType() !== 'document') return route.fallback();
      const response = await route.fetch();
      const html = await response.text();
      const own = /(<meta http-equiv="Content-Security-Policy" content=")[^"]*(")/;
      if (!own.test(html)) return route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } });
      baked = true;
      return route.fulfill({ response, body: html.replace(own, `$1${policy}$2`) });
    },
  );

  await target.routeWebSocket(/^wss?:\/\/[^/]+\/ws$/, (socket) => void sockets.push(socket.url()));
  await target.route(API_CALLS, async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { ...CORS, 'Access-Control-Allow-Origin': origin };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });

    const token = request.headers().authorization?.replace(/^Bearer /, '');
    const status = refusing ?? (token !== undefined && expired.has(token) ? 403 : undefined);
    calls.push({ origin: url.origin, path: url.pathname, token, refused: status });
    if (status === undefined) return route.fallback();
    whenRefused?.();
    // The format of API Gateway: `{"message"}` in application/json, and no Retry-After.
    return route.fulfill({ status, headers, json: { message: status === 403 ? 'Forbidden' : 'Too Many Requests' } });
  });

  return {
    calls,
    sockets,
    blocked,
    bakedPolicy: () => baked,
    expireTokens(onRefusal) {
      expired = new Set(backend.tokens.issued());
      whenRefused = onRefusal;
    },
    refuseAll(status) {
      refusing = status;
    },
  };
}
