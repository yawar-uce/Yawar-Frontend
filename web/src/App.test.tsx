import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient, ROLES, type Role } from '@yawar/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from './api/context';
import { App } from './App';
import type { AuthClient, Session } from './auth/AuthClient';
import { AuthProvider } from './auth/AuthProvider';
import { saveReturnTo } from './auth/returnTo';
import { DASHBOARD_CARDS } from './pages/dashboard/dashboardConfig';

/** The pages have their own tests; here the gateway never answers. */
const pendingApi = createApiClient({
  baseUrl: 'http://gateway',
  getToken: async () => undefined,
  fetch: () => new Promise(() => {}),
});

function renderApp(path: string, init: () => Promise<Session | null>) {
  let endSession = () => {};
  const client: AuthClient = {
    init,
    login: vi.fn().mockResolvedValue(undefined),
    logout: vi.fn().mockResolvedValue(undefined),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    getToken: vi.fn(),
    onSessionEnd: (listener) => {
      endSession = listener;
      return () => {};
    },
  };
  render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider client={client}>
          <ApiContext.Provider value={pendingApi}>
            <App />
          </ApiContext.Provider>
        </AuthProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { client, endSession: () => act(() => endSession()) };
}

const signedIn = (...roles: Role[]) => async () => ({ name: 'Ana Torres', roles });
const anonymous = async () => null;
const heading = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name });

beforeEach(() => sessionStorage.clear());
afterEach(cleanup);

