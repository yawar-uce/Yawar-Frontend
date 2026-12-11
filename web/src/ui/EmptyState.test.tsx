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

  it('merges a custom className', () => {
    const { container } = render(<EmptyState title="Vacío" className="extra" />);

    expect((container.firstChild as HTMLElement).className).toBe('ui-state ui-empty extra');
  });
});
