const env = import.meta.env;

/** Values of /config.js, written by the web container at start (web/docker/40-yawar-config.sh). Empty otherwise. */
export interface RuntimeConfig {
  apiUrl?: string;
  /** `ws(s)://<host>[:port]` of the WebSocket when it is not the host of the API. */
  wsUrl?: string;
  keycloakUrl?: string;
  realm?: string;
  clientId?: string;
  /** `off` hides the Google sign-in where the realm has no Google identity provider. */
  googleSignIn?: string;
  /** Seconds before its expiry at which the access token is renewed. */
  refreshMarginSeconds?: string;
}

declare global {
  interface Window {
    __YAWAR_CONFIG__?: RuntimeConfig;
  }
}

const runtime: RuntimeConfig = window.__YAWAR_CONFIG__ ?? {};

/** Each value: /config.js (web container), else the VITE_* variable of the build (.env.example), else local. */
/** API Gateway origin: the only backend address the app calls. */
export const apiUrl = runtime.apiUrl || env.VITE_API_URL || 'http://localhost:8000';

const socket = runtime.wsUrl || env.VITE_WS_URL || '';
/**
 * `ws(s)://<host>[:port]` of the messages in real time where it is not the host of the API: an API behind Amazon API Gateway cannot
 * carry a WebSocket (ADR-051 of the backend). Undefined without a value, or with anything else: then it is the host of the API.
 */
export const wsUrl: string | undefined = /^wss?:\/\/[\w.-]+(:\d+)?$/.test(socket) ? socket : undefined;

/** False only when the environment says `off`: a realm without the Google identity provider would show the plain form. */
export const googleSignIn = (runtime.googleSignIn || env.VITE_GOOGLE_SIGN_IN) !== 'off';

const margin = runtime.refreshMarginSeconds || env.VITE_TOKEN_REFRESH_MARGIN_SECONDS || '';
/** Seconds before its expiry at which the access token is renewed; anything that is not a positive integer gives 60. */
export const refreshMarginSeconds = /^[1-9]\d*$/.test(margin) ? Number(margin) : 60;

/** `off` in the Android build, whose WebView cannot load the redirect into the silent-check frame. */
export const silentSso = env.VITE_SILENT_SSO !== 'off';

export const keycloakConfig = {
  url: runtime.keycloakUrl || env.VITE_KEYCLOAK_URL || 'http://localhost:8080',
  realm: runtime.realm || env.VITE_KEYCLOAK_REALM || 'yawar-dev',
  clientId: runtime.clientId || env.VITE_KEYCLOAK_CLIENT_ID || 'yawar-web',
};
