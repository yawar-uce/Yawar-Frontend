/**
 * Shows a window that was created hidden, once its first page is painted (so it never opens as a blank white frame),
 * maximised if it was maximised when it was last closed. If the first paint never comes (a page that cannot load), it is
 * shown after `fallbackMs` anyway: a window that stays invisible is worse than a plain one. Shows it only once.
 */
export function showWhenReady(window, maximized, { fallbackMs = 5000, setTimer = setTimeout } = {}) {
  let shown = false;
  const show = () => {
    if (shown || window.isDestroyed()) return;
    shown = true;
    if (maximized) window.maximize(); // also shows it
    else window.show();
  };
  window.once('ready-to-show', show);
  setTimer(show, fallbackMs)?.unref?.();
  return show;
}