describe('App', () => {
  it('shows a loading status while the session is checked', () => {
    renderApp('/', () => new Promise(() => {}));

    expect(screen.getByRole('status').textContent).toBe('Cargando…');
  });

  it('keeps the home link named "Yawar, inicio" around the logo', async () => {
    renderApp('/', anonymous);
    await heading(/Dona sangre en Ecuador/);

    const home = screen.getByRole('link', { name: 'Yawar, inicio' });

    expect(home.getAttribute('href')).toBe('/');
    expect(home.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(home.textContent).toBe('Yawar');
  });

  it('has a footer landmark outside main, with the consent and LOPDP note, on every route', async () => {
    renderApp('/nope', anonymous);
    await heading('Página no encontrada');

    const footer = screen.getByRole('contentinfo');

    expect(footer.closest('main')).toBeNull();
    expect(footer.textContent).toMatch(/consentimiento/);
    expect(footer.textContent).toMatch(/LOPDP/);
    expect(footer.textContent).toContain('Red de gestión de donación de sangre del Ecuador.');
  });

  it('gives a visitor the sign-up and sign-in links in the footer, with names different from the header', async () => {
    const { client } = renderApp('/', anonymous);
    await heading(/Dona sangre en Ecuador/);

    const footer = within(screen.getByRole('contentinfo'));
    fireEvent.click(footer.getByRole('button', { name: 'Ya tengo cuenta' }));

    expect(footer.getByRole('link', { name: 'Registrarme como donante' }).getAttribute('href')).toBe('/signup');
    expect(client.login).toHaveBeenCalledWith('/');
  });

  it('keeps the footer free of visitor links for a signed-in user', async () => {
    renderApp('/donor', signedIn('donor'));
    await heading('Portal del donante');

    const footer = within(screen.getByRole('contentinfo'));

    expect(footer.queryByRole('link')).toBeNull();
    expect(footer.queryByRole('button')).toBeNull();
  });

  it('shows no footer while the session is checked', () => {
    renderApp('/', () => new Promise(() => {}));

    expect(screen.queryByRole('contentinfo')).toBeNull();
  });

  it('explains that the identity service is unreachable', async () => {
    renderApp('/', () => Promise.reject(new Error('down')));

    expect(await screen.findByRole('alert')).toBeDefined();
  });

  it('asks an anonymous visitor to sign in and keeps the requested page', async () => {
    const { client } = renderApp('/donor', anonymous);
    await heading('Inicia sesión para continuar');

    fireEvent.click(screen.getAllByRole('button', { name: 'Iniciar sesión' })[1]);

    expect(client.login).toHaveBeenCalledWith('/donor');
  });

  it('shows the internal design system page without signing in', async () => {
    renderApp('/design-system', anonymous);

    expect(await heading('Sistema de diseño')).toBeDefined();
  });

  it('signs in from the header', async () => {
    const { client } = renderApp('/', anonymous);

    const header = (await screen.findByRole('banner')) as HTMLElement;
    fireEvent.click(within(header).getByRole('button', { name: 'Iniciar sesión' }));

    expect(client.login).toHaveBeenCalledWith('/');
  });

  it('lets a donor into the donor portal and sign out', async () => {
    const { client } = renderApp('/donor', signedIn('donor'));
    await heading('Portal del donante');

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));

    expect(client.logout).toHaveBeenCalled();
  });

  it.each([
    ['/donor', 'logistics'],
    ['/donor/delete-account', 'logistics'],
    ['/staff', 'donor'],
  ] as const)('denies %s to the %s role', async (path, role) => {
    renderApp(path, signedIn(role));

    expect(await heading('Acceso no autorizado')).toBeDefined();
  });

  it('lets staff into the panel of their role', async () => {
    renderApp('/staff', signedIn('auditor'));

    expect(await heading('Panel de auditoría')).toBeDefined();
  });

  it('groups the panels of a user with several staff roles under the staff portal', async () => {
    renderApp('/staff', signedIn('donor', 'logistics', 'hospital'));

    expect(await heading('Portal del personal')).toBeDefined();
    expect(screen.getByRole('heading', { level: 2, name: 'Panel de logística' })).toBeDefined();
    expect(screen.getByRole('heading', { level: 2, name: 'Panel del hospital' })).toBeDefined();
  });

  it.each(ROLES)('opens every link of the %s dashboard on a registered route', async (role) => {
    const linked = DASHBOARD_CARDS[role].filter((card) => card.to);
    // Pin the count: when a staff card gains a link this fails until its route is registered and listed here.
    expect(linked).toHaveLength(role === 'donor' ? 4 : 0);
    for (const card of linked) {
      renderApp(card.to!, signedIn(role));

      const title = (await heading(/./)).textContent;

      expect(title, `${role}: ${card.to}`).not.toBe('Página no encontrada');
      expect(title, `${role}: ${card.to}`).not.toBe('Acceso no autorizado');
      cleanup();
    }
  });

  it.each([
    ['donor', 'Ir a mi portal de donante'],
    ['hospital', 'Ir al portal del personal'],
  ] as const)('links a %s to their portal', async (role, label) => {
    renderApp('/', signedIn(role));

    expect(await screen.findByRole('link', { name: label })).toBeDefined();
  });

  it('returns to the requested page after the login redirect', async () => {
    saveReturnTo('/donor');
    renderApp('/callback', signedIn('donor'));

    expect(await heading('Portal del donante')).toBeDefined();
  });

  it('closes the protected page when the session ends', async () => {
    const { endSession } = renderApp('/donor', signedIn('donor'));
    await heading('Portal del donante');

    endSession();

    expect(await heading('Inicia sesión para continuar')).toBeDefined();
  });

  it('tells an anonymous visitor how to recover the password', async () => {
    renderApp('/', anonymous);

    const hint = await screen.findByText(/¿Olvidaste tu contraseña\? En la página de inicio/);

    expect(hint.textContent).toContain('vence en 30 minutos');
    expect(hint.textContent).toContain('Continuar con Google');
    expect(hint.querySelector('a')).toBeNull();
  });

  it('does not show the recovery hint to a signed-in user', async () => {
    renderApp('/', signedIn('donor'));
    await heading('Yawar');

    expect(screen.queryByText(/Olvidaste tu contraseña/)).toBeNull();
  });

  it('offers sign-up to an anonymous visitor', async () => {
    renderApp('/', anonymous);

    fireEvent.click(await screen.findByRole('link', { name: 'Crear cuenta' }));

    expect(await heading('Crea tu cuenta de donante')).toBeDefined();
  });

  it('shows the theme selector in the header to an anonymous visitor', async () => {
    renderApp('/', anonymous);

    const selector = (await screen.findByLabelText('Tema')) as HTMLSelectElement;

    expect(selector.tagName).toBe('SELECT');
    expect(selector.closest('header')).not.toBeNull();
  });

  it('sends a signed-in user away from sign-up', async () => {
    renderApp('/signup', signedIn('donor'));

    expect(await heading('Yawar')).toBeDefined();
  });

  it('shows a not found page for unknown routes', async () => {
    renderApp('/nope', anonymous);

    expect(await heading('Página no encontrada')).toBeDefined();
  });
});
