import { cleanup, render, screen } from '@testing-library/react';
import { CalendarDays } from 'lucide-react';
import { afterEach, describe, expect, it } from 'vitest';
import { Icon } from './Icon';

afterEach(cleanup);

describe('Icon', () => {
  it('is decorative by default: aria-hidden and no role', () => {
    const { container } = render(<Icon icon={CalendarDays} />);

    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('role')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('treats an empty label as decorative', () => {
    const { container } = render(<Icon icon={CalendarDays} label="" />);

    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('role')).toBeNull();
    expect(svg.hasAttribute('aria-label')).toBe(false);
  });

  it('becomes an image named by its label', () => {
    render(<Icon icon={CalendarDays} label="Calendario" />);

    const image = screen.getByRole('img', { name: 'Calendario' });
    expect(image.getAttribute('aria-hidden')).toBeNull();
  });

  it('is 20 px by default and accepts 16 and 24', () => {
    const { container, rerender } = render(<Icon icon={CalendarDays} />);
    const svg = () => container.querySelector('svg')!;
    expect(svg().getAttribute('width')).toBe('20');
    expect(svg().getAttribute('height')).toBe('20');

    rerender(<Icon icon={CalendarDays} size={16} />);
    expect(svg().getAttribute('width')).toBe('16');

    rerender(<Icon icon={CalendarDays} size={24} />);
    expect(svg().getAttribute('height')).toBe('24');
  });

  it('uses one stroke width and the parent colour', () => {
    const { container } = render(<Icon icon={CalendarDays} />);

    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('stroke-width')).toBe('2');
    expect(svg.getAttribute('stroke')).toBe('currentColor');
  });

  it('keeps the ui-icon class and adds an extra one', () => {
    const { container } = render(<Icon icon={CalendarDays} className="extra" />);

    const svg = container.querySelector('svg')!;
    expect(svg.classList.contains('ui-icon')).toBe(true);
    expect(svg.classList.contains('extra')).toBe(true);
  });
});
