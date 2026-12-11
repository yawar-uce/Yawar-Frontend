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
});
