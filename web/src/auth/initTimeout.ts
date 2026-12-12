/**
 * How long the app waits for the identity service before it stops blocking on it. Every remote dependency has a timeout and a
 * fallback (ADR-031): after the bound the visitor is treated as anonymous, with a warning. keycloak-js keeps going and, if its
 * answer comes later, the session is adopted (AuthProvider).
 *
 * Two things bound `keycloak.init()` and they do not cover the same step (keycloak-js 26, lib/keycloak.js):
 *  - `messageReceiveTimeout` bounds ONLY the third-party-cookie check that init runs first (#check3pCookiesSupported). It
 *    makes init reject if that frame does not answer.
 *  - The silent check-sso frame that comes next (#checkSsoSilently) has NO timeout at all. A Keycloak that answers the
 *    cookie step but never answers `/auth` leaves init() pending for ever. The only bound of that step is the timer of the
 *    app (AUTH_INIT_TIMEOUT_MS, in AuthProvider); without it the page would wait for ever.
 */

/** keycloak-js `messageReceiveTimeout`: the wait for the third-party-cookie check frame (its default is 10 s). */
export const KEYCLOAK_MESSAGE_TIMEOUT_MS = 4000;

/** The wait of the app for `AuthClient.init()` (the whole of it, silent frame included) before it carries on as anonymous. */
export const AUTH_INIT_TIMEOUT_MS = 5000;

/**
 * The wait when the page is the return from the sign-in form: init is then exchanging the authorization code for tokens (a
 * request to Keycloak), which must not be cut short by the 5 s of a visitor with no session to restore.
 */
export const CALLBACK_INIT_TIMEOUT_MS = 20000;

/** Where Keycloak sends the browser back after the sign-in form (the redirect URI the app registers). */
export const CALLBACK_PATH = '/callback';

/** The response mode the app asks keycloak-js for: the authorization response comes in the URL fragment. */
export const RESPONSE_MODE = 'fragment';

/**
 * True when the URL is the return from the sign-in form, carrying an authorization response (`state` plus `code`, or
 * `error`) in the fragment. Read it before keycloak-js starts: it removes the parameters from the URL while it initialises.
 */
export function hasAuthResponse(location: Pick<Location, 'pathname' | 'hash'>): boolean {
  if (location.pathname !== CALLBACK_PATH) return false;
  const params = new URLSearchParams(location.hash.replace(/^#/, ''));
  return params.has('state') && (params.has('code') || params.has('error'));
}

/** The bound of the app's wait for `init()` on this URL. */
export function initTimeoutFor(location: Pick<Location, 'pathname' | 'hash'>): number {
  return hasAuthResponse(location) ? CALLBACK_INIT_TIMEOUT_MS : AUTH_INIT_TIMEOUT_MS;
}
