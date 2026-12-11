// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOfflineOverlay } from './offlineOverlay.js';
import { RECONNECTED, STILL_OFFLINE } from './offlineState.js';

/** The part of `window` the overlay uses: the network state and its events, driven by the test. */
function phone({ online }) {
  const events = new EventTarget();
  const fake = {
    navigator: { onLine: online },
    addEventListener: (...args) => events.addEventListener(...args),
    removeEventListener: (...args) => events.removeEventListener(...args),
    go(next) {
      fake.navigator.onLine = next;
      events.dispatchEvent(new Event(next ? 'online' : 'offline'));
    },
  };
  return fake;
}

const overlay = () => document.getElementById('yawar-offline');
const announcement = () => document.getElementById('yawar-offline-announcement')?.textContent;

function page() {
  document.body.innerHTML = '<div id="root"><button id="action">Reservar</button></div>';
  return document.getElementById('action');
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('the offline overlay', () => {
  it('is not there while the phone is online', () => {
    page();
    createOfflineOverlay({ window: phone({ online: true }), document });

    expect(overlay()).toBeNull();
    expect(document.getElementById('root').hasAttribute('inert')).toBe(false);
  });

  it('opens at start when the phone is offline, as a labelled dialog with the title focused and the app inert', () => {
    page();
    const handle = createOfflineOverlay({ window: phone({ online: false }), document });

    expect(handle.isShowing()).toBe(true);
    expect(overlay().tagName).toBe('DIALOG');
    expect(overlay().hasAttribute('open')).toBe(true);
    expect(overlay().getAttribute('aria-labelledby')).toBe('offline-title');
    expect(overlay().getAttribute('aria-describedby')).toBe('offline-detail');
    expect(overlay().querySelector('h1').textContent).toBe('No hay conexión');
    expect(document.activeElement).toBe(overlay().querySelector('h1'));
    expect(document.getElementById('root').hasAttribute('inert')).toBe(true);
    expect([...overlay().querySelectorAll('button')].map((button) => button.textContent)).toEqual(['Reintentar']);
  });

  it('opens when the network goes away and closes by itself when it comes back, returning the focus', () => {
    const action = page();
    action.focus();
    const phoneOnline = phone({ online: true });
    const handle = createOfflineOverlay({ window: phoneOnline, document });

    phoneOnline.go(false);
    expect(handle.isShowing()).toBe(true);
    phoneOnline.go(true);

    expect(handle.isShowing()).toBe(false);
    expect(overlay()).toBeNull();
    expect(document.getElementById('root').hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(action);
    expect(announcement()).toBe(RECONNECTED);
  });

  it('says it is still offline when «Reintentar» is pressed with no network, and stays', () => {
    page();
    const handle = createOfflineOverlay({ window: phone({ online: false }), document });

    overlay().querySelector('button').click();

    expect(handle.isShowing()).toBe(true);
    expect(overlay().querySelector('[role="status"]').textContent).toBe(STILL_OFFLINE);
  });

  it('closes on «Reintentar» when the network is back but the event did not arrive', () => {
    page();
    const offlinePhone = phone({ online: false });
    const handle = createOfflineOverlay({ window: offlinePhone, document });

    offlinePhone.navigator.onLine = true;
    overlay().querySelector('button').click();

    expect(handle.isShowing()).toBe(false);
  });

  it('cannot be dismissed with Escape: the cancel event is refused', () => {
    page();
    createOfflineOverlay({ window: phone({ online: false }), document });

    const proceed = overlay().dispatchEvent(new Event('cancel', { cancelable: true }));

    expect(proceed).toBe(false);
    expect(overlay()).not.toBeNull();
  });

  it('opens again when the browser closes it without asking (a second Escape in a row cannot be cancelled), while offline', () => {
    const proto = HTMLDialogElement.prototype;
    const original = { showModal: proto.showModal, close: proto.close };
    const shown = [];
    proto.showModal = function showModal() {
      shown.push(this.id);
      this.setAttribute('open', '');
    };
    // The browser's close: the dialog is closed first and the `close` event follows.
    proto.close = function close() {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
    try {
      page();
      const offlinePhone = phone({ online: false });
      const handle = createOfflineOverlay({ window: offlinePhone, document });
      expect(shown).toEqual(['yawar-offline']);

      overlay().close(); // what the second Escape does

      expect(shown).toEqual(['yawar-offline', 'yawar-offline']);
      expect(overlay().hasAttribute('open')).toBe(true);
      expect(handle.isShowing()).toBe(true);
      expect(document.getElementById('root').hasAttribute('inert')).toBe(true);

      // When the network is back it closes for good: its own close does not open it again.
      offlinePhone.go(true);

      expect(overlay()).toBeNull();
      expect(handle.isShowing()).toBe(false);
      expect(shown).toHaveLength(2);
    } finally {
      for (const [name, value] of Object.entries(original)) {
        if (value) proto[name] = value;
        else delete proto[name];
      }
    }
  });

  it('uses no timer: nothing is scheduled while it waits', () => {
    const timers = vi.spyOn(globalThis, 'setInterval');
    const timeouts = vi.spyOn(globalThis, 'setTimeout');
    page();

    const offlinePhone = phone({ online: false });
    createOfflineOverlay({ window: offlinePhone, document });
    offlinePhone.go(true);
    offlinePhone.go(false);

    expect(timers).not.toHaveBeenCalled();
    expect(timeouts).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('stops listening, and closes, when it is stopped', () => {
    page();
    const offlinePhone = phone({ online: false });
    const handle = createOfflineOverlay({ window: offlinePhone, document });

    handle.stop();
    offlinePhone.go(false);

    expect(overlay()).toBeNull();
  });
});
