import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { showWhenReady } from './showWindow.js';

function fakeWindow(destroyed = false) {
  return Object.assign(new EventEmitter(), { show: vi.fn(), maximize: vi.fn(), isDestroyed: () => destroyed });
}
const timer = () => {
  let callback;
  return { setTimer: vi.fn((fn) => { callback = fn; return { unref: vi.fn() }; }), fire: () => callback() };
};

describe('showWhenReady', () => {
  it('shows the window when its first page is painted, and does not before', () => {
    const window = fakeWindow();
    showWhenReady(window, false, timer());
    expect(window.show).not.toHaveBeenCalled();

    window.emit('ready-to-show');

    expect(window.show).toHaveBeenCalledTimes(1);
    expect(window.maximize).not.toHaveBeenCalled();
  });

  it('maximises (which also shows) a window that was maximised', () => {
    const window = fakeWindow();
    showWhenReady(window, true, timer());

    window.emit('ready-to-show');

    expect(window.maximize).toHaveBeenCalledTimes(1);
    expect(window.show).not.toHaveBeenCalled();
  });

  it('shows it anyway when the first paint never comes, and only once', () => {
    const window = fakeWindow();
    const clock = timer();
    showWhenReady(window, false, { ...clock, fallbackMs: 3000 });
    expect(clock.setTimer).toHaveBeenCalledWith(expect.any(Function), 3000);

    clock.fire();
    window.emit('ready-to-show');
    clock.fire();

    expect(window.show).toHaveBeenCalledTimes(1);
  });

  it('does nothing for a window that is gone', () => {
    const window = fakeWindow(true);
    showWhenReady(window, true, timer());

    window.emit('ready-to-show');

    expect(window.show).not.toHaveBeenCalled();
    expect(window.maximize).not.toHaveBeenCalled();
  });

  it('does not keep the process alive for the fallback timer', () => {
    const clock = timer();
    const handle = { unref: vi.fn() };
    clock.setTimer.mockReturnValue(handle);

    showWhenReady(fakeWindow(), false, clock);

    expect(handle.unref).toHaveBeenCalled();
  });

  it('works with the default timer', () => {
    vi.useFakeTimers();
    try {
      const window = fakeWindow();
      showWhenReady(window, false);
      vi.advanceTimersByTime(5000);
      expect(window.show).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
