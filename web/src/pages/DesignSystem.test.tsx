import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { DesignSystem } from './DesignSystem';

afterEach(() => {
  cleanup();
  document.body.className = '';
});

function renderPage() {
  return render(
    <MemoryRouter>
      <DesignSystem />
    </MemoryRouter>,
  );
}

describe('DesignSystem', () => {
  it('shows the title and every section in heading order', () => {
    renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Sistema de diseño' })).toBeDefined();
    const sections = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    expect(sections).toEqual([
      'Marca e íconos',
      'Colores',
      'Tipografía',
      'Botones',
      'Campos de formulario',
      'Tarjetas',
      'Avisos',
      'Tablas',
      'Diálogo',
      'Estados',
    ]);
  });

  it('labels every button variant and size in Spanish with its token', () => {
    renderPage();

    for (const [label, size, token] of [
      ['Principal', 'mediano', 'primary'],
      ['Secundario', 'mediano', 'secondary'],
      ['Fantasma', 'grande', 'ghost'],
      ['Peligro', 'grande', 'danger'],
    ] as const) {
      const button = screen.getByRole('button', { name: `${label} ${size} ${token}` });
      expect(button.querySelector('code')?.textContent).toBe(token);
    }
    expect(screen.queryByText(/primary md/)).toBeNull();
  });

  it('shows the isotype at three sizes, the logo at three sizes and the icons in use', () => {
    renderPage();
    const brand = within(screen.getByRole('region', { name: 'Marca e íconos' }));

    for (const size of ['16 px', '48 px', '128 px', 'Sobre acento', 'Tamaño sm', 'Tamaño md', 'Tamaño lg']) {
      expect(brand.getByText(size)).toBeDefined();
    }
    expect(brand.getAllByText('Yawar')).toHaveLength(3);
    for (const name of ['Info', 'CircleCheck', 'TriangleAlert', 'CircleX', 'X', 'CircleAlert', 'Inbox']) {
      expect(brand.getByText(name, { selector: 'code' })).toBeDefined();
    }
    expect(brand.getByText(/Espacio libre/)).toBeDefined();
  });

  it('renders the colour swatches from tokens', () => {
    renderPage();

    expect(screen.getByText('--accent')).toBeDefined();
    expect(screen.getByText('Acción principal')).toBeDefined();
  });

  it('opens and closes the dialog', () => {
    renderPage();
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Abrir diálogo' }));
    const dialog = screen.getByRole('dialog', { name: 'Diálogo de ejemplo' });
    expect(dialog).toBeDefined();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows a button with a Lucide icon that is a decorative stroke glyph', () => {
    renderPage();

    const svg = screen.getByRole('button', { name: 'Con ícono' }).querySelector('svg')!;
    expect(svg.classList.contains('ui-icon')).toBe(true);
    expect(svg.getAttribute('fill')).toBe('none');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
  });

  it('removes the dismissible alert when it is closed', () => {
    renderPage();
    expect(screen.getByText('Aviso descartable')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar aviso' }));

    expect(screen.queryByText('Aviso descartable')).toBeNull();
  });

  it('counts the retries of the error state', () => {
    renderPage();
    expect(screen.getByText('Intenta de nuevo en unos segundos.')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(screen.getByText('Reintentos: 2')).toBeDefined();
  });

  it('asks search engines not to index it while mounted', () => {
    const { unmount } = renderPage();
    expect(document.head.querySelector('meta[name="robots"][content="noindex"]')).not.toBeNull();

    unmount();

    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
  });
});
