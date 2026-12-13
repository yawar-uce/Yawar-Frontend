// The part of the app that lives in the shell, not in the web app (YAW-251). scripts/build.mjs copies this folder to
// /_shell/ in the bundle and adds this file to index.html and error.html; the web app does not import it and does not know the
// shell is there. Outside the Android app (no native bridge) it does nothing. The bridge object `window.Capacitor` is injected
// by Capacitor before the page scripts run. That bridge has NO `registerPlugin` (it belongs to the bundled @capacitor/core, which
// the shell does not load): the plugins the native side registered are in `Capacitor.Plugins`, by name. Calling `registerPlugin`
// here threw on a device and took the whole shell down with it.
import { watchTheme } from './appTheme.js';
import { handleBack } from './backButton.js';
import { createOfflineOverlay } from './offlineOverlay.js';

const capacitor = window.Capacitor;

if (capacitor?.isNativePlatform?.()) {
  const appTheme = capacitor.Plugins.AppTheme;
  watchTheme({
    root: document.documentElement,
    storage: window.localStorage,
    notify: (preference) => {
      // A failed call only leaves the bars in the theme of the phone; there is nothing to tell the donor.
      appTheme.set({ preference }).catch(() => {});
    },
  });

  // error.html is itself the offline screen (see errorPage.js), so only the pages of the app get the overlay.
  const offline = document.querySelector('[data-offline-page]') ? null : createOfflineOverlay({ window, document });

  const app = capacitor.Plugins.App;
  app.addListener('backButton', ({ canGoBack }) => {
    handleBack({
      canGoBack,
      document,
      location: window.location,
      history: window.history,
      minimize: () => app.minimizeApp(),
      offlineScreen: () => offline?.isShowing() ?? false,
    });
  });
}
