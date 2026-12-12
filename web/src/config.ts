const env = import.meta.env;

/** Values of /config.js, written by the web container at start (web/docker/40-yawar-config.sh). Empty otherwise. */
export interface RuntimeConfig {
  apiUrl?: string;
  keycloakUrl?: string;
  realm?: string;
  clientId?: string;
  /** `off` hides the Google sign-in where the realm has no Google identity provider. */
  googleSignIn?: string;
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

/** False only when the environment says `off`: a realm without the Google identity provider would show the plain form. */
export const googleSignIn = (runtime.googleSignIn || env.VITE_GOOGLE_SIGN_IN) !== 'off';

/** `off` in the Android build, whose WebView cannot load the redirect into the silent-check frame. */
export const silentSso = env.VITE_SILENT_SSO !== 'off';

export const keycloakConfig = {
  url: runtime.keycloakUrl || env.VITE_KEYCLOAK_URL || 'http://localhost:8080',
  realm: runtime.realm || env.VITE_KEYCLOAK_REALM || 'yawar-dev',
  clientId: runtime.clientId || env.VITE_KEYCLOAK_CLIENT_ID || 'yawar-web',
};
