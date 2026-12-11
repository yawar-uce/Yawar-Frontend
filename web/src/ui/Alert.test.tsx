import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
