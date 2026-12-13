import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_STORAGE_KEY } from '../theme';
import { ThemeToggle } from './ThemeToggle';

const reset = () => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  vi.unstubAllGlobals();
};

beforeEach(reset);
afterEach(() => {
  cleanup();
  reset();
});

/** Simulates the theme of the operating system; the returned function changes it and tells the listeners. */
function systemTheme(dark: boolean) {
  const listeners = new Set<() => void>();
  const media = {
    matches: dark,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal('matchMedia', () => media);
  return (next: boolean) => {
    media.matches = next;
    listeners.forEach((listener) => listener());
  };
}

const toggle = () => screen.getByRole('button', { name: 'Tema oscuro' });

describe('ThemeToggle', () => {
  it('is a toggle button named "Tema oscuro" with a decorative icon', () => {
    render(<ThemeToggle />);

    expect(toggle().getAttribute('type')).toBe('button');
    expect(toggle().querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('starts off (light) when nothing is stored and the system is light', () => {
    systemTheme(false);
    render(<ThemeToggle />);

    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    expect(toggle().getAttribute('data-mode')).toBe('light');
    expect(toggle().getAttribute('title')).toBe('Cambiar a tema oscuro');
  });

  it('follows a dark system while nothing is stored, without storing anything', () => {
    systemTheme(true);
    render(<ThemeToggle />);

    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(toggle().getAttribute('title')).toBe('Cambiar a tema claro');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(window.localStorage.getItem('yawar.theme')).toBeNull();
  });

  it('follows a change of the system theme while nothing is stored', () => {
    const setSystemDark = systemTheme(false);
    render(<ThemeToggle />);

    act(() => setSystemDark(true));

    expect(toggle().getAttribute('aria-pressed')).toBe('true');
  });

  it('starts on the stored preference, whatever the system says', () => {
    const setSystemDark = systemTheme(false);
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    render(<ThemeToggle />);

    expect(toggle().getAttribute('aria-pressed')).toBe('true');

    act(() => setSystemDark(false));

    expect(toggle().getAttribute('aria-pressed')).toBe('true');
  });

  it('ignores an invalid stored value', () => {
    systemTheme(false);
    window.localStorage.setItem(THEME_STORAGE_KEY, 'neon');
    render(<ThemeToggle />);

    expect(toggle().getAttribute('aria-pressed')).toBe('false');
  });

  it('a click switches to dark: sets data-theme and stores yawar.theme', () => {
    systemTheme(false);
    render(<ThemeToggle />);

    fireEvent.click(toggle());

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(window.localStorage.getItem('yawar.theme')).toBe('dark');
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(toggle().getAttribute('data-mode')).toBe('dark');
  });

  it('a second click switches back to light', () => {
    systemTheme(false);
    render(<ThemeToggle />);

    fireEvent.click(toggle());
    fireEvent.click(toggle());

    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(window.localStorage.getItem('yawar.theme')).toBe('light');
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
  });

  it('on a dark system the first click forces light', () => {
    systemTheme(true);
    render(<ThemeToggle />);

    fireEvent.click(toggle());

    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(window.localStorage.getItem('yawar.theme')).toBe('light');
  });

  it('works where matchMedia does not exist', () => {
    vi.stubGlobal('matchMedia', undefined);
    render(<ThemeToggle />);

    expect(toggle().getAttribute('aria-pressed')).toBe('false');
  });

  it('gives each instance its own mask', () => {
    const { container } = render(
      <>
        <ThemeToggle />
        <ThemeToggle />
      </>,
    );

    const ids = Array.from(container.querySelectorAll('mask')).map((mask) => mask.id);
    expect(new Set(ids).size).toBe(2);
    container.querySelectorAll('.ui-theme-toggle__sun').forEach((sun, index) => {
      expect(sun.getAttribute('mask')).toBe(`url(#${ids[index]})`);
    });
  });

  it('keeps an extra className', () => {
    const { container } = render(<ThemeToggle className="header-theme" />);

    const root = container.firstElementChild as HTMLElement;
    expect(root.classList.contains('ui-theme-toggle')).toBe(true);
    expect(root.classList.contains('header-theme')).toBe(true);
  });
});
