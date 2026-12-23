// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CLOSE_DIALOG,
  closeDialog,
  decideBack,
  handleBack,
  HISTORY_BACK,
  isOfflinePage,
  isRootPath,
  MINIMIZE,
  OFFLINE_PAGE,
  topDialog,
} from './backButton.js';

afterEach(() => {
  document.body.replaceChildren();
});

describe('the starting points', () => {
  it('are the home page and the portals, with or without a trailing slash', () => {
    expect(['/', '/donor', '/donor/', '/staff', '/staff///', '//'].map(isRootPath)).toEqual(Array(6).fill(true));
    expect(['/donor/appointments', '/donor/profile/edit', '/staff/points', '/signup', '/auth/callback'].map(isRootPath)).toEqual(Array(5).fill(false));
  });
});

describe('what back does', () => {
  it.each([
    // dialog, offline, atRoot, canGoBack -> action
    [true, false, false, true, CLOSE_DIALOG],
    [true, true, true, false, CLOSE_DIALOG],
    [false, true, false, true, MINIMIZE],
    [false, false, true, true, MINIMIZE],
    [false, false, true, false, MINIMIZE],
    [false, false, false, true, HISTORY_BACK],
    [false, false, false, false, MINIMIZE],
  ])('dialog %s, offline screen %s, at a starting point %s, can go back %s: %s', (dialogOpen, offlineScreen, atRoot, canGoBack, action) => {
    expect(decideBack({ dialogOpen, offlineScreen, atRoot, canGoBack })).toBe(action);
  });

  it('never asks for more than the three actions, so back never closes the app', () => {
    const actions = new Set();
    for (const dialogOpen of [true, false]) for (const offlineScreen of [true, false]) for (const atRoot of [true, false]) for (const canGoBack of [true, false]) {
      actions.add(decideBack({ dialogOpen, offlineScreen, atRoot, canGoBack }));
    }

    expect([...actions].sort()).toEqual([CLOSE_DIALOG, HISTORY_BACK, MINIMIZE]);
  });
});

describe('the dialog', () => {
  const dialog = (open) => {
    const element = document.createElement('dialog');
    if (open) element.setAttribute('open', '');
    element.close = vi.fn();
    document.body.append(element);
    return element;
  };

  it('on top is the last open one, and none when all are closed', () => {
    const closed = dialog(false);
    const first = dialog(true);
    const second = dialog(true);

    expect(topDialog(document)).toBe(second);
    first.remove();
    second.remove();
    expect(topDialog(document)).toBeNull();
    expect(closed.isConnected).toBe(true);
  });

  it('does not count the offline screen, which is a dialog but not one back closes', () => {
    const offline = dialog(true);
    offline.className = 'offline';
    const app = dialog(true);

    expect(topDialog(document)).toBe(app);
    app.remove();
    expect(topDialog(document)).toBeNull();
    expect(offline.isConnected).toBe(true);
  });

  it('is closed after a cancel event that nobody refuses', () => {
    const element = dialog(true);
    const cancelled = vi.fn();
    element.addEventListener('cancel', cancelled);

    closeDialog(element);

    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(element.close).toHaveBeenCalledTimes(1);
  });

  it('stays open when the page refuses the cancel event, as the Modal does while a request is out', () => {
    const element = dialog(true);
    element.addEventListener('cancel', (event) => event.preventDefault());

    closeDialog(element);

    expect(element.close).not.toHaveBeenCalled();
  });
});

describe('a press of back', () => {
  const press = ({ path, canGoBack, offline = false, withDialog = false }) => {
    const element = document.createElement('dialog');
    element.setAttribute('open', '');
    element.close = vi.fn();
    if (withDialog) document.body.append(element);
    const history = { back: vi.fn() };
    const minimize = vi.fn();
    const action = handleBack({ canGoBack, document, location: { pathname: path }, history, minimize, offlineScreen: () => offline });
    return { action, history, minimize, element };
  };

  it('closes the open dialog and leaves the page and the history alone', () => {
    const { action, history, minimize, element } = press({ path: '/donor/appointments', canGoBack: true, withDialog: true });

    expect(action).toBe(CLOSE_DIALOG);
    expect(element.close).toHaveBeenCalled();
    expect(history.back).not.toHaveBeenCalled();
    expect(minimize).not.toHaveBeenCalled();
  });

  it('goes back in the history inside the app', () => {
    const { action, history, minimize } = press({ path: '/donor/appointments', canGoBack: true });

    expect(action).toBe(HISTORY_BACK);
    expect(history.back).toHaveBeenCalledTimes(1);
    expect(minimize).not.toHaveBeenCalled();
  });

  it('sends the app to the background on a starting point, and on a page with no history', () => {
    for (const { path, canGoBack } of [{ path: '/donor', canGoBack: true }, { path: '/', canGoBack: false }, { path: '/donor/export', canGoBack: false }]) {
      const { history, minimize } = press({ path, canGoBack });

      expect(minimize, path).toHaveBeenCalledTimes(1);
      expect(history.back, path).not.toHaveBeenCalled();
    }
  });

  it('sends the app to the background while the offline screen is showing', () => {
    const { action, history } = press({ path: '/donor/appointments', canGoBack: true, offline: true });

    expect(action).toBe(MINIMIZE);
    expect(history.back).not.toHaveBeenCalled();
  });

  it('sends the app to the background on error.html, whatever the history says: going back would reload the failed address and loop', () => {
    document.body.innerHTML = '<main class="offline" data-offline-page></main>';

    for (const canGoBack of [true, false]) {
      const { action, history, minimize } = press({ path: '/error.html', canGoBack });

      expect(action).toBe(MINIMIZE);
      expect(minimize).toHaveBeenCalledTimes(1);
      expect(history.back).not.toHaveBeenCalled();
    }
  });

  it('recognises error.html by its marker and no other page', () => {
    expect(isOfflinePage(document)).toBe(false);
    document.body.innerHTML = '<main data-offline-page></main>';
    expect(isOfflinePage(document)).toBe(true);
    expect(OFFLINE_PAGE).toBe('[data-offline-page]');
  });

  it('still goes back in the history on an ordinary page of the app', () => {
    document.body.innerHTML = '<main id="root"></main>';

    expect(press({ path: '/donor/appointments', canGoBack: true }).action).toBe(HISTORY_BACK);
  });
});
