import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { THEME_STORAGE_KEY } from '../theme';
import { ThemeToggle } from './ThemeToggle';

const reset = () => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
};

beforeEach(reset);
afterEach(() => {
  cleanup();
  reset();
});

const select = () => screen.getByLabelText('Tema') as HTMLSelectElement;

describe('ThemeToggle', () => {
  it('is a select labelled "Tema" with the options Claro, Oscuro and Sistema', () => {
    render(<ThemeToggle />);

    expect(select().tagName).toBe('SELECT');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Claro',
      'Oscuro',
      'Sistema',
    ]);
  });

  it('starts on Sistema when nothing is stored', () => {
    render(<ThemeToggle />);

    expect(select().value).toBe('system');
  });

  it('starts on the stored preference', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    render(<ThemeToggle />);

    expect(select().value).toBe('dark');
    expect((screen.getByRole('option', { name: 'Oscuro' }) as HTMLOptionElement).selected).toBe(true);
  });

  it('ignores an invalid stored value', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'neon');
    render(<ThemeToggle />);

    expect(select().value).toBe('system');
  });

  it('choosing Oscuro sets data-theme and stores yawar.theme', () => {
    render(<ThemeToggle />);

    fireEvent.change(select(), { target: { value: 'dark' } });

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(window.localStorage.getItem('yawar.theme')).toBe('dark');
    expect(select().value).toBe('dark');
  });

  it('choosing Claro sets data-theme=light', () => {
    render(<ThemeToggle />);

    fireEvent.change(select(), { target: { value: 'light' } });

    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(window.localStorage.getItem('yawar.theme')).toBe('light');
  });

  it('choosing Sistema clears the attribute and the stored value', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    document.documentElement.setAttribute('data-theme', 'dark');
    render(<ThemeToggle />);

    fireEvent.change(select(), { target: { value: 'system' } });

    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(window.localStorage.getItem('yawar.theme')).toBeNull();
    expect(select().value).toBe('system');
  });

  it('keeps an extra className', () => {
    const { container } = render(<ThemeToggle className="header-theme" />);

    const root = container.firstElementChild as HTMLElement;
    expect(root.classList.contains('ui-theme-toggle')).toBe(true);
    expect(root.classList.contains('header-theme')).toBe(true);
  });
});
