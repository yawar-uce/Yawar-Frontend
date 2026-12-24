// The Content-Security-Policy of the desktop and Android builds (YAW-331): which hosts the app may call. Their addresses are
// fixed at build time, so the policy is too. The web image writes the same one when it starts (web/docker/40-yawar-config.sh).
// Only connect-src: it is the directive that depends on the environment, and the others are not restricted today.

/** `connect-src` for the app itself, the API (the execute-api host while the edge is on; also as a WebSocket, YAW-378) and Keycloak. Origins only. */
export function connectPolicy({ apiUrl, keycloakUrl }) {
  const [api, keycloak] = [apiUrl || 'http://localhost:8000', keycloakUrl || 'http://localhost:8080'].map((url) => new URL(url).origin);
  return `connect-src 'self' ${[...new Set([api, api.replace(/^http/, 'ws'), keycloak])].join(' ')}`;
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
