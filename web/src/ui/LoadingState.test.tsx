import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { LoadingState, Skeleton } from './LoadingState';

afterEach(cleanup);

describe('LoadingState', () => {
  it('is a status region with the default label', () => {
    render(<LoadingState />);

    expect(screen.getByRole('status').textContent).toBe('Cargando…');
  });

  it('shows a custom label and className', () => {
    render(<LoadingState label="Buscando donantes" className="extra" />);

    const status = screen.getByRole('status');
    expect(status.textContent).toBe('Buscando donantes');
    expect(status.className).toBe('ui-state ui-loading extra');
  });

  it('hides the spinner from assistive technology', () => {
    const { container } = render(<LoadingState />);

    expect(container.querySelector('.ui-loading__spinner')?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('Skeleton', () => {
  it('is aria-hidden and has no size by default', () => {
    const { container } = render(<Skeleton />);
    const el = container.firstChild as HTMLElement;

    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.className).toBe('ui-skeleton');
    expect(el.style.width).toBe('');
    expect(el.style.height).toBe('');
  });

  it('applies width, height and className', () => {
    const { container } = render(<Skeleton width="60%" height="8rem" className="extra" />);
    const el = container.firstChild as HTMLElement;

    expect(el.style.width).toBe('60%');
    expect(el.style.height).toBe('8rem');
    expect(el.className).toBe('ui-skeleton extra');
  });
});
