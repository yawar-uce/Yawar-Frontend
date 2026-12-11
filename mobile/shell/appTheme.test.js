// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizePreference, readPreference, THEME_STORAGE_KEY, watchTheme } from './appTheme.js';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  localStorage.clear();
});

describe('the theme choice', () => {
  it('uses the storage key of the web app', () => {
    const source = readFileSync(path.join(import.meta.dirname, '..', '..', 'web', 'src', 'theme.ts'), 'utf8');

    expect(source).toContain(`THEME_STORAGE_KEY = '${THEME_STORAGE_KEY}'`);
  });

  it('is light, dark or system, and system for anything else', () => {
    expect(['light', 'dark', 'system'].map(normalizePreference)).toEqual(['light', 'dark', 'system']);
    expect([null, undefined, '', 'sepia', 42].map(normalizePreference)).toEqual(Array(5).fill('system'));
  });

  it('is read from storage, and is system when storage fails', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    expect(readPreference(localStorage)).toBe('dark');
    expect(readPreference({ getItem: () => { throw new Error('blocked'); } })).toBe('system');
  });
});

describe('watching the theme', () => {
  it('tells the stored choice first, then every change of data-theme, and system when the attribute goes away', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    const notify = vi.fn();
    const stop = watchTheme({ root: document.documentElement, storage: localStorage, notify });

    document.documentElement.setAttribute('data-theme', 'dark');
    await settle();
    document.documentElement.removeAttribute('data-theme');
    await settle();

    expect(notify.mock.calls.map(([preference]) => preference)).toEqual(['light', 'dark', 'system']);
    stop();
  });

  it('does not repeat a choice that did not change, and stops when asked', async () => {
    const notify = vi.fn();
    const stop = watchTheme({ root: document.documentElement, storage: localStorage, notify });

    document.documentElement.setAttribute('data-theme', 'dark');
    await settle();
    document.documentElement.setAttribute('data-theme', 'dark');
    document.documentElement.setAttribute('data-theme', 'dark');
    await settle();
    stop();
    document.documentElement.setAttribute('data-theme', 'light');
    await settle();

    expect(notify.mock.calls.map(([preference]) => preference)).toEqual(['system', 'dark']);
  });
});
