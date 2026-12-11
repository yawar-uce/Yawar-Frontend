import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_HEIGHT,
  DEFAULT_WIDTH,
  loadWindowState,
  MIN_HEIGHT,
  MIN_WIDTH,
  minHeightFor,
  resolveBounds,
  sanitize,
  saveWindowState,
  trackWindowState,
  windowGeometry,
} from './windowState.js';

const display = (x, y, width, height) => ({ workArea: { x, y, width, height } });
/** A 1920 x 1040 work area (a 1080 screen and a taskbar) with another monitor to its right and one below it. */
const primary = display(0, 0, 1920, 1040);
const right = display(1920, 0, 1280, 984);
const below = display(0, 1040, 1920, 1000);
const displays = [primary, right, below];
const saved = (patch = {}) => ({ x: 100, y: 80, width: 900, height: 700, maximized: false, ...patch });

describe('sanitize', () => {
  it('keeps the five values of the geometry', () => {
    expect(sanitize({ x: 10, y: -20, width: 800, height: 600, maximized: true })).toEqual({ x: 10, y: -20, width: 800, height: 600, maximized: true });
  });

  it('keeps nothing else: an extra member (a name, an address, a page) never reaches the file', () => {
    const clean = sanitize({ x: 1, y: 2, width: 800, height: 600, maximized: false, email: 'a@b.ec', url: 'http://x', name: 'Ana' });

    expect(Object.keys(clean).sort()).toEqual(['height', 'maximized', 'width', 'x', 'y']);
  });

  it.each([
    ['not an object', 'text'],
    ['null', null],
    ['an array', [1, 2]],
    ['no size', { x: 1, y: 2 }],
    ['a size that is not a whole number', { width: 800.5, height: 600 }],
    ['a size that is a string', { width: '800', height: '600' }],
    ['a size of zero or less', { width: 0, height: -5 }],
    ['a size that no screen has', { width: 1_000_000, height: 600 }],
  ])('rejects %s', (_label, raw) => {
    expect(sanitize(raw)).toBeNull();
  });

  it('drops a position that is not two sane coordinates and treats maximized as false unless it is exactly true', () => {
    expect(sanitize({ x: 'a', y: 2, width: 800, height: 600 })).toEqual({ width: 800, height: 600, maximized: false });
    expect(sanitize({ x: 5, width: 800, height: 600 })).toEqual({ width: 800, height: 600, maximized: false });
    expect(sanitize({ x: 1e9, y: 0, width: 800, height: 600 })).toEqual({ width: 800, height: 600, maximized: false });
    expect(sanitize({ width: 800, height: 600, maximized: 'yes' }).maximized).toBe(false);
  });
});

describe('the file', () => {
  let dir;
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));
  const fileIn = () => path.join((dir = mkdtempSync(path.join(tmpdir(), 'yawar-state-'))), 'userData', 'window-state.json');

  it('is written and read back, creating the folder, with only the geometry in it', () => {
    const file = fileIn();

    expect(saveWindowState(file, { ...saved(), token: 'secret' })).toBe(true);

    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ x: 100, y: 80, width: 900, height: 700, maximized: false });
    expect(loadWindowState(file)).toEqual(saved());
    expect(readFileSync(file, 'utf8')).not.toContain('secret');
  });

  it('is replaced in one step: no temporary file is left', () => {
    const file = fileIn();
    saveWindowState(file, saved());
    saveWindowState(file, saved({ x: 5 }));

    expect(loadWindowState(file)?.x).toBe(5);
    expect(() => readFileSync(`${file}.tmp`)).toThrow();
  });

  it('is not written for a state that is not a geometry, and a failing disk is not an error', () => {
    const file = fileIn();

    expect(saveWindowState(file, { nonsense: true })).toBe(false);
    expect(saveWindowState(file, saved(), { mkdirSync: () => { throw new Error('read-only'); }, writeFileSync, renameSync: () => {} })).toBe(false);
  });

  it('is ignored when missing, damaged, hand-edited into something else or too large', () => {
    const file = fileIn();
    expect(loadWindowState(file)).toBeNull();

    saveWindowState(file, saved());
    for (const text of ['', '{not json', 'null', '[]', '{"width":"wide","height":1}', `{"width":800,"height":600,"pad":"${'x'.repeat(2000)}"}`]) {
      writeFileSync(file, text);
      expect(loadWindowState(file), text.slice(0, 30)).toBeNull();
    }
  });
});

