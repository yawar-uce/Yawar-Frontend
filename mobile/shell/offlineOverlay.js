// The offline screen inside the app (YAW-251). The web app is local (the bundle is in the APK), so "offline" here means the
// phone has no network: every screen that matters needs the API Gateway. When the WebView reports it (navigator.onLine and
// the offline event) a full-screen overlay says «No hay conexión»; when the network comes back (the online event) it closes by
// itself. There is no timer and no request: the data of the app refetches itself on reconnection (TanStack Query), and
// «Reintentar» only looks at what the WebView says again. Escape does not dismiss it, not even a second one in a row. A server that does not answer on a phone that does have a network
// is told by the app's own error states, and by error.html when a page cannot be loaded at all.
import { createOfflineState, NO_NETWORK, RECONNECTED } from './offlineState.js';
import { OVERLAY_BOX, partsOf, showView } from './offlineView.js';

const OVERLAY_ID = 'yawar-offline';

/**
 * Shows and hides the overlay by the network events of `window`. The app behind it is made inert (no focus, no screen reader
 * access) and gets the focus back, where it was, when the overlay closes. Returns `{ isShowing, stop }`.
 */
export function createOfflineOverlay({ window, document, app = document.getElementById('root') }) {
  const state = createOfflineState({ hint: NO_NETWORK, online: window.navigator.onLine });
  let overlay = null;
  let returnFocus = null;

  function announce(text) {
    // The overlay is gone when its last message matters, so it is read from a region that stays.
    let region = document.getElementById('yawar-offline-announcement');
    if (!region) {
      region = document.createElement('div');
      region.id = 'yawar-offline-announcement';
      region.className = 'offline-announcement';
      region.setAttribute('role', 'status');
      region.setAttribute('aria-live', 'polite');
      document.body.append(region);
    }
    region.textContent = text;
  }

  function open(view) {
    if (!overlay) {
      returnFocus = document.activeElement;
      overlay = document.createElement('dialog');
      overlay.id = OVERLAY_ID;
      overlay.className = 'offline';
      overlay.setAttribute('aria-labelledby', 'offline-title');
      overlay.setAttribute('aria-describedby', 'offline-detail');
      overlay.innerHTML = OVERLAY_BOX;
      partsOf(overlay).retry.addEventListener('click', retry);
      document.body.append(overlay);
      // A modal dialog opened last is on top of the ones opened before and the only one that can be used, also when a
      // dialog of the app is open. The donor cannot dismiss it: Escape only asks to close it, and the answer is no.
      overlay.addEventListener('cancel', (event) => event.preventDefault());
      // A second Escape in a row is not cancelable: the browser closes the dialog without asking. While the phone is offline
      // (the overlay still exists) it is opened again, so the donor cannot dismiss it either way.
      const element = overlay;
      element.addEventListener('close', () => {
        if (overlay === element && element.isConnected && typeof element.showModal === 'function') element.showModal();
      });
      if (typeof overlay.showModal === 'function') overlay.showModal();
      else overlay.setAttribute('open', '');
      app?.setAttribute('inert', '');
      showView(overlay, view, { moveFocus: true });
      return;
    }
    showView(overlay, view);
  }

  function close() {
    if (!overlay) return;
    const closing = overlay;
    // Forgotten first: its `close` event must not open it again (see open).
    overlay = null;
    if (typeof closing.close === 'function') closing.close();
    closing.remove();
    app?.removeAttribute('inert');
    if (returnFocus?.isConnected) returnFocus.focus();
    returnFocus = null;
    announce(RECONNECTED);
  }

  /** «Reintentar»: looks again at what the WebView says, in case an event was missed. */
  function retry() {
    if (window.navigator.onLine === false) {
      state.networkLost();
      handle(state.retryRequested());
    } else {
      handle(state.networkBack());
    }
  }

  /** A view of the state: while there is nothing to try (`retry` false) the screen stays and says why; otherwise it closes. */
  function handle(view) {
    if (view.retry) close();
    else open(view);
  }

  const onOffline = () => open(state.networkLost());
  const onOnline = () => handle(state.networkBack());
  window.addEventListener('offline', onOffline);
  window.addEventListener('online', onOnline);
  if (window.navigator.onLine === false) open(state.start());

  return {
    isShowing: () => overlay !== null,
    stop() {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      close();
    },
  };
}
