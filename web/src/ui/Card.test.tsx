import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Card } from './Card';

afterEach(cleanup);

describe('Card', () => {
  it('renders the heading at level 2 by default', () => {
    render(<Card heading="Mis datos">cuerpo</Card>);

    expect(screen.getByRole('heading', { level: 2, name: 'Mis datos' })).toBeDefined();
  });

  it.each([3, 4, 5, 6] as const)('renders the heading at level %i', (level) => {
    render(
      <Card heading="Título" headingLevel={level}>
        x
      </Card>,
    );

    expect(screen.getByRole('heading', { level, name: 'Título' })).toBeDefined();
  });

  it('labels a section by its heading', () => {
    render(
      <Card as="section" heading="Próxima cita">
        x
      </Card>,
    );

    expect(screen.getByRole('region', { name: 'Próxima cita' })).toBeDefined();
  });

  it('labels an article by its heading', () => {
    render(
      <Card as="article" heading="Campaña">
        x
      </Card>,
    );

    expect(screen.getByRole('article', { name: 'Campaña' })).toBeDefined();
  });

  it('sets extra attributes on the heading and keeps its id and class', () => {
    render(
      <>
        <p id="d1">uno</p>
        <Card as="article" heading="Tarea" headingProps={{ 'aria-describedby': 'd1', lang: 'es' }}>
          x
        </Card>
      </>,
    );

    const heading = screen.getByRole('heading', { level: 2, name: 'Tarea' });
    expect(heading.getAttribute('aria-describedby')).toBe('d1');
    expect(heading.getAttribute('lang')).toBe('es');
    expect(heading.classList.contains('ui-card__heading')).toBe(true);
    expect(screen.getByRole('article', { name: 'Tarea' }).getAttribute('aria-labelledby')).toBe(heading.id);
  });

  it('does not label a plain div', () => {
    const { container } = render(<Card heading="Sin etiqueta">x</Card>);

    const root = container.firstElementChild as HTMLElement;
    expect(root.tagName).toBe('DIV');
    expect(root.hasAttribute('aria-labelledby')).toBe(false);
  });

  it('does not label a section without heading', () => {
    const { container } = render(<Card as="section">x</Card>);

    expect((container.firstElementChild as HTMLElement).hasAttribute('aria-labelledby')).toBe(false);
  });

  it('renders body, footer and extra class', () => {
    const { container } = render(
      <Card heading="H" footer={<button type="button">Acción</button>} className="wide">
        contenido
      </Card>,
    );

    const root = container.firstElementChild as HTMLElement;
    expect(root.classList.contains('ui-card')).toBe(true);
    expect(root.classList.contains('wide')).toBe(true);
    expect(screen.getByText('contenido')).toBeDefined();
    const footer = container.querySelector('.ui-card__footer') as HTMLElement;
    expect(footer.contains(screen.getByRole('button', { name: 'Acción' }))).toBe(true);
  });

  it('omits body and footer when empty', () => {
    const { container } = render(<Card heading="Solo título" />);

    expect(container.querySelector('.ui-card__body')).toBeNull();
    expect(container.querySelector('.ui-card__footer')).toBeNull();
  });
});
