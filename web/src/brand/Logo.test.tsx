import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Isotype } from './Isotype';
import { Logo } from './Logo';

afterEach(cleanup);

describe('Isotype', () => {
  it('is decorative (aria-hidden, no role) without a title', () => {
    const { container } = render(<Isotype />);

    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('role')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('is an image named by its title when given', () => {
    render(<Isotype title="Yawar" />);

    const image = screen.getByRole('img', { name: 'Yawar' });
    expect(image.getAttribute('aria-hidden')).toBeNull();
  });

  it('treats an empty title as decorative', () => {
    const { container } = render(<Isotype title="" />);

    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('uses 24 px by default and honours size', () => {
    const { container, rerender } = render(<Isotype />);
    const svg = () => container.querySelector('svg')!;
    expect(svg().getAttribute('width')).toBe('24');

    rerender(<Isotype size={512} />);

    expect(svg().getAttribute('width')).toBe('512');
    expect(svg().getAttribute('height')).toBe('512');
  });

  it('is drawn with currentColor so it follows the theme', () => {
    const { container } = render(<Isotype />);

    expect(container.querySelector('path[mask]')?.getAttribute('fill')).toBe('currentColor');
  });

  it('gives every instance its own mask id', () => {
    const { container } = render(
      <>
        <Isotype />
        <Isotype />
      </>,
    );

    const ids = Array.from(container.querySelectorAll('mask')).map((mask) => mask.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) {
      expect(id).toMatch(/^[A-Za-z][\w-]*$/);
      expect(container.querySelector(`[mask="url(#${id})"]`)).not.toBeNull();
    }
  });
});

describe('Logo', () => {
  it('renders the wordmark as text and a decorative isotype', () => {
    const { container } = render(<Logo />);

    expect(screen.getByText('Yawar')).toBeTruthy();
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it.each(['sm', 'md', 'lg'] as const)('applies the %s size class and a matching mark', (size) => {
    const { container } = render(<Logo size={size} />);

    expect(container.querySelector('.ui-logo')?.classList.contains(`ui-logo--${size}`)).toBe(true);
    expect(container.querySelector('svg')?.getAttribute('width')).toBe({ sm: '20', md: '28', lg: '48' }[size]);
  });

  it('is md by default and accepts an extra class', () => {
    const { container } = render(<Logo className="extra" />);

    const logo = container.querySelector('.ui-logo')!;
    expect(logo.classList.contains('ui-logo--md')).toBe(true);
    expect(logo.classList.contains('extra')).toBe(true);
  });
});
