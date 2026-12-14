import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Where the window was and how big, kept between runs (YAW-250). The file holds the window geometry and nothing else: five
// numbers and flags, no account, no address, no page. It lives in the user data folder of the app, next to Electron's own
// files, and is read back defensively: a damaged, hand-edited or foreign file is ignored, and a window is never restored
// where no display shows it.

/** The window never gets smaller than this (the web app is laid out down to a 360 px phone width). */
export const MIN_WIDTH = 360;
export const MIN_HEIGHT = 600;
export const DEFAULT_WIDTH = 1100;
export const DEFAULT_HEIGHT = 800;
export const STATE_FILE = 'window-state.json';

/** A saved window counts as reachable when its title bar (40 px) shows at least 120 px of itself on a display. */
const TITLE_BAR = 40;
const REACHABLE_WIDTH = 120;
/** Anything beyond this is not a coordinate: the file was not written by the app. */
const LIMIT = 100_000;
/** The file is five small values; a larger one is not ours. */
const MAX_FILE_SIZE = 1024;

const isCoordinate = (value) => Number.isInteger(value) && Math.abs(value) <= LIMIT;
const isLength = (value) => Number.isInteger(value) && value > 0 && value <= LIMIT;
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/**
 * The geometry in `raw`, or null when it is not one. Keeps only `x`, `y`, `width`, `height` (the size of the content, in
 * px) and `maximized`; anything else is dropped. A missing or invalid position leaves the window to be centred.
 */
export function sanitize(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!isLength(raw.width) || !isLength(raw.height)) return null;
  const state = { width: raw.width, height: raw.height, maximized: raw.maximized === true };
  if (isCoordinate(raw.x) && isCoordinate(raw.y)) {
    state.x = raw.x;
    state.y = raw.y;
  }
  return state;
}

/** The state stored in `file`, or null when there is none or it cannot be trusted. Never throws. */
export function loadWindowState(file, read = readFileSync) {
  try {
    const text = read(file, 'utf8');
    if (text.length > MAX_FILE_SIZE) return null;
    return sanitize(JSON.parse(text));
  } catch {
    return null;
  }
}

/** The real file system: the default of `saveWindowState`, which the tests replace with a fake one. */
const REAL_FS = { mkdirSync, writeFileSync, renameSync };

/** Writes `state` (only its geometry) to `file` through a temporary file; returns whether it did. Never throws. */
export function saveWindowState(file, state, fs = REAL_FS) {
  const clean = sanitize(state);
  if (!clean) return false;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.tmp`;
    fs.writeFileSync(temporary, `${JSON.stringify(clean)}\n`, { mode: 0o600 });
    fs.renameSync(temporary, file);
    return true;
  } catch {
    return false;
  }
}

/** The first display whose work area shows the title bar of `rect` (at least 120 px of it), or undefined. */
function displayShowing(rect, displays) {
  const needed = Math.min(REACHABLE_WIDTH, rect.width);
  return displays.find(({ workArea: area }) => {
    const width = Math.min(rect.x + rect.width, area.x + area.width) - Math.max(rect.x, area.x);
    const height = Math.min(rect.y + TITLE_BAR, area.y + area.height) - Math.max(rect.y, area.y);
    return width >= needed && height >= TITLE_BAR;
  });
}

/**
 * The size and position to open the window with: the saved ones when a display still shows them, else a window of the saved
 * (or the default) size on the primary display, centred (no x and y). The size never goes below the minimum nor above the
 * work area it is on. `displays` and `primary` are Electron's `screen.getAllDisplays()` and `getPrimaryDisplay()`.
 */
export function resolveBounds(saved, displays, primary) {
  return place(saved, displays, primary).bounds;
}

/** The smallest height of a window on `area`: 600 px, or the whole work area when that is shorter (a small or scaled display). */
export const minHeightFor = (area) => Math.min(MIN_HEIGHT, area.height);

/**
 * The bounds (see `resolveBounds`) and the work area the window opens on. The height never goes below `minHeightFor(area)`,
 * so a window never opens taller than the display that shows it.
 */
function place(saved, displays, primary) {
  const fit = (width, height, area) => ({
    area,
    size: {
      width: clamp(width, MIN_WIDTH, Math.max(MIN_WIDTH, area.width)),
      height: clamp(height, minHeightFor(area), Math.max(minHeightFor(area), area.height)),
    },
  });
  if (!saved) {
    const { area, size } = fit(DEFAULT_WIDTH, DEFAULT_HEIGHT, primary.workArea);
    return { area, bounds: size };
  }
  if (saved.x !== undefined) {
    const rect = { x: saved.x, y: saved.y, width: Math.max(saved.width, MIN_WIDTH), height: Math.max(saved.height, MIN_HEIGHT) };
    const display = displayShowing(rect, displays);
    if (display) {
      const { area, size } = fit(saved.width, saved.height, display.workArea);
      return { area, bounds: { x: saved.x, y: saved.y, ...size } };
    }
  }
  const { area, size } = fit(saved.width, saved.height, primary.workArea);
  return { area, bounds: size };
}

/** What `new BrowserWindow` takes for the geometry: the bounds plus the minimum size that fits the display it opens on. */
export function windowGeometry(saved, displays, primary) {
  const { area, bounds } = place(saved, displays, primary);
  return { ...bounds, minWidth: MIN_WIDTH, minHeight: minHeightFor(area) };
}

/**
 * Keeps the file up to date while the user moves, resizes, maximises or closes `window`. Moving and resizing are written
 * after a short pause (a drag fires many events); maximising, restoring and closing at once. The size kept is the one of
 * the normal (not maximised, minimised or full-screen) window, so a maximised window comes back maximised AND restores to
 * where it was. Returns `{ flush }` to write the current state now.
 */
export function trackWindowState(window, file, { initial, delay = 500, save = saveWindowState, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let normal = initial && { x: initial.x, y: initial.y, width: initial.width, height: initial.height };
  let maximized = initial?.maximized === true;
  let timer;

  const flush = () => {
    clearTimer(timer);
    timer = undefined;
    if (window.isDestroyed()) return;
    maximized = window.isMaximized();
    if (!maximized && !window.isFullScreen() && !window.isMinimized()) {
      const [x, y] = window.getPosition();
      const [width, height] = window.getContentSize();
      normal = { x, y, width, height };
    }
    if (normal) save(file, { ...normal, maximized });
  };
  const later = () => {
    clearTimer(timer);
    timer = setTimer(flush, delay);
  };

  window.on('resize', later);
  window.on('move', later);
  for (const event of ['maximize', 'unmaximize', 'close']) window.on(event, flush);
  return { flush };
}
