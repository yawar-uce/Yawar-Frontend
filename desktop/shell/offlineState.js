// The logic of the offline screen, without the page: which message to show and when to try again. It runs in the page
// (offline.js loads it) and in the unit tests. No timers: the screen retries when the user asks, and once when the system
// reports that the network is back (the `online` event), never on a clock.

export const NO_NETWORK = 'no-network';
export const SERVICE = 'service';

export const MESSAGES = {
  [NO_NETWORK]: {
    title: 'No hay conexión',
    detail: 'Revisa tu conexión a internet. Yawar lo intentará de nuevo cuando vuelva la conexión, o pulsa «Reintentar».',
    waiting: 'Sin conexión. Esperando a que vuelva la red…',
  },
  [SERVICE]: {
    title: 'El servicio no responde',
    detail: 'Tu equipo parece tener conexión, pero Yawar no pudo comunicarse con el servidor. Inténtalo de nuevo en unos minutos.',
    waiting: '',
  },
};
export const RETRYING = 'Reintentando…';
export const RECOVERED = 'Se recuperó la conexión. Reintentando…';
export const STILL_OFFLINE = 'Sigue sin conexión. Yawar lo intentará cuando vuelva la red.';

/**
 * State of the screen. `hint` is the kind of failure the app reported (`no-network` or `service`), `online` what the browser
 * says now (navigator.onLine). The computer being offline always wins; otherwise a `no-network` hint (the system reported a
 * disconnection while loading) stands until the network comes back.
 *
 * Every method returns `{ kind, title, detail, status, retry }`: what to show and whether to navigate to the retry address again
 * (`retry` is never true while the computer is offline: there is nothing to try).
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
    /** The «Reintentar» button: tries again when the computer is online, and says it is still offline when it is not. */
    retryRequested() {
      status = currentOnline ? RETRYING : STILL_OFFLINE;
      return view(currentOnline);
    },
    /** The system says the network is back: the old failure no longer applies, so try the page again. */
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
