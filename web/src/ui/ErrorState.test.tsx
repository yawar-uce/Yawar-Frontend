import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorState } from './ErrorState';

afterEach(cleanup);

describe('ErrorState', () => {
  it('is an alert with the default title', () => {
    render(<ErrorState />);

    expect(screen.getByRole('alert').textContent).toBe('No pudimos cargar la información');
  });

  it('shows a custom title, detail and className', () => {
    render(<ErrorState title="Falló" detail="Intenta de nuevo más tarde" className="extra" />);

    const alert = screen.getByRole('alert');
    expect(alert.className).toBe('ui-state ui-error extra');
    expect(screen.getByText('Falló')).toBeDefined();
    expect(screen.getByText('Intenta de nuevo más tarde').className).toBe('ui-state__detail');
  });

  it('shows a decorative icon that does not change the accessible text', () => {
    const { container } = render(<ErrorState />);

    expect(container.querySelector('.ui-state__icon')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('No pudimos cargar la informaci\u00f3n');
  });

  it('has no retry button without onRetry', () => {
    render(<ErrorState />);

    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });

  it('calls onRetry from the "Reintentar" button', () => {
    const onRetry = vi.fn();
    render(<ErrorState onRetry={onRetry} />);

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders the title as a paragraph by default', () => {
    const { container } = render(<ErrorState />);

    expect(screen.queryByRole('heading')).toBeNull();
    expect(container.querySelector('p.ui-state__title')).not.toBeNull();
  });

  it.each([2, 3, 4] as const)('renders the title as an h%i when headingLevel is set', (level) => {
    render(<ErrorState title="Falló" headingLevel={level} />);

    const heading = screen.getByRole('heading', { level, name: 'Falló' });
    expect(heading.tagName).toBe(`H${level}`);
    expect(heading.className).toBe('ui-state__title');
    expect(screen.getByRole('alert')).toBeDefined();
  });
});
