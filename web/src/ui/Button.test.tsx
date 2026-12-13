import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Plus } from 'lucide-react';
import { createRef } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button, ButtonLink, buttonClassName } from './Button';
import { Icon } from './Icon';

afterEach(cleanup);

describe('Button', () => {
  it('is type=button by default so it never submits a form by accident', () => {
    render(<Button>Guardar</Button>);

    expect(screen.getByRole('button', { name: 'Guardar' }).getAttribute('type')).toBe('button');
  });

  it('accepts type=submit', () => {
    render(<Button type="submit">Enviar</Button>);

    expect(screen.getByRole('button', { name: 'Enviar' }).getAttribute('type')).toBe('submit');
  });

  it('is primary and md by default', () => {
    render(<Button>Ok</Button>);

    const button = screen.getByRole('button');
    expect(button.classList.contains('ui-button')).toBe(true);
    expect(button.classList.contains('ui-button--primary')).toBe(true);
    expect(button.classList.contains('ui-button--md')).toBe(true);
  });

  it.each(['primary', 'secondary', 'ghost', 'danger'] as const)('applies the %s variant class', (variant) => {
    render(<Button variant={variant}>Ok</Button>);

    expect(screen.getByRole('button').classList.contains(`ui-button--${variant}`)).toBe(true);
  });

  it.each(['md', 'lg'] as const)('applies the %s size class', (size) => {
    render(<Button size={size}>Ok</Button>);

    expect(screen.getByRole('button').classList.contains(`ui-button--${size}`)).toBe(true);
  });

  it('keeps an extra className', () => {
    render(<Button className="extra">Ok</Button>);

    expect(screen.getByRole('button').classList.contains('extra')).toBe(true);
  });

  it('calls onClick when enabled', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Ok</Button>);

    fireEvent.click(screen.getByRole('button'));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('while loading it is busy and aria-disabled, keeps its label and ignores clicks', () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Guardando
      </Button>,
    );

    const button = screen.getByRole('button', { name: 'Guardando' });
    fireEvent.click(button);

    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(onClick).not.toHaveBeenCalled();
    expect(button.querySelector('.ui-button__spinner')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('stays focusable while loading (not natively disabled)', () => {
    render(<Button loading>Guardando</Button>);

    const button = screen.getByRole('button', { name: 'Guardando' });
    button.focus();

    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it('does not submit its form while loading', () => {
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button loading type="submit">
          Enviando
        </Button>
      </form>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Enviando' }));

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('is not busy nor aria-disabled when not loading', () => {
    render(<Button>Ok</Button>);

    const button = screen.getByRole('button');
    expect(button.hasAttribute('aria-busy')).toBe(false);
    expect(button.hasAttribute('aria-disabled')).toBe(false);
  });

  it('respects disabled', () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Ok
      </Button>,
    );

    fireEvent.click(screen.getByRole('button'));

    expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('hides the decorative icon from assistive technology', () => {
    render(<Button icon={<svg data-testid="glyph" />}>Añadir</Button>);

    const wrapper = screen.getByTestId('glyph').parentElement as HTMLElement;
    expect(wrapper.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByRole('button', { name: 'Añadir' })).toBeDefined();
  });

  it('keeps a Lucide Icon as a stroke glyph: ui-icon class and fill none', () => {
    render(<Button icon={<Icon icon={Plus} />}>Añadir</Button>);

    const svg = screen.getByRole('button', { name: 'Añadir' }).querySelector('.ui-button__icon svg')!;
    expect(svg.classList.contains('ui-icon')).toBe(true);
    expect(svg.getAttribute('fill')).toBe('none');
    expect(svg.getAttribute('width')).toBe('20');
  });

  it('replaces the icon with the spinner while loading', () => {
    render(
      <Button loading icon={<svg data-testid="glyph" />}>
        Añadir
      </Button>,
    );

    expect(screen.queryByTestId('glyph')).toBeNull();
  });

  it('forwards the ref to the button element', () => {
    const ref = createRef<HTMLButtonElement>();
    render(<Button ref={ref}>Ok</Button>);

    expect(ref.current).toBe(screen.getByRole('button'));
  });
});

describe('ButtonLink', () => {
  it('renders an anchor with the href and the same classes as a Button', () => {
    render(
      <MemoryRouter>
        <ButtonLink to="/donor/profile" variant="secondary" size="lg">
          Mi perfil
        </ButtonLink>
      </MemoryRouter>,
    );

    const link = screen.getByRole('link', { name: 'Mi perfil' });
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('/donor/profile');
    expect(link.className).toBe(buttonClassName({ variant: 'secondary', size: 'lg' }));
  });

  it('uses primary and md by default and hides its icon', () => {
    render(
      <MemoryRouter>
        <ButtonLink to="/x" icon={<svg data-testid="glyph" />}>
          Ir
        </ButtonLink>
      </MemoryRouter>,
    );

    const link = screen.getByRole('link', { name: 'Ir' });
    expect(link.className).toBe(buttonClassName({}));
    expect((screen.getByTestId('glyph').parentElement as HTMLElement).getAttribute('aria-hidden')).toBe('true');
  });

  it('forwards the ref to the anchor', () => {
    const ref = createRef<HTMLAnchorElement>();
    render(
      <MemoryRouter>
        <ButtonLink to="/x" ref={ref}>
          Ir
        </ButtonLink>
      </MemoryRouter>,
    );

    expect(ref.current).toBe(screen.getByRole('link'));
  });
});
