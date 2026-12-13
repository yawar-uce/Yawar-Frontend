// What the shell does when a page cannot be reached (YAW-250). The app itself is local (the web build, served from the
// computer), so the pages that can fail are the ones that live elsewhere: the Keycloak sign-in and Google's. When one of those
// navigations fails because of the network, the window shows the offline screen of desktop/shell instead of an error box.

/** The address prefix the loopback server serves the shell pages (the offline screen) from. */
export const SHELL_PREFIX = '/_shell/';
/** No network at all (the computer is offline) or a network with a server that does not answer. */
export const NO_NETWORK = 'no-network';
export const SERVICE = 'service';

/** A navigation that was cancelled by a newer one or refused by the navigation guard: not a failure to show. */
export const ABORTED = -3;

// Chromium net error codes (net/base/net_error_list.h) of a page that could not be reached.
const DISCONNECTED = new Set([-106, -21]); // ERR_INTERNET_DISCONNECTED, ERR_NETWORK_CHANGED
const UNREACHABLE = new Set([
  -7, // ERR_TIMED_OUT
  -15, // ERR_SOCKET_NOT_CONNECTED
  -100, // ERR_CONNECTION_CLOSED
  -101, // ERR_CONNECTION_RESET
  -102, // ERR_CONNECTION_REFUSED
  -104, // ERR_CONNECTION_FAILED
  -105, // ERR_NAME_NOT_RESOLVED
  -109, // ERR_ADDRESS_UNREACHABLE
  -118, // ERR_CONNECTION_TIMED_OUT
  -130, // ERR_PROXY_CONNECTION_FAILED
  -137, // ERR_NAME_RESOLUTION_FAILED
  -324, // ERR_EMPTY_RESPONSE
]);

/**
 * Why a main-frame load failed, for the offline screen: `no-network` when the computer is offline (or the system says the
 * network went away), `service` when it is online but the server does not answer; null for a failure that is not a network
 * one (a certificate, a blocked page, an invalid address), which keeps the error box.
 */
export function classifyFailure(errorCode, online) {
  if (DISCONNECTED.has(errorCode)) return NO_NETWORK;
  if (!UNREACHABLE.has(errorCode)) return null;
  return online ? SERVICE : NO_NETWORK;
}

/** Whether a failed load is the shell's own page (the offline screen failing to load must not open itself again). */
export const isShellAddress = (origin, url) => typeof url === 'string' && url.startsWith(`${origin}${SHELL_PREFIX}`);

/** The offline screen for a kind of failure. The failed address is NOT in it: the main process keeps it (see server.js). */
export function offlineUrl(origin, kind) {
  return `${origin}${SHELL_PREFIX}offline.html?kind=${kind === NO_NETWORK ? NO_NETWORK : SERVICE}`;
}
