import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RouteErrorBoundary } from './RouteErrorBoundary';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Boom(): never {
  throw new Error('chunk failed');
}

describe('RouteErrorBoundary', () => {
  it('renders its children when nothing fails', () => {
    render(
      <RouteErrorBoundary>
        <p>Contenido</p>
      </RouteErrorBoundary>,
    );

    expect(screen.getByText('Contenido')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows an error state with a retry that calls onRetry when a child throws', () => {
    // React logs the expected error; keep the test output clean.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onRetry = vi.fn();

    render(
      <RouteErrorBoundary onRetry={onRetry}>
        <Boom />
      </RouteErrorBoundary>,
    );

    expect(screen.getByRole('alert').textContent).toContain('No pudimos cargar esta página');
    expect(screen.getByRole('heading', { level: 2 })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
