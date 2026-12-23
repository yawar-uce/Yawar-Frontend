import { effectiveRoles } from '@yawar/shared';
import type Keycloak from 'keycloak-js';
import type { AuthClient, Session, TokenRenewal } from './AuthClient';
import { hasAuthResponse, KEYCLOAK_MESSAGE_TIMEOUT_MS, RESPONSE_MODE } from './initTimeout';
import { saveReturnTo } from './returnTo';

/** The longest wait setTimeout accepts; a longer one would fire at once. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * Authorization Code + PKCE through keycloak-js. Tokens stay in memory: a page reload restores the
 * session from the Keycloak cookie with a silent check, so nothing is written to web storage. A client
 * that cannot run that check (Android) passes `silentSso: false` and asks for sign-in after a reload.
 *
 * The access token is renewed `refreshMarginSeconds` before it expires: by a timer while the page is visible, and before any
 * request that finds it inside the margin. It must not reach the edge expired, because a cached authorizer answers that with
 * 403 and not 401 (R20 of the backend's ADR-051). A hidden page does not renew by itself, so a forgotten tab does not keep
 * the session of Keycloak alive.
 */
export function createKeycloakAuth(
  keycloak: Keycloak,
  origin: string = window.location.origin,
  {
    silentSso = true,
    refreshMarginSeconds = 60,
    location = window.location,
  }: { silentSso?: boolean; refreshMarginSeconds?: number; location?: Pick<Location, 'pathname' | 'hash'> } = {},
): AuthClient {
  const listeners = new Set<() => void>();
  let started: Promise<Session | null> | undefined;
  let settled: { session: Session | null } | undefined;
  let renewalTimer: ReturnType<typeof setTimeout> | undefined;

  /** The margin, at most half the life of the token: a longer one would renew it on every request. */
  function margin(): number {
    const { iat, exp } = keycloak.tokenParsed ?? {};
    return iat === undefined || exp === undefined ? refreshMarginSeconds : Math.min(refreshMarginSeconds, Math.floor((exp - iat) / 2));
  }

  function expiresWithin(seconds: number): boolean {
    try {
      return keycloak.isTokenExpired(seconds);
    } catch {
      return true; // keycloak-js throws when it holds no token.
    }
  }

  function scheduleRenewal(): void {
    clearTimeout(renewalTimer);
    const exp = keycloak.tokenParsed?.exp;
    if (exp === undefined) return;
    // `timeSkew` is how far the clock of this device is ahead of Keycloak's.
    const renewAt = (exp + (keycloak.timeSkew ?? 0) - margin()) * 1000;
    renewalTimer = setTimeout(() => {
      // A failure is not reported here: the next request renews again, and it is the one with something to tell the user.
      if (document.visibilityState === 'visible') void renewWhenWithin(margin()).catch(() => {});
    }, Math.min(Math.max(renewAt - Date.now(), 0) + 1000, MAX_TIMER_MS));
  }

  /** Renews a token that expires within `seconds` (-1: in any case). keycloak-js joins the calls made at the same time. */
  async function renewWhenWithin(seconds: number): Promise<void> {
    if (await keycloak.updateToken(seconds)) scheduleRenewal();
  }

  // When the session ends (logout, rejected refresh token) the settled answer becomes "no session": a page mounted later in
  // the same load must not start from a snapshot of a session that no longer exists.
  keycloak.onAuthLogout = () => {
    settled = { session: null };
    clearTimeout(renewalTimer);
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
    scheduleRenewal();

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
        await renewWhenWithin(margin());
      } catch {
        // keycloak-js ends the session itself when the refresh token is rejected. Any other failure (Keycloak unreachable)
        // leaves the token, which still serves until it expires.
        if (expiresWithin(0)) return undefined;
      }
      return keycloak.token;
    },
    async renewToken(sent): Promise<TokenRenewal> {
      if (!keycloak.authenticated || !keycloak.token) return { kind: 'ended' };
      if (sent === keycloak.token) {
        if (!expiresWithin(margin())) return { kind: 'valid' };
        try {
          await renewWhenWithin(-1);
        } catch {
          return { kind: 'ended' };
        }
      }
      return { kind: 'renewed', token: keycloak.token };
    },
    onSessionEnd(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
