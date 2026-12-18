import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Alert } from './Alert';

afterEach(cleanup);

describe('Alert', () => {
  it.each(['danger', 'warning'] as const)('announces %s assertively with role alert', (tone) => {
    render(<Alert tone={tone}>Mensaje</Alert>);

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Mensaje');
    expect(alert.classList.contains(`ui-alert--${tone}`)).toBe(true);
  });

  it.each(['info', 'success'] as const)('announces %s politely with role status', (tone) => {
    render(<Alert tone={tone}>Mensaje</Alert>);

    const status = screen.getByRole('status');
    expect(status.classList.contains(`ui-alert--${tone}`)).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is info (status) by default', () => {
    render(<Alert>Hola</Alert>);

    expect(screen.getByRole('status').classList.contains('ui-alert--info')).toBe(true);
  });

  it.each(['info', 'success', 'warning', 'danger'] as const)(
    'with live={false} a %s alert is a static notice: no role, still visible and styled',
    (tone) => {
      const { container } = render(
        <Alert tone={tone} live={false} title="Aviso">
          Mensaje
        </Alert>,
      );

      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByRole('status')).toBeNull();
      const root = container.firstElementChild as HTMLElement;
      expect(root.hasAttribute('role')).toBe(false);
      expect(root.classList.contains(`ui-alert--${tone}`)).toBe(true);
      expect(root.textContent).toContain('Mensaje');
    },
  );

  it('can take the focus when the screen asks for it (ref and tabIndex)', () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <Alert tone="danger" ref={ref} tabIndex={-1}>
        Falló
      </Alert>,
    );

    ref.current?.focus();

    expect(document.activeElement).toBe(screen.getByRole('alert'));
    expect(screen.getByRole('alert').getAttribute('tabindex')).toBe('-1');
  });

  it('is not focusable by default', () => {
    render(<Alert>x</Alert>);

    expect(screen.getByRole('status').hasAttribute('tabindex')).toBe(false);
  });

  it('keeps the dismiss button of a static alert', () => {
    render(
      <Alert live={false} onDismiss={() => {}}>
        x
      </Alert>,
    );

    expect(screen.getByRole('button', { name: 'Cerrar aviso' })).toBeDefined();
  });

  it('shows the title before the message', () => {
    render(<Alert title="Atención">Revisa tus datos</Alert>);

    const alert = screen.getByRole('status');
    expect(screen.getByText('Atención').classList.contains('ui-alert__title')).toBe(true);
    expect(alert.textContent).toBe('AtenciónRevisa tus datos');
  });

  it('hides the status glyph from assistive technology', () => {
    const { container } = render(<Alert tone="danger">x</Alert>);

    expect(container.querySelector('.ui-alert__icon')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('draws a stroke icon per tone and the four glyphs differ (WCAG 1.4.1)', () => {
    const tones = ['info', 'success', 'warning', 'danger'] as const;
    const { container } = render(
      <>
        {tones.map((tone) => (
          <Alert key={tone} tone={tone}>
            x
          </Alert>
        ))}
      </>,
    );

    const icons = Array.from(container.querySelectorAll('.ui-alert__icon'));
    expect(icons).toHaveLength(4);
    for (const svg of icons) {
      expect(svg.getAttribute('fill')).toBe('none');
      expect(svg.getAttribute('width')).toBe('24');
    }
    expect(new Set(icons.map((svg) => svg.innerHTML)).size).toBe(4);
  });

  it('hides the dismiss icon from assistive technology and keeps the dismiss button class', () => {
    const { container } = render(<Alert onDismiss={() => {}}>x</Alert>);

    const button = screen.getByRole('button', { name: 'Cerrar aviso' });
    expect(button.classList.contains('ui-alert__dismiss')).toBe(true);
    expect(container.querySelector('.ui-alert__dismiss svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('has no dismiss button without onDismiss', () => {
    render(<Alert>x</Alert>);

    expect(screen.queryByRole('button')).toBeNull();
  });

  it('has a "Cerrar aviso" button with onDismiss that calls it', () => {
    const onDismiss = vi.fn();
    render(<Alert onDismiss={onDismiss}>x</Alert>);

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar aviso' }));

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('the dismiss button is type=button', () => {
    render(<Alert onDismiss={() => {}}>x</Alert>);

    expect(screen.getByRole('button', { name: 'Cerrar aviso' }).getAttribute('type')).toBe('button');
  });
});
