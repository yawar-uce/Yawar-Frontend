// The Content-Security-Policy of the desktop and Android builds (YAW-331): which hosts the app may call. Their addresses are
// fixed at build time, so the policy is too. The web image writes the same one when it starts (web/docker/40-yawar-config.sh).
// Only connect-src: it is the directive that depends on the environment, and the others are not restricted today.

const SOCKET_ORIGIN = /^wss?:\/\/[A-Za-z0-9._-]+(:[0-9]+)?$/;

/**
 * `connect-src` for the app itself, the API (the execute-api host while the edge is on), the WebSocket of the messages (YAW-378: on
 * `wsUrl` when it has its own host, else on the host of the API) and Keycloak. Origins only.
 */
export function connectPolicy({ apiUrl, wsUrl, keycloakUrl }) {
  if (wsUrl && !SOCKET_ORIGIN.test(wsUrl)) throw new Error('The address of the WebSocket must be ws(s)://<host>[:port], without a path or a trailing slash.');
  const [api, keycloak] = [apiUrl || 'http://localhost:8000', keycloakUrl || 'http://localhost:8080'].map((url) => new URL(url).origin);
  return `connect-src 'self' ${[...new Set([api, wsUrl || api.replace(/^http/, 'ws'), keycloak])].join(' ')}`;
}

/** Vite plugin: the policy as the first element of the head, so it applies to everything the page loads. */
export function connectPolicyPlugin(addresses) {
  return {
    name: 'yawar-connect-policy',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: connectPolicy(addresses) }, injectTo: 'head-prepend' },
    ],
  };
}
