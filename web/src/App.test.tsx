import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient, ROLES, type Role } from '@yawar/shared';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from './api/context';
import { App } from './App';
import type { AuthClient, Session } from './auth/AuthClient';
import { AuthProvider } from './auth/AuthProvider';
import { AUTH_INIT_TIMEOUT_MS, CALLBACK_INIT_TIMEOUT_MS } from './auth/initTimeout';
import { saveReturnTo } from './auth/returnTo';
import { DASHBOARD_CARDS } from './pages/dashboard/dashboardConfig';
import { atFirstSight, onASlowMachine } from './testing/slowMachine';

/** The pages have their own tests; here the gateway never answers. */
const pendingApi = createApiClient({
  baseUrl: 'http://gateway',
  getToken: async () => undefined,
  fetch: () => new Promise(() => {}),
});

function renderApp(
  path: string,
  init: () => Promise<Session | null>,
  { timeoutMs, snapshot, api = pendingApi }: { timeoutMs?: number; snapshot?: AuthClient['snapshot']; api?: typeof pendingApi } = {},
) {
  let endSession = () => {};
  const client: AuthClient = {
    init,
    snapshot,
    login: vi.fn().mockResolvedValue(undefined),
    logout: vi.fn().mockResolvedValue(undefined),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    getToken: vi.fn(),
    renewToken: vi.fn(),
    onSessionEnd: (listener) => {
      endSession = listener;
      return () => {};
    },
  };
  render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider client={client} timeoutMs={timeoutMs}>
          <ApiContext.Provider value={api}>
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
  it('shows a loading status on a guarded page while the session is checked', () => {
    renderApp('/donor', () => new Promise(() => {}));

    expect(screen.getByText('Cargando…').closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('renders the landing at once, while the session is still being checked, with hidden boxes where the buttons go', () => {
    renderApp('/', () => new Promise(() => {}));

    expect(screen.getByRole('heading', { level: 1, name: /Dona sangre en Ecuador/ })).toBeDefined();
    expect(screen.queryByText('Cargando…')).toBeNull();
    expect(screen.queryByRole('button', { name: /entrar|Iniciar sesión/ })).toBeNull();
    expect(document.querySelector('.home-hero .home-actions')?.getAttribute('aria-hidden')).toBe('true');
  });

  it.each([
    ['/design-system', 'Sistema de diseño'],
    ['/nope', 'Página no encontrada'],
  ])('renders the public page %s while the session is still being checked', async (path, title) => {
    renderApp(path, () => new Promise(() => {}));

    expect(await heading(title)).toBeDefined();
  });

  it('keeps the header placeholders (same size, hidden) while the session is checked, then the controls', async () => {
    let answer: (session: Session | null) => void = () => {};
    renderApp('/', () => new Promise((resolve) => (answer = resolve)));
    const header = screen.getByRole('banner');

    expect(header.querySelectorAll('.header-placeholder')).toHaveLength(2);
    expect(within(header).queryByRole('button', { name: 'Iniciar sesión' })).toBeNull();

    await act(async () => answer(null));

    expect(header.querySelectorAll('.header-placeholder')).toHaveLength(0);
    expect(within(header).getByRole('button', { name: 'Iniciar sesión' })).toBeDefined();
  });

  it('keeps the same hero node for a signed-in user: the answer only fills the calls to action', async () => {
    let answer: (session: Session | null) => void = () => {};
    renderApp('/', () => new Promise((resolve) => (answer = resolve)));
    const title = screen.getByRole('heading', { level: 1 });
    const actions = document.querySelector('.home-hero .home-actions');

    await act(async () => answer({ name: 'Ana Torres', roles: ['donor'] }));

    expect(screen.getByRole('heading', { level: 1 })).toBe(title);
    expect(document.querySelector('.home-hero .home-actions')).toBe(actions);
    expect(screen.getByRole('link', { name: 'Ir a mi portal de donante' })).toBeDefined();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
  });

  it('starts from the answer when the session check had already settled: no loading frame at all', () => {
    renderApp('/', () => new Promise(() => {}), { snapshot: () => ({ session: { name: 'Ana Torres', roles: ['donor'] } }) });

    expect(screen.getByRole('link', { name: 'Ir a mi portal de donante' })).toBeDefined();
    expect(document.querySelectorAll('.header-placeholder:not(.header-placeholder--icon), .home-actions__ghost[aria-hidden]').length).toBe(1);
    // The bell is a lazy part of a signed-in header: its room is there from the first frame, so nothing moves when it arrives.
    expect(document.querySelectorAll('.header-placeholder--icon')).toHaveLength(1);
    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Cerrar sesión' })).toBeDefined();
  });

  it('starts as a visitor when the settled answer was "no session"', () => {
    renderApp('/', () => new Promise(() => {}), { snapshot: () => ({ session: null }) });

    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Iniciar sesión' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Ya tengo cuenta: entrar' })).toBeDefined();
  });

  it('does not show the sign-up form to a signed-in user: a loading state first, then the redirect', async () => {
    let answer: (session: Session | null) => void = () => {};
    renderApp('/signup', () => new Promise((resolve) => (answer = resolve)));

    expect(screen.getByText('Cargando…').closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByRole('heading', { name: 'Crea tu cuenta de donante' })).toBeNull();

    await act(async () => answer({ name: 'Ana Torres', roles: ['donor'] }));

    expect(await screen.findByRole('link', { name: 'Ir a mi portal de donante' })).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Crea tu cuenta de donante' })).toBeNull();
  });

  it('shows the sign-up form to a visitor once the session is known', async () => {
    renderApp('/signup', anonymous);

    expect(await heading('Crea tu cuenta de donante')).toBeDefined();
  });

  it('does not leave /callback before the login response is read, then follows it', async () => {
    saveReturnTo('/donor');
    let answer: (session: Session | null) => void = () => {};
    renderApp('/callback', () => new Promise((resolve) => (answer = resolve)));

    expect(screen.getByText('Cargando…').closest('[role="status"]')).not.toBeNull();

    await act(async () => answer({ name: 'Ana Torres', roles: ['donor'] }));

    expect(await heading('Portal del donante')).toBeDefined();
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

  it('shows the footer without visitor links while the session is checked', () => {
    renderApp('/', () => new Promise(() => {}));

    const footer = within(screen.getByRole('contentinfo'));

    expect(footer.getByText('Red de gestión de donación de sangre del Ecuador.')).toBeDefined();
    expect(footer.queryByRole('link')).toBeNull();
  });

  describe('when the identity service does not answer', () => {
    beforeEach(() => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
    });
    afterEach(() => {
      vi.restoreAllMocks();
      document.documentElement.classList.remove('has-auth-notice');
    });
    // The text is in the hidden live region and in the visible notice: wait for the notice box itself.
    const findNotice = async () => {
      await waitFor(() => expect(document.querySelector('.auth-notice')).not.toBeNull());
      return document.querySelector('.auth-notice') as HTMLElement;
    };

    it('explains it with a polite status notice, without blocking the page', async () => {
      renderApp('/', () => Promise.reject(new Error('down')));

      const notice = await findNotice();

      expect(notice.hasAttribute('role')).toBe(false);
      expect(notice.textContent).toContain('No pudimos conectar con el servicio de acceso.');
      expect(within(notice).getByRole('button', { name: 'Reintentar' })).toBeDefined();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByRole('heading', { level: 1, name: /Dona sangre en Ecuador/ })).toBeDefined();
      expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Iniciar sesión' })).toBeDefined();
      expect(console.warn).toHaveBeenCalledTimes(1);
      expect(String(vi.mocked(console.warn).mock.calls[0][0])).not.toMatch(/down/);
    });

    it('announces the notice through a hidden status region that was already mounted and empty', async () => {
      renderApp('/', () => new Promise((_, reject) => setTimeout(() => reject(new Error('down')), 20)));
      const region = await screen.findByTestId('auth-notice-live');
      expect(region.getAttribute('role')).toBe('status');
      expect(region.classList.contains('visually-hidden')).toBe(true);
      expect(region.textContent).toBe('');
      expect(document.querySelector('.auth-notice')).toBeNull();

      await findNotice();
      // The same element, now with the text (not a new node inserted with its content).
      expect(screen.getByTestId('auth-notice-live')).toBe(region);
      expect(region.textContent).toBe('No pudimos conectar con el servicio de acceso.');

      fireEvent.click(within(document.querySelector('.auth-notice') as HTMLElement).getByRole('button', { name: 'Cerrar aviso' }));
      expect(screen.getByTestId('auth-notice-live')).toBe(region);
      expect(region.textContent).toBe('');
    });

    it('lets the visitor close the notice with its button', async () => {
      renderApp('/', () => Promise.reject(new Error('down')));

      fireEvent.click(within(await findNotice()).getByRole('button', { name: 'Cerrar aviso' }));

      expect(document.querySelector('.auth-notice')).toBeNull();
    });

    it('closes the notice with Escape while the focus is inside it, and only then', async () => {
      renderApp('/', () => Promise.reject(new Error('down')));
      const notice = await findNotice();

      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(document.querySelector('.auth-notice')).not.toBeNull();

      fireEvent.keyDown(within(notice).getByRole('button', { name: 'Reintentar' }), { key: 'Escape' });
      expect(document.querySelector('.auth-notice')).toBeNull();
    });

    it('hears Escape from the moment the notice is on the page, also on a slow machine', async () => {
      onASlowMachine();
      const pressed = atFirstSight(
        () => document.querySelector<HTMLElement>('.auth-notice'),
        (notice) => fireEvent.keyDown(within(notice).getByRole('button', { name: 'Reintentar' }), { key: 'Escape' }),
      );

      renderApp('/', () => Promise.reject(new Error('down')));
      await pressed;

      await waitFor(() => expect(document.querySelector('.auth-notice')).toBeNull());
    });

    it('reserves the room of the notice at the bottom of the page while it is shown, and gives it back', async () => {
      renderApp('/', () => Promise.reject(new Error('down')));
      const notice = await findNotice();
      const root = document.documentElement;

      await waitFor(() => {
        expect(root.classList.contains('has-auth-notice')).toBe(true);
        expect(root.style.getPropertyValue('--auth-notice-inset')).toMatch(/^\d+px$/);
      });

      fireEvent.click(within(notice).getByRole('button', { name: 'Cerrar aviso' }));

      await waitFor(() => {
        expect(root.classList.contains('has-auth-notice')).toBe(false);
        expect(root.style.getPropertyValue('--auth-notice-inset')).toBe('');
      });
    });

    it('asks to sign in on a guarded page', async () => {
      renderApp('/donor', () => Promise.reject(new Error('down')));

      expect(await heading('Inicia sesión para continuar')).toBeDefined();
      expect(document.querySelectorAll('.auth-notice')).toHaveLength(1);
    });
  });

  describe('/callback, the return from the sign-in form', () => {
    // Only the timers the bound uses: the lazy pages and Testing Library's polling still run on real ones.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      saveReturnTo('/donor');
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });
    const elapse = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const callbackBound = { timeoutMs: CALLBACK_INIT_TIMEOUT_MS };

    it('keeps the loading state past the 5 s of a plain visit while the code is being exchanged', async () => {
      renderApp('/callback', () => new Promise(() => {}), callbackBound);

      await elapse(AUTH_INIT_TIMEOUT_MS + 1000);

      expect(screen.getByText('Cargando…').closest('[role="status"]')).not.toBeNull();
      expect(screen.queryByRole('heading')).toBeNull();
      expect(document.querySelector('.auth-notice')).toBeNull();
    });

    it('ends on the requested page when the session arrives after the 5 s', async () => {
      let answer: (session: Session | null) => void = () => {};
      renderApp('/callback', () => new Promise((resolve) => (answer = resolve)), callbackBound);
      await elapse(AUTH_INIT_TIMEOUT_MS + 1000);

      await act(async () => answer({ name: 'Ana Torres', roles: ['donor'] }));
      vi.useRealTimers();

      expect(await heading('Portal del donante')).toBeDefined();
    });

    it('says what happened, with a way forward, once even that bound is over, and still follows a late session', async () => {
      let answer: (session: Session | null) => void = () => {};
      const { client } = renderApp('/callback', () => new Promise((resolve) => (answer = resolve)), callbackBound);

      await elapse(CALLBACK_INIT_TIMEOUT_MS);

      const error = screen.getByRole('alert');
      expect(error.textContent).toContain('No pudimos completar tu inicio de sesión.');
      expect(error.textContent).toContain('El servicio de acceso tardó demasiado en responder.');
      expect(within(error).getByRole('button', { name: 'Reintentar' })).toBeDefined();
      expect(document.querySelector('.auth-notice')).toBeNull();
      fireEvent.click(within(error).getByRole('button', { name: 'Ingresar de nuevo' }));
      expect(client.login).toHaveBeenCalledWith('/donor');

      await act(async () => answer({ name: 'Ana Torres', roles: ['donor'] }));
      vi.useRealTimers();

      expect(await heading('Portal del donante')).toBeDefined();
    });
  });

  it('does not blame a slow answer when the sign-in call failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    saveReturnTo('/donor');
    renderApp('/callback', () => Promise.reject(new Error('down')));

    const error = await screen.findByRole('alert');

    expect(error.textContent).toContain('No pudimos completar el inicio de sesión.');
    expect(error.textContent).not.toContain('tardó demasiado');
    expect(within(error).getByRole('button', { name: 'Ingresar de nuevo' })).toBeDefined();
    vi.restoreAllMocks();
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
    ['/donor/appointments', 'logistics'],
    ['/donor/appointments', 'recruitment'],
    ['/staff', 'donor'],
  ] as const)('denies %s to the %s role', async (path, role) => {
    renderApp(path, signedIn(role));

    expect(await heading('Acceso no autorizado')).toBeDefined();
  });

  it.each(['donor', 'recruitment', 'logistics', 'hospital', 'administrator', 'auditor'] as const)(
    'opens the donation points to the %s role',
    async (role) => {
      renderApp('/donor/points', signedIn(role));

      expect(await heading('Puntos de donación')).toBeDefined();
    },
  );

  it('asks a visitor to sign in before showing the donation points', async () => {
    renderApp('/donor/points', anonymous);

    expect(await heading('Inicia sesión para continuar')).toBeDefined();
  });

  it('opens "Mis citas" to the donor, and asks a visitor to sign in first', async () => {
    renderApp('/donor/appointments', signedIn('donor'));
    expect(await heading('Mis citas')).toBeDefined();
    cleanup();

    renderApp('/donor/appointments', anonymous);
    expect(await heading('Inicia sesión para continuar')).toBeDefined();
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
    expect(linked).toHaveLength({ donor: 6, recruitment: 5, logistics: 5, hospital: 2, administrator: 9, auditor: 7 }[role]);
    for (const card of linked) {
      renderApp(card.to!, signedIn(role));

      const title = (await heading(/./)).textContent;

      expect(title, `${role}: ${card.to}`).not.toBe('Página no encontrada');
      expect(title, `${role}: ${card.to}`).not.toBe('Acceso no autorizado');
      cleanup();
    }
  });

  it('opens the reception of donors to recruitment only', async () => {
    renderApp('/staff/intake', signedIn('recruitment'));

    expect(await heading('Recepción de donantes')).toBeDefined();
  });

  // The API answers 403 to every role but recruitment on both intake operations, the administrator included.
  it.each(['donor', 'administrator', 'logistics', 'hospital', 'auditor'] as const)('denies /staff/intake to the %s role', async (role) => {
    renderApp('/staff/intake', signedIn(role));

    expect(await heading('Acceso no autorizado')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Recepción de donantes' })).toBeNull();
  });

  it('asks a visitor to sign in before showing the reception, and keeps the page they asked for', async () => {
    const { client } = renderApp('/staff/intake', anonymous);
    await heading('Inicia sesión para continuar');

    fireEvent.click(screen.getAllByRole('button', { name: 'Iniciar sesión' })[1]);

    expect(client.login).toHaveBeenCalledWith('/staff/intake');
  });

  it('opens the blood type corrections to recruitment only (YAW-431)', async () => {
    renderApp('/staff/blood-type-corrections', signedIn('recruitment'));

    expect(await heading('Correcciones de tipo de sangre')).toBeDefined();
  });

  it.each(['donor', 'administrator', 'logistics', 'hospital', 'auditor'] as const)('denies /staff/blood-type-corrections to the %s role', async (role) => {
    renderApp('/staff/blood-type-corrections', signedIn(role));

    expect(await heading('Acceso no autorizado')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Correcciones de tipo de sangre' })).toBeNull();
  });

  it('opens the cold chain to logistics only (HU-14)', async () => {
    renderApp('/staff/cold-chain', signedIn('logistics'));

    expect(await heading('Cadena de frío')).toBeDefined();
  });

  // No story gives the cold chain to another role, the administrator and the auditor included.
  it.each(['donor', 'recruitment', 'hospital', 'administrator', 'auditor'] as const)('denies /staff/cold-chain to the %s role', async (role) => {
    renderApp('/staff/cold-chain', signedIn(role));

    expect(await heading('Acceso no autorizado')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Cadena de frío' })).toBeNull();
  });

  it('asks a visitor to sign in before showing the cold chain, and keeps the page they asked for', async () => {
    const { client } = renderApp('/staff/cold-chain', anonymous);
    await heading('Inicia sesión para continuar');

    fireEvent.click(screen.getAllByRole('button', { name: 'Iniciar sesión' })[1]);

    expect(client.login).toHaveBeenCalledWith('/staff/cold-chain');
  });

  // ms-inventory (contracts/ms-inventory.openapi.yaml): the stock is for the hospital and the three inventory roles; the units, the
  // summary and the thresholds are closed to the hospital.
  it.each(['hospital', 'logistics', 'administrator', 'auditor'] as const)('opens the blood availability to the %s role', async (role) => {
    renderApp('/staff/stock', signedIn(role));

    expect(await heading('Disponibilidad de sangre')).toBeDefined();
  });

  it.each(['donor', 'recruitment'] as const)('denies /staff/stock to the %s role', async (role) => {
    renderApp('/staff/stock', signedIn(role));

    expect(await heading('Acceso no autorizado')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Disponibilidad de sangre' })).toBeNull();
  });

  const INVENTORY_SCREENS = [
    ['/staff/inventory', 'Resumen de inventario'],
    ['/staff/inventory/units', 'Unidades'],
    ['/staff/inventory/units/c1000002-0000-4000-8000-000000000002', 'Detalle de unidad'],
    ['/staff/inventory/thresholds', 'Umbrales de existencias'],
  ] as const;

  describe.each(INVENTORY_SCREENS)('%s', (path, title) => {
    it.each(['logistics', 'administrator', 'auditor'] as const)('opens to the %s role', async (role) => {
      renderApp(path, signedIn(role));

      expect(await heading(title)).toBeDefined();
    });

    // The hospital sees the aggregated stock only: never a unit, the summary or the thresholds.
    it.each(['donor', 'recruitment', 'hospital'] as const)('is denied to the %s role', async (role) => {
      renderApp(path, signedIn(role));

      expect(await heading('Acceso no autorizado')).toBeDefined();
      expect(screen.queryByRole('heading', { name: title })).toBeNull();
    });

    it('asks a visitor to sign in first, and keeps the page they asked for', async () => {
      const { client } = renderApp(path, anonymous);
      await heading('Inicia sesión para continuar');

      fireEvent.click(screen.getAllByRole('button', { name: 'Iniciar sesión' })[1]);

      expect(client.login).toHaveBeenCalledWith(path);
    });
  });

  // ms-traceability (contracts/ms-traceability.openapi.yaml): the units for logistics, administrator and auditor (HU-38).
  describe.each([
    ['/staff/traceability', 'Trazabilidad de unidades'],
    ['/staff/traceability/units/d1000001-0000-4000-8000-000000000001', 'Trazabilidad de la unidad'],
  ] as const)('%s', (path, title) => {
    it.each(['logistics', 'administrator', 'auditor'] as const)('opens to the %s role', async (role) => {
      renderApp(path, signedIn(role));

      expect(await heading(title)).toBeDefined();
    });

    it.each(['donor', 'recruitment', 'hospital'] as const)('is denied to the %s role', async (role) => {
      renderApp(path, signedIn(role));

      expect(await heading('Acceso no autorizado')).toBeDefined();
      expect(screen.queryByRole('heading', { name: title })).toBeNull();
    });

    it('asks a visitor to sign in first, and keeps the page they asked for', async () => {
      const { client } = renderApp(path, anonymous);
      await heading('Inicia sesión para continuar');

      fireEvent.click(screen.getAllByRole('button', { name: 'Iniciar sesión' })[1]);

      expect(client.login).toHaveBeenCalledWith(path);
    });
  });

  // The link at the foot of a campaign invitation (ms-notifications): public, and it must never start a sign-in.
  describe('/unsubscribe', () => {
    it('opens to a visitor without asking to sign in', async () => {
      const { client } = renderApp('/unsubscribe#b3B0LW91dA', anonymous);

      expect(await heading('Invitaciones a donar')).toBeDefined();
      expect(await screen.findByRole('button', { name: 'No recibir más invitaciones' })).toBeDefined();
      expect(screen.queryByRole('heading', { name: 'Inicia sesión para continuar' })).toBeNull();
      expect(client.login).not.toHaveBeenCalled();
    });

    it('does not wait for the session: it shows while Keycloak has not answered', async () => {
      const { client } = renderApp('/unsubscribe#b3B0LW91dA', () => new Promise(() => {}));

      expect(await heading('Invitaciones a donar')).toBeDefined();
      expect(client.login).not.toHaveBeenCalled();
    });

    it.each(ROLES)('opens the same to somebody signed in as %s', async (role) => {
      renderApp('/unsubscribe', signedIn(role));

      expect(await heading('Invitaciones a donar')).toBeDefined();
      expect(await screen.findByText('Este enlace está incompleto')).toBeDefined();
    });
  });

  // ms-campaigns (contracts/ms-campaigns.openapi.yaml): recruitment and administration manage the campaigns, audit reads them.
  describe.each([
    ['/staff/campaigns', 'Campañas de donación'],
    ['/staff/campaigns/c1000000-0000-4000-8000-000000000002', 'Detalle de la campaña'],
  ] as const)('%s', (path, title) => {
    it.each(['recruitment', 'administrator', 'auditor'] as const)('opens to the %s role', async (role) => {
      renderApp(path, signedIn(role));

      expect(await heading(title)).toBeDefined();
    });

    it.each(['donor', 'logistics', 'hospital'] as const)('is denied to the %s role', async (role) => {
      renderApp(path, signedIn(role));

      expect(await heading('Acceso no autorizado')).toBeDefined();
      expect(screen.queryByRole('heading', { name: title })).toBeNull();
    });

    it('asks a visitor to sign in first, and keeps the page they asked for', async () => {
      const { client } = renderApp(path, anonymous);
      await heading('Inicia sesión para continuar');

      fireEvent.click(screen.getAllByRole('button', { name: 'Iniciar sesión' })[1]);

      expect(client.login).toHaveBeenCalledWith(path);
    });
  });

  // ms-analytics (contracts/ms-analytics.openapi.yaml): recruitment, logistics, administration and audit read the indicators.
  describe.each([
    ['/staff/analytics', 'Tablero de indicadores'],
    ['/staff/analytics/forecast', 'Pronóstico de demanda'],
    ['/staff/analytics/reports', 'Reportes de indicadores'],
  ] as const)('%s', (path, title) => {
    it.each(['recruitment', 'logistics', 'administrator', 'auditor'] as const)('opens to the %s role', async (role) => {
      renderApp(path, signedIn(role));

      expect(await heading(title)).toBeDefined();
    });

    it.each(['donor', 'hospital'] as const)('is denied to the %s role', async (role) => {
      renderApp(path, signedIn(role));

      expect(await heading('Acceso no autorizado')).toBeDefined();
      expect(screen.queryByRole('heading', { name: title })).toBeNull();
    });

    it('asks a visitor to sign in first, and keeps the page they asked for', async () => {
      const { client } = renderApp(path, anonymous);
      await heading('Inicia sesión para continuar');

      fireEvent.click(screen.getAllByRole('button', { name: 'Iniciar sesión' })[1]);

      expect(client.login).toHaveBeenCalledWith(path);
    });
  });

  it.each(ROLES)('opens the form of a new campaign to recruitment and administration only: %s', async (role) => {
    renderApp('/staff/campaigns/new', signedIn(role));

    expect(await heading(['recruitment', 'administrator'].includes(role) ? 'Nueva campaña' : 'Acceso no autorizado')).toBeDefined();
  });

  it('opens the ledger of events to audit and administration only', async () => {
    for (const role of ROLES) {
      renderApp('/staff/traceability/events', signedIn(role));
      expect(await heading(['administrator', 'auditor'].includes(role) ? 'Registro de eventos' : 'Acceso no autorizado'), role).toBeDefined();
      cleanup();
    }
  });

  // ms-notifications (contracts/ms-notifications.openapi.yaml): the inbox is of every role, each one on its own side of the app.
  describe('the messages', () => {
    const apiAnswering = () => {
      const fetch = vi.fn(async () => Response.json({ unread: 2 }));
      return { fetch, api: createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch }) };
    };

    it.each(ROLES)('shows the bell in the header to the %s role', async (role) => {
      const { api } = apiAnswering();
      renderApp('/', signedIn(...new Set<Role>(['donor', role])), { api });

      const bell = await within(screen.getByRole('banner')).findByRole('link', { name: 'Notificaciones: 2 mensajes sin leer' });
      expect(bell.getAttribute('href')).toBe(role === 'donor' ? '/donor/notifications' : '/staff/notifications');
    });

    it('asks for nothing before the visitor signs in', async () => {
      const { api, fetch } = apiAnswering();
      renderApp('/', anonymous, { api });
      await within(screen.getByRole('banner')).findByRole('button', { name: 'Iniciar sesión' });

      expect(screen.queryByRole('link', { name: /^Notificaciones/ })).toBeNull();
      expect(fetch).not.toHaveBeenCalled();
    });

    it('opens each inbox to its roles only', async () => {
      for (const role of ROLES) {
        for (const [path, open] of [['/donor/notifications', role === 'donor'], ['/staff/notifications', role !== 'donor']] as const) {
          renderApp(path, signedIn(role));
          expect(await heading(open ? 'Notificaciones' : 'Acceso no autorizado'), `${role} ${path}`).toBeDefined();
          cleanup();
        }
      }
    });
  });

  it('opens the channel of the messages to donors only', async () => {
    for (const role of ROLES) {
      renderApp('/donor/notifications/settings', signedIn(role));
      expect(await heading(role === 'donor' ? 'Canal de los avisos' : 'Acceso no autorizado'), role).toBeDefined();
      cleanup();
    }
  });

  it('opens the log of deliveries to audit and administration only', async () => {
    for (const role of ROLES) {
      renderApp('/staff/notifications/deliveries', signedIn(role));
      expect(await heading(['administrator', 'auditor'].includes(role) ? 'Envíos de mensajes' : 'Acceso no autorizado'), role).toBeDefined();
      cleanup();
    }
  });

  // ms-distribution (contracts/ms-distribution.openapi.yaml): reads for four roles; only the hospital and logistics create.
  const REQUEST_SCREENS = [
    ['/staff/requests', { hospital: 'Mis solicitudes', logistics: 'Bandeja de solicitudes', administrator: 'Bandeja de solicitudes', auditor: 'Bandeja de solicitudes' }],
    [
      '/staff/requests/a1000002-0000-4000-8000-000000000002',
      { hospital: 'Detalle de la solicitud', logistics: 'Detalle de la solicitud', administrator: 'Detalle de la solicitud', auditor: 'Detalle de la solicitud' },
    ],
    ['/staff/requests/new', { hospital: 'Nueva solicitud de sangre', logistics: 'Registrar solicitud para un hospital' }],
  ] as const;

  it.each(REQUEST_SCREENS)('opens %s to the roles of the contract only', async (path, titles: Partial<Record<string, string>>) => {
    for (const role of ['donor', 'recruitment', 'hospital', 'logistics', 'administrator', 'auditor'] as const) {
      renderApp(path, signedIn(role));
      expect(await heading(titles[role] ?? 'Acceso no autorizado'), role).toBeDefined();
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
    await screen.findByRole('link', { name: 'Ir a mi portal de donante' });

    expect(screen.queryByText(/Olvidaste tu contraseña/)).toBeNull();
  });

  it('offers sign-up to an anonymous visitor', async () => {
    renderApp('/', anonymous);

    fireEvent.click(await screen.findByRole('link', { name: 'Crear cuenta' }));

    expect(await heading('Crea tu cuenta de donante')).toBeDefined();
  });

  it('shows the theme button in the header to an anonymous visitor', async () => {
    renderApp('/', anonymous);

    const toggle = await screen.findByRole('button', { name: 'Tema oscuro' });

    expect(toggle.closest('header')).not.toBeNull();
  });

  it('sends a signed-in user away from sign-up', async () => {
    renderApp('/signup', signedIn('donor'));

    expect(await screen.findByRole('link', { name: 'Ir a mi portal de donante' })).toBeDefined();
  });

  it('shows a not found page for unknown routes', async () => {
    renderApp('/nope', anonymous);

    expect(await heading('Página no encontrada')).toBeDefined();
  });
});
