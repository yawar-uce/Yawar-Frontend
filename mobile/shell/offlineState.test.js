import { describe, expect, it } from 'vitest';
import { createOfflineState, MESSAGES, NO_NETWORK, RECOVERED, RETRYING, SERVICE, STILL_OFFLINE } from './offlineState.js';

describe('the offline screen when it opens', () => {
  it('says there is no connection when the phone is offline, whatever the app reported', () => {
    for (const hint of [NO_NETWORK, SERVICE, undefined]) {
      const view = createOfflineState({ hint, online: false }).start();

      expect(view.kind).toBe(NO_NETWORK);
      expect(view.title).toBe('No hay conexión');
      expect(view.retry).toBe(false);
    }
  });

  it('says the service does not respond when the phone is online and the server did not answer', () => {
    const view = createOfflineState({ hint: SERVICE, online: true }).start();

    expect(view.kind).toBe(SERVICE);
    expect(view.title).toBe('El servicio no responde');
    expect(view.detail).toContain('Tu teléfono parece tener conexión');
    expect(view.status).toBe('');
  });

  it('keeps saying there is no connection after a no-network report while the WebView still says online', () => {
    expect(createOfflineState({ hint: NO_NETWORK, online: true }).start().kind).toBe(NO_NETWORK);
  });

  it('treats an unknown hint, or none, as a service that does not answer', () => {
    expect(createOfflineState({ hint: 'weird', online: true }).start().kind).toBe(SERVICE);
    expect(createOfflineState({ online: undefined }).start().kind).toBe(SERVICE);
  });
});

describe('trying again', () => {
  it('tries when the button is pressed and the phone is online, and says so', () => {
    const state = createOfflineState({ hint: SERVICE, online: true });

    const view = state.retryRequested();

    expect(view.retry).toBe(true);
    expect(view.status).toBe(RETRYING);
  });

  it('does not try while the phone is offline: it says it is still offline', () => {
    const state = createOfflineState({ hint: NO_NETWORK, online: false });

    const view = state.retryRequested();

    expect(view.retry).toBe(false);
    expect(view.status).toBe(STILL_OFFLINE);
    expect(view.kind).toBe(NO_NETWORK);
  });

  it('tries by itself, once, when the system says the network is back, and clears the old failure', () => {
    const state = createOfflineState({ hint: NO_NETWORK, online: false });

    const back = state.networkBack();

    expect(back.retry).toBe(true);
    expect(back.status).toBe(RECOVERED);
    expect(back.kind).toBe(SERVICE);
  });

  it('does not try on its own when the network goes away, and waits for it', () => {
    const state = createOfflineState({ hint: SERVICE, online: true });

    const lost = state.networkLost();

    expect(lost.retry).toBe(false);
    expect(lost.kind).toBe(NO_NETWORK);
    expect(lost.status).toBe(MESSAGES[NO_NETWORK].waiting);
  });

  it('follows the network through a loss, a failed press and a return, trying only on the return', () => {
    const state = createOfflineState({ hint: SERVICE, online: true });

    const steps = [state.networkLost(), state.retryRequested(), state.networkBack()].map((view) => view.retry);

    expect(steps).toEqual([false, false, true]);
  });
});

describe('the messages', () => {
  it('are in Spanish, tell what happened and what to do, and have no technical jargon', () => {
    for (const message of Object.values(MESSAGES)) {
      const text = `${message.title} ${message.detail}`;

      expect(text).not.toMatch(/\b(error|timeout|http|dns|socket|exception|failed|offline)\b/i);
      expect(message.detail.length).toBeGreaterThan(40);
    }
    expect(MESSAGES[NO_NETWORK].detail).toBe(
      'Revisa tu conexión a internet. Yawar lo intentará de nuevo cuando vuelva la conexión, o pulsa «Reintentar».',
    );
  });
});
