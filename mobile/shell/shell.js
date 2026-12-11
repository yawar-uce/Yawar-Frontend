// The part of the app that lives in the shell, not in the web app (YAW-251). scripts/build.mjs copies this folder to
// /_shell/ in the bundle and adds this file to index.html; the web app does not import it and does not know the shell is
// there. Outside the Android app (no native bridge) it does nothing. The bridge object `window.Capacitor` is injected by
// Capacitor before the page scripts run, and `registerPlugin` gives a plugin by the name the native side registered.
import { watchTheme } from './appTheme.js';

const capacitor = window.Capacitor;

if (capacitor?.isNativePlatform?.()) {
  const appTheme = capacitor.registerPlugin('AppTheme');
  watchTheme({
    root: document.documentElement,
    storage: window.localStorage,
    notify: (preference) => {
      // A failed call only leaves the bars in the theme of the phone; there is nothing to tell the donor.
      appTheme.set({ preference }).catch(() => {});
    },
  });
}
