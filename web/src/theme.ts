export type ThemePreference = 'light' | 'dark' | 'system';

export const THEME_STORAGE_KEY = 'yawar.theme';

const isPreference = (value: unknown): value is ThemePreference =>
  value === 'light' || value === 'dark' || value === 'system';

/** Returns the stored theme choice; 'system' when unset, invalid or storage is unavailable. */
export function getThemePreference(): ThemePreference {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isPreference(value) ? value : 'system';
  } catch {
    return 'system';
  }
}

/** Applies the stored choice at startup; no-op for 'system' (the CSS follows the OS). */
export function applyStoredTheme(): void {
  const preference = getThemePreference();
  if (preference !== 'system') {
    document.documentElement.setAttribute('data-theme', preference);
  }
}

/** Applies the choice to <html data-theme> and persists it (only the choice, no personal data). */
export function setThemePreference(preference: ThemePreference): void {
  const root = document.documentElement;
  if (preference === 'system') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', preference);
  }
  try {
    if (preference === 'system') {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      window.localStorage.setItem(THEME_STORAGE_KEY, preference);
    }
  } catch {
    // Storage may be blocked (private mode, policies); the choice still applies for this session.
  }
}
