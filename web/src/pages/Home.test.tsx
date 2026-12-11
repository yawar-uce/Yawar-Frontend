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
      'H3 Citas sin espera',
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

    for (const name of ['Crear mi cuenta de donante', 'Crear mi cuenta para ver los puntos', 'Registrarme como donante']) {
      expect(screen.getByRole('link', { name }).getAttribute('href')).toBe('/signup');
    }
  });

  it.each([
    ['Ya tengo cuenta: entrar', '/'],
    ['Entrar para ver los puntos', '/donor'],
    ['Ya tengo cuenta', '/'],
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

  it('only invites to sign in to see the points: no invented addresses or schedules', () => {
    renderHome(visitor());

    const section = screen.getByRole('region', { name: 'Puntos de donación' });

    expect(within(section).getByText(/se muestra al iniciar sesión/)).toBeDefined();
    expect(section.textContent).not.toMatch(/\d/);
  });

  it('says the staff of the point confirm eligibility and gives no clinical advice', () => {
    const { container } = renderHome(visitor());

    expect(container.textContent).toContain('El personal del punto confirma si puedes donar.');
  });

  it('points the privacy note to consent and the LOPDP', () => {
    renderHome(visitor());

    const footer = screen.getByRole('contentinfo');

    expect(footer.textContent).toMatch(/consentimiento/);
    expect(footer.textContent).toMatch(/LOPDP/);
  });

  it('hides the decorative illustration and icons from assistive technology', () => {
    const { container } = renderHome(visitor());

    const svgs = [...container.querySelectorAll('svg')];

    expect(svgs.length).toBeGreaterThan(0);
    for (const svg of svgs) expect(svg.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('Home for a signed-in user', () => {
  it('keeps the short entry with h1 "Yawar"', () => {
    renderHome(member('donor'));

    expect(screen.getByRole('heading', { level: 1, name: 'Yawar' })).toBeDefined();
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
});
