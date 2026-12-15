// The Android back button (button or gesture), decided in the page (YAW-251). @capacitor/app tells the page that back was
// pressed and whether the WebView has a previous page; the page decides, because only it knows what is on the screen. The
// native side (MainActivity) handles the pages that are not the app's, which this code never sees.

/** The pages that are a starting point of the app: the home page and the portal of each kind of user. */
export const ROOT_PATHS = ['/', '/donor', '/staff'];

export const CLOSE_DIALOG = 'close-dialog';
export const HISTORY_BACK = 'history-back';
export const MINIMIZE = 'minimize';

/** `text` without the slashes at its end. A loop, not a regular expression: linear on any input. */
function withoutTrailingSlashes(text) {
  let end = text.length;
  while (end > 0 && text[end - 1] === '/') end -= 1;
  return text.slice(0, end);
}

/** Whether the path is a starting point; a trailing slash does not matter. */
export function isRootPath(pathname) {
  const path = pathname.length > 1 ? withoutTrailingSlashes(pathname) : pathname;
  return ROOT_PATHS.includes(path || '/');
}

/** The marker error.html carries: the page Capacitor loads after a failed main-frame load is itself the offline screen. */
export const OFFLINE_PAGE = '[data-offline-page]';

/**
 * Whether the page is error.html. Going back from it would reload the address that failed, which fails again and lands on
 * error.html again: a loop. It counts as the offline screen, so back sends the app to the background.
 */
export const isOfflinePage = (root) => root.querySelector(OFFLINE_PAGE) !== null;

/**
 * What back does, first rule that applies:
 *  1. an open dialog is closed (it is on top of everything, and the page behind it must stay as it is),
 *  2. while the offline screen covers the app (the overlay, or error.html which is the offline screen itself), back sends the
 *     app to the background (nothing beneath can be used, and history back from error.html would loop on the failed address),
 *  3. on a starting point the app goes to the background, the way Android apps do: it does not walk back through the
 *     pages that led there (the sign-out, the sign-in) and does not do nothing,
 *  4. elsewhere it goes back in the history of the app,
 *  5. a page with no history (opened from outside, or after the sign-in cleared it) goes to the background too: back never
 *     closes the app, so the session is not lost by pressing it once too often.
 */
export function decideBack({ dialogOpen, offlineScreen = false, atRoot, canGoBack }) {
  if (dialogOpen) return CLOSE_DIALOG;
  if (offlineScreen || atRoot) return MINIMIZE;
  return canGoBack ? HISTORY_BACK : MINIMIZE;
}

/**
 * The dialog of the app on top: the last open one in the document (a dialog opened from another one comes after it). The
 * offline screen is a dialog too, but back does not close it (see decideBack), so it is not counted.
 */
export function topDialog(root) {
  const open = root.querySelectorAll('dialog[open]:not(.offline)');
  return open.length > 0 ? open[open.length - 1] : null;
}

/**
 * Closes the dialog as the Escape key would: with a cancel event the dialog can refuse (the web app's Modal does while a
 * request is out), and only when nobody refuses is it closed.
 */
export function closeDialog(dialog) {
  const proceed = dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
  if (proceed) dialog.close();
}

/**
 * Handles one press of back. `canGoBack` comes from the native side; `minimize` sends the app to the background and
 * `offlineScreen()` says whether the overlay is showing; the page being error.html counts as well (see isOfflinePage). Returns
 * the action taken.
 */
export function handleBack({ canGoBack, document: page, location, history, minimize, offlineScreen = () => false }) {
  const dialog = topDialog(page);
  const action = decideBack({
    dialogOpen: dialog !== null,
    offlineScreen: offlineScreen() || isOfflinePage(page),
    atRoot: isRootPath(location.pathname),
    canGoBack,
  });
  if (action === CLOSE_DIALOG) closeDialog(dialog);
  else if (action === HISTORY_BACK) history.back();
  else minimize();
  return action;
}
