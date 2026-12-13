// The theme of the app, told to the native side (YAW-251). The web app lets the donor choose light, dark or the system theme
// (web/src/theme.ts): the choice can differ from the theme of the phone. The strips under the status bar and the navigation
// bar, and the colour of their icons, are native, so the app tells the shell what the donor chose and the shell paints them
// in that theme. Nothing here depends on the web app's code: it reads the same storage key and the attribute it sets.

/** The key of the choice in localStorage; web/src/theme.ts uses the same one and a test of this package checks it. */
export const THEME_STORAGE_KEY = 'yawar.theme';
export const PREFERENCES = ['light', 'dark', 'system'];

/** A valid choice, or `system` for anything else (nothing stored, a value from an older version, a null attribute). */
export const normalizePreference = (value) => (PREFERENCES.includes(value) ? value : 'system');

/** The stored choice; `system` when storage is empty or blocked. */
export function readPreference(storage) {
  try {
    return normalizePreference(storage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

/**
 * Calls `notify(preference)` with the stored choice and again whenever the web app changes `data-theme` on the root element
 * (it removes the attribute for `system`). A choice that did not change is not repeated. Returns a function that stops it.
 */
export function watchTheme({ root, storage, notify }) {
  let last;
  const push = (preference) => {
    if (preference === last) return;
    last = preference;
    notify(preference);
  };
  push(readPreference(storage));
  const observer = new MutationObserver(() => push(normalizePreference(root.getAttribute('data-theme'))));
  observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}