describe('resolveBounds', () => {
  it('opens a first window at the default size, centred (no position)', () => {
    expect(resolveBounds(null, displays, primary)).toEqual({ width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT });
    expect([DEFAULT_WIDTH, DEFAULT_HEIGHT]).toEqual([1100, 800]);
  });

  it('shrinks the default to a small screen, but never below the minimum', () => {
    expect(resolveBounds(null, [display(0, 0, 1366, 728)], display(0, 0, 1366, 728))).toEqual({ width: 1100, height: 728 });
    expect(resolveBounds(null, [display(0, 0, 320, 480)], display(0, 0, 320, 480))).toEqual({ width: MIN_WIDTH, height: 480 });
  });

  it('never opens taller than a small or scaled display: the minimum height is the work area when that is under 600', () => {
    const small = display(0, 0, 1280, 540);
    expect(minHeightFor(small.workArea)).toBe(540);
    expect(minHeightFor(primary.workArea)).toBe(MIN_HEIGHT);
    expect(resolveBounds(null, [small], small)).toEqual({ width: 1100, height: 540 });
    expect(resolveBounds(saved({ x: 0, y: 0, height: 100 }), [small], small)).toEqual({ x: 0, y: 0, width: 900, height: 540 });
  });

  it('gives the window a minimum height that fits the display it opens on', () => {
    const small = display(0, 0, 1280, 540);
    expect(windowGeometry(null, [small], small)).toEqual({ width: 1100, height: 540, minWidth: MIN_WIDTH, minHeight: 540 });
    expect(windowGeometry(saved(), displays, primary)).toEqual({ x: 100, y: 80, width: 900, height: 700, minWidth: MIN_WIDTH, minHeight: MIN_HEIGHT });
    // On the monitor where the saved window is, not on the primary one.
    const tall = display(0, 0, 1920, 1040);
    expect(windowGeometry(saved({ x: 2000, y: 50 }), [tall, display(1920, 0, 1024, 500)], tall)).toMatchObject({ height: 500, minHeight: 500 });
  });

  it('restores a window where it was, when a display shows it', () => {
    expect(resolveBounds(saved(), displays, primary)).toEqual({ x: 100, y: 80, width: 900, height: 700 });
  });

  it('restores a window on the second monitor and on a monitor with negative coordinates', () => {
    expect(resolveBounds(saved({ x: 2000, y: 50 }), displays, primary)).toMatchObject({ x: 2000, y: 50 });
    const left = display(-1280, 0, 1280, 984);
    expect(resolveBounds(saved({ x: -1200, y: 40 }), [left, primary], primary)).toMatchObject({ x: -1200, y: 40 });
  });

  it('puts the window back on the primary display, centred, when its monitor is gone', () => {
    expect(resolveBounds(saved({ x: 2000, y: 50 }), [primary], primary)).toEqual({ width: 900, height: 700 });
  });

  it('puts it back when it is off every screen, above the top (title bar out of reach) or only a sliver shows', () => {
    for (const patch of [{ x: 99999, y: 99999 }, { x: 100, y: -300 }, { x: 1900, y: 80 }, { x: -880, y: 80 }, { x: 100, y: 1030 + 1040 }]) {
      const bounds = resolveBounds(saved(patch), [primary], primary);
      expect(bounds, JSON.stringify(patch)).toEqual({ width: 900, height: 700 });
    }
  });

  it('keeps a window that straddles two monitors: its title bar shows on one of them', () => {
    expect(resolveBounds(saved({ x: 1900, y: 80 }), [primary, right], primary)).toMatchObject({ x: 1900, y: 80 });
  });

  it('keeps a window whose title bar shows even when it hangs below the work area', () => {
    expect(resolveBounds(saved({ y: 1000, height: 700 }), [primary], primary)).toMatchObject({ x: 100, y: 1000 });
  });

  it('never goes below the minimum, nor beyond the work area (a monitor that got smaller)', () => {
    expect(resolveBounds(saved({ width: 200, height: 100 }), displays, primary)).toEqual({ x: 100, y: 80, width: MIN_WIDTH, height: MIN_HEIGHT });
    expect(resolveBounds(saved({ x: 0, y: 0, width: 5000, height: 4000 }), displays, primary)).toEqual({ x: 0, y: 0, width: 1920, height: 1040 });
  });

  it('uses the saved size, centred, when the file has no position', () => {
    expect(resolveBounds({ width: 700, height: 650, maximized: false }, displays, primary)).toEqual({ width: 700, height: 650 });
  });
});

