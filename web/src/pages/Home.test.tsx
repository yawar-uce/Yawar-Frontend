import type { Role } from '@yawar/shared';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue, type AuthState } from '../auth/context';
import { Home } from './Home';

afterEach(cleanup);

function renderHome(state: AuthState) {
  const login = vi.fn().mockResolvedValue(undefined);
  const value: AuthContextValue = {
    state,
    login,
    logout: vi.fn(),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    getToken: vi.fn(),
  };
  const { container } = render(
    <MemoryRouter>
      <AuthContext.Provider value={value}>
        <Home />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  return { login, container };
}

const visitor = (): AuthState => ({ status: 'anonymous' });
const member = (...roles: Role[]): AuthState => ({ status: 'authenticated', session: { name: 'Ana Torres', roles } });

describe('Home for a visitor', () => {
  it('has a single h1 about donating blood in Ecuador', () => {
    renderHome(visitor());

    const titles = screen.getAllByRole('heading', { level: 1 });

    expect(titles).toHaveLength(1);
    expect(titles[0].textContent).toMatch(/Dona sangre en Ecuador/);
  });

  it('has the three sections as h2, in order, with h3 headings below them', () => {
    renderHome(visitor());

    const outline = screen
      .getAllByRole('heading')
      .filter((heading) => heading.tagName !== 'H1')
      .map((heading) => `${heading.tagName} ${heading.textContent}`);

    expect(outline).toEqual([
      'H2 Qué es Yawar',
      'H3 Una red de donación',
      'H3 Citas con horario',
      'H3 Trazabilidad y cadena de frío',
      'H2 Cómo donar',
      'H3 Crea tu cuenta',
      'H3 Elige punto y horario',
      'H3 Dona',
      'H2 Puntos de donación',
      'H3 Puntos fijos',
      'H3 Puntos temporales',
    ]);
  });

  it('lists the three steps in an ordered list', () => {
    renderHome(visitor());

    const steps = within(screen.getByRole('region', { name: 'Cómo donar' })).getAllByRole('listitem');

    expect(steps).toHaveLength(3);
    expect(steps[0].closest('ol')).not.toBeNull();
  });

  it('sends the sign-up calls to action to /signup', () => {
    renderHome(visitor());

    for (const name of ['Crear mi cuenta de donante', 'Quiero donar: crear mi cuenta']) {
      expect(screen.getByRole('link', { name }).getAttribute('href')).toBe('/signup');
    }
  });

  it.each([
    ['Ya tengo cuenta: entrar', '/'],
    ['Entrar a mi cuenta', '/'],
  ])('the "%s" button signs in and returns to %s', (name, returnTo) => {
    const { login } = renderHome(visitor());

    fireEvent.click(screen.getByRole('button', { name }));

    expect(login).toHaveBeenCalledWith(returnTo);
  });

  it('keeps every link and button name unique so the header controls stay unambiguous', () => {
    renderHome(visitor());

    const names = [...screen.getAllByRole('link'), ...screen.getAllByRole('button')].map(
      (control) => control.textContent,
    );

    expect(new Set(names).size).toBe(names.length);
    expect(names).not.toContain('Crear cuenta');
    expect(names).not.toContain('Iniciar sesión');
  });

  it('keeps the password recovery hint, without links', () => {
    renderHome(visitor());

    const hint = screen.getByText(/¿Olvidaste tu contraseña\? En la página de inicio/);

    expect(hint.id).toBe('password-recovery');
    expect(hint.querySelector('a')).toBeNull();
  });

  it('only announces the list of points: no invented addresses or schedules, no promise that it needs a session', () => {
    renderHome(visitor());

    const section = screen.getByRole('region', { name: 'Puntos de donación' });

    expect(within(section).getByText('Pronto podrás ver aquí la lista de puntos con sus horarios y cupos libres.')).toBeDefined();
    expect(section.textContent).not.toMatch(/\d/);
    expect(section.textContent).not.toMatch(/iniciar sesión/);
  });

  it('says the staff of the point confirm eligibility and gives no clinical advice', () => {
    const { container } = renderHome(visitor());

    expect(container.textContent).toContain('El personal del punto confirma si puedes donar.');
  });

  it('leaves the footer landmark to the App layout', () => {
    renderHome(visitor());

    expect(screen.queryByRole('contentinfo')).toBeNull();
  });

  it('hides the decorative illustration and icons from assistive technology', () => {
    const { container } = renderHome(visitor());

    const svgs = [...container.querySelectorAll('svg')];

    expect(svgs.length).toBeGreaterThan(0);
    for (const svg of svgs) expect(svg.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('Home for a signed-in user', () => {
  it('uses the same hero as the visitor: same eyebrow, h1 and lede, so nothing is swapped', () => {
    const visitorPage = renderHome(visitor());
    const hero = (root: HTMLElement) => root.querySelector('.home-hero__copy')!;
    const visitorCopy = [...hero(visitorPage.container).children].slice(0, 3).map((node) => node.outerHTML);
    cleanup();

    const memberPage = renderHome(member('donor'));
    const memberCopy = [...hero(memberPage.container).children].slice(0, 3).map((node) => node.outerHTML);

    expect(memberCopy).toEqual(visitorCopy);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Dona sangre en Ecuador/);
  });

  it('shows only the hero: no sections below it', () => {
    renderHome(member('donor'));

    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
  });

  it('links a donor to the donor portal', () => {
    renderHome(member('donor'));

    expect(screen.getByRole('link', { name: 'Ir a mi portal de donante' }).getAttribute('href')).toBe('/donor');
  });

  it('links staff to the staff portal', () => {
    renderHome(member('hospital'));

    expect(screen.getByRole('link', { name: 'Ir al portal del personal' }).getAttribute('href')).toBe('/staff');
  });

  it('shows no sign-up or sign-in controls and no recovery hint', () => {
    renderHome(member('donor'));

    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(/Olvidaste tu contraseña/)).toBeNull();
    expect(screen.queryByRole('link', { name: /cuenta/ })).toBeNull();
  });

  it('keeps the block of calls to action as many boxes as the visitor has buttons, one of them hidden', () => {
    const { container } = renderHome(member('donor'));

    const actions = container.querySelector('.home-hero .home-actions')!;

    expect(actions.children).toHaveLength(2);
    expect(actions.querySelector('.home-actions__ghost')?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('Home while the session is being checked', () => {
  const loading = (): AuthState => ({ status: 'loading' });

  it('is already the landing: the same hero and the sections of a visitor', () => {
    renderHome(loading());

    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Dona sangre en Ecuador/);
    expect(screen.getByRole('heading', { level: 2, name: 'Qué es Yawar' })).toBeDefined();
  });

  it('holds the place of the calls to action with two hidden boxes and no control', () => {
    const { container } = renderHome(loading());

    const actions = container.querySelector('.home-hero .home-actions')!;

    expect(actions.getAttribute('aria-hidden')).toBe('true');
    expect(actions.querySelectorAll('.home-actions__ghost')).toHaveLength(2);
    expect(actions.querySelector('a, button')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Crear mi cuenta de donante' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ya tengo cuenta: entrar' })).toBeNull();
  });

  it('has a block of the same shape as the visitor, so the buttons replace the boxes in place', () => {
    const shape = (state: AuthState) => {
      const { container } = renderHome(state);
      const actions = container.querySelector('.home-hero .home-actions')!;
      const result = { children: actions.children.length, next: actions.nextElementSibling?.className };
      cleanup();
      return result;
    };

    expect(shape(loading())).toEqual(shape(visitor()));
  });
});
