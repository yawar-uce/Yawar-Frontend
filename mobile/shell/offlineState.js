// The logic of the offline screen, without the page: which message to show and when to try again (YAW-251). It runs in the
// shell (the overlay of the app) and in the error page, and in the unit tests. The wording and the rules are those of the
// offline screen of the desktop app (desktop/shell/offlineState.js); this copy is small and the two apps load their pages
// from different places, so they do not share the file. No timers: the screen retries when the user asks, and when the system
// reports that the network is back (the `online` event), never on a clock.

export const NO_NETWORK = 'no-network';
export const SERVICE = 'service';

export const MESSAGES = {
  [NO_NETWORK]: {
    title: 'No hay conexión',
    detail: 'Revisa tu conexión a internet. Yawar volverá a intentarlo solo cuando vuelva la red, o puedes pulsar «Reintentar».',
    waiting: 'Sin conexión. Esperando a que vuelva la red…',
  },
  [SERVICE]: {
    title: 'El servicio no responde',
    detail: 'Tu teléfono parece tener conexión, pero Yawar no pudo comunicarse con el servidor. Inténtalo de nuevo en unos minutos.',
    waiting: '',
  },
};
export const RETRYING = 'Reintentando…';
export const RECOVERED = 'Se recuperó la conexión. Reintentando…';
/** Said to a screen reader when the overlay closes by itself: the app is usable again. */
export const RECONNECTED = 'Se recuperó la conexión.';
export const STILL_OFFLINE = 'Sigue sin conexión. Yawar lo intentará cuando vuelva la red.';

/**
 * State of the screen. `hint` is the kind of failure the app reported (`no-network` or `service`), `online` what the WebView
 * says now (navigator.onLine). The phone being offline always wins; otherwise a `no-network` hint stands until the network
 * comes back.
 *
 * Every method returns `{ kind, title, detail, status, retry }`: what to show and whether to try the app again (`retry` is
 * never true while the phone is offline: there is nothing to try).
 */
export function createOfflineState({ hint, online }) {
  let currentHint = hint === NO_NETWORK ? NO_NETWORK : SERVICE;
  let currentOnline = online !== false;
  let status = '';

  const view = (retry) => {
    const kind = !currentOnline || currentHint === NO_NETWORK ? NO_NETWORK : SERVICE;
    const message = MESSAGES[kind];
    return { kind, title: message.title, detail: message.detail, status: status || message.waiting, retry };
  };

  return {
    /** The screen as it opens. */
    start: () => view(false),
    /** The «Reintentar» button: tries again when the phone is online, and says it is still offline when it is not. */
    retryRequested() {
      status = currentOnline ? RETRYING : STILL_OFFLINE;
      return view(currentOnline);
    },
    /** The system says the network is back: the old failure no longer applies, so try the app again. */
    networkBack() {
      currentOnline = true;
      currentHint = SERVICE;
      status = RECOVERED;
      return view(true);
    },
    /** The system says the network is gone. */
    networkLost() {
      currentOnline = false;
      status = '';
      return view(false);
    },
  };
}