/** A BrowserWindow with just what the tracker reads. */
function fakeWindow(overrides = {}) {
  const window = Object.assign(new EventEmitter(), {
    destroyed: false,
    maximized: false,
    fullScreen: false,
    minimized: false,
    position: [100, 80],
    size: [900, 700],
    isDestroyed() { return this.destroyed; },
    isMaximized() { return this.maximized; },
    isFullScreen() { return this.fullScreen; },
    isMinimized() { return this.minimized; },
    getPosition() { return this.position; },
    getContentSize() { return this.size; },
  }, overrides);
  return window;
}

describe('trackWindowState', () => {
  const timers = () => {
    const pending = [];
    return {
      pending,
      setTimer: (fn, delay) => { pending.push({ fn, delay }); return pending.length; },
      clearTimer: (id) => { if (id) pending[id - 1] = null; },
      run: () => pending.splice(0).forEach((timer) => timer?.fn()),
    };
  };

  it('writes after a pause, not on every event of a drag', () => {
    const window = fakeWindow();
    const save = vi.fn();
    const clock = timers();
    trackWindowState(window, 'file', { save, ...clock, delay: 500 });

    window.size = [901, 700];
    window.emit('resize');
    window.size = [905, 702];
    window.emit('resize');
    window.position = [110, 90];
    window.emit('move');
    expect(save).not.toHaveBeenCalled();
    expect(clock.pending.filter(Boolean)).toHaveLength(1);
    expect(clock.pending.filter(Boolean)[0].delay).toBe(500);

    clock.run();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('file', { x: 110, y: 90, width: 905, height: 702, maximized: false });
  });

  it('writes at once on maximise, restore and close', () => {
    const window = fakeWindow();
    const save = vi.fn();
    trackWindowState(window, 'file', { save, ...timers() });

    for (const event of ['maximize', 'unmaximize', 'close']) window.emit(event);

    expect(save).toHaveBeenCalledTimes(3);
  });

  it('remembers the normal geometry while maximised, so the window restores to where it was and comes back maximised', () => {
    const window = fakeWindow();
    const save = vi.fn();
    trackWindowState(window, 'file', { save, ...timers() });
    window.emit('close'); // normal 900 x 700 recorded

    Object.assign(window, { maximized: true, size: [1920, 1040], position: [0, 0] });
    window.emit('close');

    expect(save).toHaveBeenLastCalledWith('file', { x: 100, y: 80, width: 900, height: 700, maximized: true });
  });

  it('does not record a minimised or full-screen window as the normal one', () => {
    const window = fakeWindow();
    const save = vi.fn();
    trackWindowState(window, 'file', { save, ...timers() });
    window.emit('close');

    Object.assign(window, { minimized: true, position: [-32000, -32000], size: [160, 28] });
    window.emit('close');
    expect(save).toHaveBeenLastCalledWith('file', { x: 100, y: 80, width: 900, height: 700, maximized: false });

    Object.assign(window, { minimized: false, fullScreen: true, position: [0, 0], size: [1920, 1080] });
    window.emit('close');
    expect(save).toHaveBeenLastCalledWith('file', { x: 100, y: 80, width: 900, height: 700, maximized: false });
  });

  it('starts from the state it was opened with, so a window closed while maximised keeps the old normal size', () => {
    const window = fakeWindow({ maximized: true, size: [1920, 1040], position: [0, 0] });
    const save = vi.fn();
    trackWindowState(window, 'file', { save, ...timers(), initial: saved({ maximized: true }) });

    window.emit('close');

    expect(save).toHaveBeenCalledWith('file', { x: 100, y: 80, width: 900, height: 700, maximized: true });
  });

  it('writes nothing for a destroyed window, and nothing when there is no geometry yet', () => {
    const save = vi.fn();
    const gone = fakeWindow({ destroyed: true });
    trackWindowState(gone, 'file', { save, ...timers() }).flush();
    expect(save).not.toHaveBeenCalled();

    const maximizedAtStart = fakeWindow({ maximized: true });
    trackWindowState(maximizedAtStart, 'file', { save, ...timers() }).flush();
    expect(save).not.toHaveBeenCalled();
  });

  it('writes through the real file by default', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'yawar-state-'));
    try {
      const file = path.join(dir, 'window-state.json');
      trackWindowState(fakeWindow(), file).flush();
      expect(loadWindowState(file)).toEqual(saved());
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the minimum size', () => {
  it('is the narrowest phone layout of the web app and a window tall enough to use it', () => {
    expect([MIN_WIDTH, MIN_HEIGHT]).toEqual([360, 600]);
  });
});
