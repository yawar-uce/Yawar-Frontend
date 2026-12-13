export type ThemePreference = 'light' | 'dark' | 'system';

export const THEME_STORAGE_KEY = 'yawar.theme';

/**
 * Browser chrome colours: the --surface token of each theme (the header colour). Keep in sync with tokens.css and the
 * theme-color metas of index.html; a test guards both.
 */
export const THEME_COLORS = { light: '#ffffff', dark: '#1d1828' } as const;

/**
 * Keeps <meta name="theme-color"> in line with the choice. index.html ships two media-based metas (light, dark) that
 * follow the OS; an explicit choice overrides both, 'system' restores the media-based defaults.
 */
function syncThemeColor(preference: ThemePreference): void {
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  metas.forEach((meta) => {
    if (preference !== 'system') {
      meta.content = THEME_COLORS[preference];
    } else {
      meta.content = (meta.getAttribute('media') ?? '').includes('dark') ? THEME_COLORS.dark : THEME_COLORS.light;
    }
  });
}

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

/** Applies the stored choice at startup; no-op for 'system' (the CSS and the media-based metas follow the OS). */
export function applyStoredTheme(): void {
  const preference = getThemePreference();
  if (preference !== 'system') {
    document.documentElement.setAttribute('data-theme', preference);
    syncThemeColor(preference);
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
  syncThemeColor(preference);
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
