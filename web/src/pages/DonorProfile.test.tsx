import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient } from '@yawar/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { DonorProfile, missingLabels } from './DonorProfile';

const complete = {
  id: '1',
  birthDate: '1995-03-07',
  sex: 'FEMALE',
  weightKg: 62.5,
  phone: '+593990000000',
  telegramUsername: 'yawar_donor',
  preferredChannel: 'TELEGRAM',
  preferredPointId: null,
  bloodType: 'O+',
  bloodTypeConfirmed: true,
  profileComplete: true,
  missingFields: [],
  consents: [],
};

const empty = {
  ...complete,
  birthDate: null,
  sex: null,
  weightKg: null,
  phone: null,
  telegramUsername: null,
  preferredChannel: null,
  bloodType: null,
  bloodTypeConfirmed: false,
  profileComplete: false,
  missingFields: ['birthDate', 'sex', 'somethingNew'],
};

function renderProfile(respond: () => Response, state?: { saved: boolean }) {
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
          <MemoryRouter initialEntries={[{ pathname: '/', state }]}>
            <DonorProfile />
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { auth, fetchMock };
}

const alertText = async () => (await screen.findByRole('alert')).textContent;

afterEach(cleanup);

describe('DonorProfile', () => {
  it('shows every value of a complete profile in a description list and no notice', async () => {
    renderProfile(() => Response.json(complete));

    expect(await screen.findByText('Femenino')).toBeDefined();
    expect(screen.getByText('7 de marzo de 1995')).toBeDefined();
    expect(screen.getByText('62.5 kg')).toBeDefined();
    expect(screen.getByText('+593990000000')).toBeDefined();
    expect(screen.getByText('@yawar_donor')).toBeDefined();
    expect(screen.getByText('Telegram')).toBeDefined();
    expect(screen.getByText('O+ (confirmado por el personal)')).toBeDefined();
    expect(screen.queryByText(/Tu perfil está incompleto/)).toBeNull();
  });

  it('shows "Sin registrar" for empty values and names the missing mandatory fields', async () => {
    renderProfile(() => Response.json(empty));

    const notice = await screen.findByText(/Tu perfil está incompleto/);
    expect(notice.textContent).toContain('falta fecha de nacimiento y sexo');
    expect(notice.textContent).not.toContain('somethingNew');
    expect(screen.getAllByText('Sin registrar')).toHaveLength(7);
  });

  it('says when the blood type is declared but not confirmed', async () => {
    renderProfile(() =>
      Response.json({ ...complete, bloodType: 'A-', bloodTypeConfirmed: false }),
    );

    expect(await screen.findByText('A- (declarado, sin confirmar)')).toBeDefined();
  });

  it('moves the focus to the heading and stores nothing in the browser', async () => {
    renderProfile(() => Response.json(complete));

    await screen.findByText('Femenino');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 })));
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it.each([
    [403, 'no tiene acceso'],
    [410, 'fue eliminada'],
    [422, 'No tenemos tu consentimiento'],
  ])('explains a %i without retrying', async (status, text) => {
    const { fetchMock } = renderProfile(() => new Response(null, { status }));

    expect(await alertText()).toContain(text);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('asks to sign in again after a 410', async () => {
    const { auth } = renderProfile(() => new Response(null, { status: 410 }));

    fireEvent.click(await screen.findByRole('button', { name: 'Ingresar de nuevo' }));

    expect(auth.login).toHaveBeenCalledWith('/donor/profile');
  });

  it('retries once and offers a manual retry when the service is down', async () => {
    const { fetchMock } = renderProfile(() => new Response(null, { status: 503, headers: { 'Retry-After': '0' } }));

    expect(await alertText()).toContain('no está disponible');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await vi.waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(2));
  });
});

describe('DonorProfile states', () => {
  it('shows a loading state until the profile arrives', async () => {
    renderProfile(() => Response.json(complete));

    expect(screen.getByText(/Cargando/).closest('[role="status"]')).not.toBeNull();
    await screen.findByText('Femenino');
    expect(screen.queryByText('Cargando tu perfil…')).toBeNull();
  });

  it('shows the error state with its title, the reason and the way out', async () => {
    renderProfile(() => new Response(null, { status: 403 }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('No pudimos cargar tu perfil');
    expect(alert.textContent).toContain('no tiene acceso');
    expect(screen.queryByRole('link', { name: 'Editar mis datos' })).toBeNull();
  });

  it('shows the incomplete notice as a static message, not a live region, and keeps the page usable', async () => {
    renderProfile(() => Response.json(empty));

    const notice = (await screen.findByText(/Tu perfil está incompleto/)).closest('.ui-alert') as HTMLElement;
    expect(notice.hasAttribute('role')).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('link', { name: 'Editar mis datos' })).toBeDefined();
  });

  it('tells how old the data is when the gateway sends X-Data-Age', async () => {
    renderProfile(() => Response.json(complete, { headers: { 'X-Data-Age': '45' } }));

    expect(await screen.findByText('Actualizado hace 45 s.')).toBeDefined();
    expect(screen.getByText('Actualizado hace 45 s.').getAttribute('role')).toBe('status');
  });

  it('lists the data in a card with the account actions and keeps the three links', async () => {
    renderProfile(() => Response.json(complete));

    const card = await screen.findByRole('region', { name: 'Mis datos' });
    expect(card.querySelectorAll('dl dt')).toHaveLength(8);
    expect(screen.getByRole('link', { name: 'Mis consentimientos' }).getAttribute('href')).toBe('/donor/consents');
    expect(screen.getByRole('link', { name: 'Descargar mis datos' }).getAttribute('href')).toBe('/donor/export');
  });
});

describe('missingLabels', () => {
  it('maps known fields and drops unknown ones', () => {
    expect(missingLabels(['sex', 'x', 'birthDate'])).toEqual(['sexo', 'fecha de nacimiento']);
  });
});

describe('DonorProfile edit link', () => {
  it('links to the edit form', async () => {
    renderProfile(() => Response.json(complete));

    const link = await screen.findByRole('link', { name: 'Editar mis datos' });

    expect(link.getAttribute('href')).toBe('/donor/profile/edit');
    expect(screen.queryByText('Cambios guardados.')).toBeNull();
  });

  it('announces the saved changes in a status region that was already mounted', async () => {
    renderProfile(() => Response.json(complete), { saved: true });

    const region = (await screen.findAllByRole('status'))[0] as HTMLElement;
    expect(region.textContent).toBe('');
    expect(await screen.findByText('Cambios guardados.')).toBeDefined();
    expect(screen.getByText('Cambios guardados.').closest('[role="status"]')).toBe(region);
    expect(region.querySelector('.ui-alert')?.hasAttribute('role')).toBe(false);
  });
});

describe('DonorProfile delete link', () => {
  it('links to the account deletion screen', async () => {
    renderProfile(() => Response.json(complete));

    const link = await screen.findByRole('link', { name: 'Eliminar mi cuenta' });

    expect(link.getAttribute('href')).toBe('/donor/delete-account');
  });
});
