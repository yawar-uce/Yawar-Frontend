import { effectiveRoles } from '@yawar/shared';
import type Keycloak from 'keycloak-js';
import type { AuthClient, Session } from './AuthClient';
import { hasAuthResponse, KEYCLOAK_MESSAGE_TIMEOUT_MS, RESPONSE_MODE } from './initTimeout';
import { saveReturnTo } from './returnTo';

/** Refresh the access token when it expires within this many seconds. */
const MIN_VALIDITY_SECONDS = 30;

/**
 * Authorization Code + PKCE through keycloak-js. Tokens stay in memory: a page reload restores the
 * session from the Keycloak cookie with a silent check, so nothing is written to web storage. A client
 * that cannot run that check (Android) passes `silentSso: false` and asks for sign-in after a reload.
 */
export function createKeycloakAuth(
  keycloak: Keycloak,
  origin: string = window.location.origin,
  {
    silentSso = true,
    location = window.location,
  }: { silentSso?: boolean; location?: Pick<Location, 'pathname' | 'hash'> } = {},
): AuthClient {
  const listeners = new Set<() => void>();
  let started: Promise<Session | null> | undefined;
  let settled: { session: Session | null } | undefined;

  // When the session ends (logout, rejected refresh token) the settled answer becomes "no session": a page mounted later in
  // the same load must not start from a snapshot of a session that no longer exists.
  keycloak.onAuthLogout = () => {
    settled = { session: null };
    listeners.forEach((listener) => listener());
  };

  async function start(): Promise<Session | null> {
    // Read before init: keycloak-js removes the response from the URL while it starts.
    const returningFromSignIn = hasAuthResponse(location);
    const authenticated = await keycloak.init({
      // The redirect-based adapter on every client: the Android app defines `window.cordova`, which would
      // select the deprecated Cordova adapter and its unregistered redirect URI.
      adapter: 'default',
      pkceMethod: 'S256',
      checkLoginIframe: false,
      responseMode: RESPONSE_MODE,
      // Without these, init only completes a sign-in that is returning to /callback. They are also left out when the page
      // IS that return: with `silentCheckSsoRedirectUri` set, keycloak-js runs the third-party-cookie check in a hidden
      // frame BEFORE it reads the response in the URL, so a slow Keycloak would delay (or, at the timeout, fail) a valid
      // login. Without it the response is processed straight away, and a session to restore is not needed: the code is
      // being exchanged for the tokens.
      ...(silentSso &&
        !returningFromSignIn && {
          onLoad: 'check-sso' as const,
          silentCheckSsoRedirectUri: `${origin}/silent-check-sso.html`,
          // The fallback would redirect to the current page, which is not a registered redirect URI.
          silentCheckSsoFallback: false,
          // Bounds ONLY the third-party-cookie check (10 s by default). The silent check-sso frame that follows has no
          // timeout in keycloak-js: the timer of AuthProvider (AUTH_INIT_TIMEOUT_MS) is what bounds it.
          messageReceiveTimeout: KEYCLOAK_MESSAGE_TIMEOUT_MS,
        }),
    });
    if (!authenticated) return null;

    const claims = keycloak.tokenParsed;
    return {
      name: String(claims?.name || claims?.preferred_username || ''),
      email: typeof claims?.email === 'string' ? claims.email : undefined,
      roles: effectiveRoles(keycloak.realmAccess?.roles ?? []),
    };
  }

  /** Remembers where to go back; the sign-in pages are shown in Spanish, like the app. */
  function redirectOptions(returnTo: string) {
    saveReturnTo(returnTo);
    return { redirectUri: `${origin}/callback`, locale: 'es' };
  }

  return {
    // keycloak-js accepts a single init call, and React Strict Mode runs effects twice.
    init: () =>
      (started ??= start().then((session) => {
        // An init that answers after the session ended keeps the "no session" of the logout.
        settled ??= { session };
        return session;
      })),
    snapshot: () => settled,
    login: (returnTo) => keycloak.login(redirectOptions(returnTo)),
    register: (returnTo, email) =>
      keycloak.register({ ...redirectOptions(returnTo), loginHint: email }),
    loginWithGoogle: (returnTo) =>
      keycloak.login({ ...redirectOptions(returnTo), idpHint: 'google' }),
    logout: () => keycloak.logout({ redirectUri: `${origin}/` }),
    async getToken() {
      if (!keycloak.authenticated) return undefined;
      try {
        await keycloak.updateToken(MIN_VALIDITY_SECONDS);
      } catch {
        // keycloak-js ends the session itself when the refresh token is rejected.
        return undefined;
      }
      return keycloak.token;
    },
    onSessionEnd(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
