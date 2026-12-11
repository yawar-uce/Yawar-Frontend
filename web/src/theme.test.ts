// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyStoredTheme, getThemePreference, setThemePreference, THEME_COLORS, THEME_STORAGE_KEY } from './theme';

const root = () => document.documentElement;

const metas = () => Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'));

beforeEach(() => {
  window.localStorage.clear();
  root().removeAttribute('data-theme');
  document.head.innerHTML = `
    <meta name="theme-color" content="${THEME_COLORS.light}" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="${THEME_COLORS.dark}" media="(prefers-color-scheme: dark)" />`;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('applyStoredTheme', () => {
  it('applies a stored dark preference', () => {
    window.localStorage.setItem('yawar.theme', 'dark');
    applyStoredTheme();
    expect(root().getAttribute('data-theme')).toBe('dark');
  });

  it('sets no attribute when nothing is stored', () => {
    applyStoredTheme();
    expect(root().hasAttribute('data-theme')).toBe(false);
  });

  it('does not crash when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => applyStoredTheme()).not.toThrow();
    expect(root().hasAttribute('data-theme')).toBe(false);
  });
});

describe('theme preference', () => {
  it('uses the key yawar.theme', () => {
    expect(THEME_STORAGE_KEY).toBe('yawar.theme');
  });

  it('defaults to system when nothing is stored', () => {
    expect(getThemePreference()).toBe('system');
  });

  it.each(['light', 'dark'] as const)('sets data-theme and persists %s', (pref) => {
    setThemePreference(pref);
    expect(root().getAttribute('data-theme')).toBe(pref);
    expect(window.localStorage.getItem('yawar.theme')).toBe(pref);
    expect(window.localStorage.length).toBe(1);
    expect(getThemePreference()).toBe(pref);
  });

  it('system removes the attribute and the stored value', () => {
    setThemePreference('dark');
    setThemePreference('system');
    expect(root().hasAttribute('data-theme')).toBe(false);
    expect(window.localStorage.getItem('yawar.theme')).toBeNull();
    expect(getThemePreference()).toBe('system');
  });

  it('ignores an invalid stored value', () => {
    window.localStorage.setItem('yawar.theme', 'purple');
    expect(getThemePreference()).toBe('system');
  });

  it('survives a localStorage that throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(getThemePreference()).toBe('system');
    expect(() => setThemePreference('dark')).not.toThrow();
    expect(root().getAttribute('data-theme')).toBe('dark');
    expect(() => setThemePreference('system')).not.toThrow();
    expect(root().hasAttribute('data-theme')).toBe(false);
  });
});

describe('theme-color meta', () => {
  it.each(['light', 'dark'] as const)('an explicit %s choice sets every theme-color meta', (pref) => {
    setThemePreference(pref);
    expect(metas().map((m) => m.content)).toEqual([THEME_COLORS[pref], THEME_COLORS[pref]]);
  });

  it('system restores the media-based defaults', () => {
    setThemePreference('dark');
    setThemePreference('system');
    expect(metas().map((m) => m.content)).toEqual([THEME_COLORS.light, THEME_COLORS.dark]);
  });

  it('applies the stored choice at startup', () => {
    window.localStorage.setItem('yawar.theme', 'dark');
    applyStoredTheme();
    expect(metas().map((m) => m.content)).toEqual([THEME_COLORS.dark, THEME_COLORS.dark]);
  });

  it('leaves the defaults when nothing is stored', () => {
    applyStoredTheme();
    expect(metas().map((m) => m.content)).toEqual([THEME_COLORS.light, THEME_COLORS.dark]);
  });

  it('does not fail without theme-color metas', () => {
    document.head.innerHTML = '';
    expect(() => setThemePreference('dark')).not.toThrow();
  });
});
