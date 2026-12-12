import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient } from '@yawar/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { DonorHome } from './DonorHome';

const profile = {
  id: '1',
  profileComplete: false,
  consents: [
    { purpose: 'DATA_PROCESSING', policyVersion: '2026-1', grantedAt: '2026-11-26T12:00:00Z' },
  ],
};

function renderHome(respond: () => Response) {
  const fetchMock = vi.fn<typeof fetch>(async () => respond());
  const api = createApiClient({
    baseUrl: 'http://gateway',
    getToken: async () => 'jwt',
    fetch: fetchMock,
  });
  const auth: AuthContextValue = {
    state: { status: 'authenticated', session: { name: 'Ana Torres', roles: ['donor'] } },
    login: vi.fn(),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    logout: vi.fn(),
    getToken: vi.fn(),
  };
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })}
    >
      <AuthContext.Provider value={auth}>
        <ApiContext.Provider value={api}>
          <MemoryRouter>
            <DonorHome />
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { auth, fetchMock };
}

const alertText = async () => (await screen.findByRole('alert')).textContent;

afterEach(cleanup);

describe('DonorHome', () => {
  it('shows the active consents and a non-blocking incomplete profile notice', async () => {
    renderHome(() => Response.json(profile));

    expect(screen.getByRole('status').textContent).toBe('Cargando tu perfil…');
    expect((await screen.findByRole('listitem')).textContent).toContain(
      'Tratamiento de datos personales: política 2026-1',
    );
    expect(screen.getByText(/Tu perfil está incompleto/)).toBeDefined();
    // The notice is not a live region: with no freshness line there is no status left once loading is gone.
    expect(screen.queryByText('Cargando tu perfil…')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('hides the incomplete profile notice after "Más tarde" without storing anything', async () => {
    renderHome(() => Response.json(profile));

    expect(await screen.findByText(/Tu perfil está incompleto/)).toBeDefined();
    expect(screen.getByRole('link', { name: 'Ver mi perfil' }).getAttribute('href')).toBe(
      '/donor/profile',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Más tarde' }));

    expect(screen.queryByText(/Tu perfil está incompleto/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Mi perfil' })).toBeDefined();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('asks to sign in again when the account was deleted after this sign-in', async () => {
    const { auth } = renderHome(() => new Response(null, { status: 410 }));

    expect(await alertText()).toContain('fue eliminada');
    fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));
    expect(auth.login).toHaveBeenCalledWith('/donor');
  });

  it('hides the notice for a complete profile and tells the age of degraded data', async () => {
    renderHome(() =>
      Response.json({ ...profile, profileComplete: true }, { headers: { 'X-Data-Age': '30' } }),
    );

    expect(await screen.findByText('Actualizado hace 30 s.')).toBeDefined();
    expect(screen.queryByText(/Tu perfil está incompleto/)).toBeNull();
  });

  it('retries once and offers a manual retry when the service is down', async () => {
    const { fetchMock } = renderHome(() => new Response(null, { status: 503, headers: { 'Retry-After': '0' } }));

    expect(await alertText()).toContain('no está disponible');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await vi.waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(2));
  });

  it.each([
    [403, 'no tiene acceso'],
    [422, 'No tenemos tu consentimiento'],
  ])('explains a %i without retrying', async (status, text) => {
    const { fetchMock } = renderHome(() => new Response(null, { status }));

    expect(await alertText()).toContain(text);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('asks to sign in again when the token is refused', async () => {
    const { auth } = renderHome(() => new Response(null, { status: 401 }));

    fireEvent.click(await screen.findByRole('button', { name: 'Ingresar de nuevo' }));

    expect(auth.login).toHaveBeenCalledWith('/donor');
  });

  it('explains the rate limit', async () => {
    renderHome(() => new Response(null, { status: 429, headers: { 'Retry-After': '0' } }));

    expect(await alertText()).toContain('demasiadas solicitudes');
  });
});

describe('DonorHome next donation', () => {
  it('says from which day the donor may donate again while the interval runs', async () => {
    renderHome(() => Response.json({ ...profile, nextEligibleDate: '2027-03-04' }));

    expect(await screen.findByText(/^Podrás donar de nuevo desde el .*4 de marzo de 2027\.$/)).toBeDefined();
  });

  it('says nothing about it when the donor may donate now', async () => {
    renderHome(() => Response.json({ ...profile, nextEligibleDate: null }));

    await screen.findByText('Consentimientos activos');
    expect(screen.queryByText(/Podrás donar de nuevo/)).toBeNull();
  });
});

describe('DonorHome notice actions', () => {
  it('offers to complete the profile now, on the edit form', async () => {
    renderHome(() => Response.json(profile));

    const link = await screen.findByRole('link', { name: 'Completar ahora' });

    expect(link.getAttribute('href')).toBe('/donor/profile/edit');
  });
});

describe('DonorHome dashboard', () => {
  it('greets the donor under the h1 and offers each task as a card', async () => {
    renderHome(() => Response.json(profile));

    expect(screen.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeDefined();
    expect(screen.getByText('Hola, Ana Torres.')).toBeDefined();
    await screen.findByRole('listitem');

    for (const [name, href] of [
      ['Mi perfil', '/donor/profile'],
      ['Mis consentimientos', '/donor/consents'],
      ['Descargar mis datos', '/donor/export'],
      ['Eliminar mi cuenta', '/donor/delete-account'],
      ['Mis citas', '/donor/appointments'],
    ]) {
      expect(screen.getByRole('link', { name }).getAttribute('href')).toBe(href);
      expect(screen.getByRole('heading', { level: 2, name })).toBeDefined();
    }
  });

  it('has no task left as "Próximamente": every card of the donor opens a screen', async () => {
    renderHome(() => Response.json(profile));
    await screen.findByRole('listitem');

    expect(screen.queryByText('Próximamente')).toBeNull();
    expect(screen.getByRole('link', { name: 'Mis citas' }).getAttribute('href')).toBe('/donor/appointments');
  });

  it('links the donation points card to its screen', async () => {
    renderHome(() => Response.json(profile));
    await screen.findByRole('listitem');

    expect(screen.getByRole('link', { name: 'Puntos de donación' }).getAttribute('href')).toBe('/donor/points');
  });

  it('shows no cards while the profile loads or when it fails', async () => {
    renderHome(() => new Response(null, { status: 403 }));

    expect(screen.queryByRole('link', { name: 'Mi perfil' })).toBeNull();
    await alertText();
    expect(screen.queryByRole('link', { name: 'Mi perfil' })).toBeNull();
  });

  it('says there are no active consents instead of showing an empty list', async () => {
    renderHome(() => Response.json({ ...profile, consents: [] }));

    expect(await screen.findByText('No tienes consentimientos activos')).toBeDefined();
    expect(screen.queryByRole('listitem')).toBeNull();
  });
});
