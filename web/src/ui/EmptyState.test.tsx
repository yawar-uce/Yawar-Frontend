import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EmptyState } from './EmptyState';

afterEach(cleanup);

describe('EmptyState', () => {
  it('renders only the title by default', () => {
    const { container } = render(<EmptyState title="Sin citas" />);

    expect(screen.getByText('Sin citas').className).toBe('ui-state__title');
    expect(container.querySelector('.ui-state__detail')).toBeNull();
    expect(container.querySelector('.ui-state__action')).toBeNull();
    expect(container.querySelector('.ui-state__illustration')).toBeNull();
  });

  it('renders description and action', () => {
    render(<EmptyState title="Sin citas" description="Agenda tu primera donación" action={<button type="button">Agendar</button>} />);

    expect(screen.getByText('Agenda tu primera donación').className).toBe('ui-state__detail');
    expect(screen.getByRole('button', { name: 'Agendar' })).toBeDefined();
  });

  it('hides the illustration from assistive technology', () => {
    const { container } = render(<EmptyState title="Vacío" illustration={<svg data-testid="art" />} />);

    const wrapper = container.querySelector('.ui-state__illustration');
    expect(wrapper?.getAttribute('aria-hidden')).toBe('true');
    expect(wrapper?.contains(screen.getByTestId('art'))).toBe(true);
  });

  it('shows a decorative icon unless an illustration is given', () => {
    const plain = render(<EmptyState title="Vacio" />);
    expect(plain.container.querySelector('.ui-state__icon')?.getAttribute('aria-hidden')).toBe('true');
    cleanup();

    const art = render(<EmptyState title="Vacio" illustration={<svg />} />);
    expect(art.container.querySelector('.ui-state__icon')).toBeNull();
  });

  it('merges a custom className', () => {
    const { container } = render(<EmptyState title="Vacío" className="extra" />);

    expect((container.firstChild as HTMLElement).className).toBe('ui-state ui-empty extra');
  });

  it('renders the title as a paragraph by default', () => {
    const { container } = render(<EmptyState title="Vacío" />);

    expect(screen.queryByRole('heading')).toBeNull();
    expect(container.querySelector('p.ui-state__title')).not.toBeNull();
  });

  it.each([2, 3, 4] as const)('renders the title as an h%i when headingLevel is set', (level) => {
    render(<EmptyState title="Sin citas" headingLevel={level} />);

    const heading = screen.getByRole('heading', { level, name: 'Sin citas' });
    expect(heading.tagName).toBe(`H${level}`);
    expect(heading.className).toBe('ui-state__title');
  });
});
