// Where the desktop and Android builds point. Without PUBLIC_URL: the VITE_* variables of the build (web/.env.example),
// else the local stack. With PUBLIC_URL and YAWAR_ENV: that deployed environment. PUBLIC_URL is its public host: the site,
// Keycloak below /auth and, while the edge is off, the API too. With the edge on (ADR-051 of the backend) the API is at
// EDGE_API_URL, the execute-api address that Terraform gives as `edge_api_url`. That address cannot carry a WebSocket: WS_URL is
// the host that serves /ws then, and without it the app takes the host of the API.

const WSS_ORIGIN = /^wss:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]+)?$/;
const HTTPS_ORIGIN = /^https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]+)?$/;

/** VITE_* variables of a deployed environment; empty without PUBLIC_URL. */
export function targetVariables({ PUBLIC_URL: url, EDGE_API_URL: edge, WS_URL: socket, YAWAR_ENV: environment }) {
  if (!url) {
    if (edge) throw new Error('EDGE_API_URL needs PUBLIC_URL, the host of Keycloak.');
    if (socket) throw new Error('WS_URL needs PUBLIC_URL, the host of Keycloak.');
    return {};
  }
  if (!HTTPS_ORIGIN.test(url)) {
    throw new Error('PUBLIC_URL must be https://<host>, without a path or a trailing slash.');
  }
  if (edge && !HTTPS_ORIGIN.test(edge)) {
    throw new Error('EDGE_API_URL must be https://<id>.execute-api.<region>.amazonaws.com, without a path or a trailing slash.');
  }
  if (socket && !WSS_ORIGIN.test(socket)) {
    throw new Error('WS_URL must be wss://<host>, without a path or a trailing slash.');
  }
  if (!['qa', 'production'].includes(environment)) {
    throw new Error('YAWAR_ENV must be qa or production when PUBLIC_URL is set.');
  }
  return {
    VITE_API_URL: edge || url,
    ...(socket && { VITE_WS_URL: socket }),
    VITE_KEYCLOAK_URL: `${url}/auth`,
    VITE_KEYCLOAK_REALM: `yawar-${environment}`,
  };
}

/**
 * Origin of a Keycloak that is not on localhost, or null. The Android app has to be told to show it: otherwise its
 * sign-in pages open in the browser.
 */
export function externalSignInOrigin(keycloakUrl) {
  const url = new URL(keycloakUrl);
  return url.hostname === 'localhost' ? null : url.origin;
}
