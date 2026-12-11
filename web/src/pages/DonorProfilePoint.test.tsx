import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient } from '@yawar/shared';
import { POINT_FIXED, POINT_TEMPORARY } from '@yawar/shared/testing';
import { DONOR_NO_POINT, DONOR_WITH_GONE_POINT, DONOR_WITH_POINT } from '@yawar/shared/testing/donors';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { DonorProfile } from './DonorProfile';

// The preferred donation point in the read view of the profile (YAW-248): the name, found among the open points, or what is
// known when it cannot be named.

function renderProfile(profile: unknown, points: () => Response | Promise<Response>) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    if (String(input).includes('/api/v1/donation-points')) return points();
    return Response.json(profile, { headers: { ETag: '"3"' } });
  });
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
  const auth: AuthContextValue = {
    state: { status: 'authenticated', session: { name: 'Ana Torres', roles: ['donor'] } },
    login: vi.fn(),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    logout: vi.fn(),
    getToken: vi.fn(),
  };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })}>
      <AuthContext.Provider value={auth}>
        <ApiContext.Provider value={api}>
          <MemoryRouter>
            <DonorProfile />
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { fetchMock };
}

const openPoints = () => Response.json({ page: 0, size: 50, hasNext: false, items: [POINT_FIXED, POINT_TEMPORARY] });
const row = async () => {
  const term = await screen.findByText('Punto de donación preferido');
  return term.parentElement as HTMLElement;
};

afterEach(cleanup);

describe('the preferred donation point in «Mi perfil»', () => {
  it('says «Sin preferencia» without a saved point, and does not read the points at all', async () => {
    const { fetchMock } = renderProfile(DONOR_NO_POINT, openPoints);

    expect((await row()).textContent).toContain('Sin preferencia');

    expect(fetchMock.mock.calls.filter(([input]) => String(input).includes('donation-points'))).toHaveLength(0);
  });

  it('shows the name of the saved point with its address', async () => {
    renderProfile(DONOR_WITH_POINT, openPoints);

    const line = await row();

    await within(line).findByText(POINT_FIXED.name);
    expect(within(line).getByText(POINT_FIXED.address)).toBeDefined();
  });

  it('says «Punto guardado (ya no disponible)» for a point that is not listed any more, without a name', async () => {
    renderProfile(DONOR_WITH_GONE_POINT, openPoints);

    const line = await row();

    await within(line).findByText('Punto guardado (ya no disponible)');
    expect(line.textContent).not.toContain(POINT_FIXED.name);
  });

  it('says the name could not be loaded when the points fail, and the rest of the profile is still shown', async () => {
    renderProfile(DONOR_WITH_POINT, () => new Response(null, { status: 403 }));

    const line = await row();

    await within(line).findByText('Punto guardado (no pudimos cargar su nombre)');
    expect(screen.getByText('Femenino')).toBeDefined();
  });

  it('says it is loading while the points are read', async () => {
    renderProfile(DONOR_WITH_POINT, () => new Promise<Response>(() => {}));

    expect((await within(await row()).findByText('Cargando…')).textContent).toBe('Cargando…');
  });

  it('adds no live region: the name appears in the list like the rest of the data', async () => {
    renderProfile(DONOR_WITH_POINT, openPoints);
    const line = await row();
    await within(line).findByText(POINT_FIXED.name);

    expect(screen.queryAllByRole('status')).toHaveLength(1);
    expect(line.closest('[role="status"]')).toBeNull();
  });
});
