import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient } from '@yawar/shared';
import { POINT_FIXED } from '@yawar/shared/testing';
import { DONOR_NO_POINT, DONOR_WITH_GONE_POINT, DONOR_WITH_POINT, POINT_GONE_ID } from '@yawar/shared/testing/donors';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { DonorProfile } from './DonorProfile';

// The preferred donation point in the read view of the profile (YAW-248): the name, from one read of that point
// (`GET /donation-points/{id}`, never every page of the list), or what is known when it cannot be named.

const problem = (status: number) => Response.json({ type: 'about:blank', title: 'Not found', status }, { status, headers: { 'Content-Type': 'application/problem+json' } });

function renderProfile(profile: unknown, point: (id: string) => Response | Promise<Response>) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const { pathname } = new URL(String(input));
    if (pathname.startsWith('/api/v1/donation-points/')) return point(decodeURIComponent(pathname.split('/').pop() ?? ''));
    if (pathname === '/api/v1/donation-points') throw new Error('The read view must not read the list of points');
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

const openPoint = () => Response.json(POINT_FIXED, { headers: { ETag: '"1"' } });
const pointReads = (fetchMock: ReturnType<typeof renderProfile>['fetchMock']) =>
  fetchMock.mock.calls.map(([input]) => new URL(String(input)).pathname).filter((path) => path.includes('donation-points'));
const row = async () => {
  const term = await screen.findByText('Punto de donación preferido');
  return term.parentElement as HTMLElement;
};

afterEach(cleanup);

describe('the preferred donation point in «Mi perfil»', () => {
  it('says «Sin preferencia» without a saved point, and does not read any point at all', async () => {
    const { fetchMock } = renderProfile(DONOR_NO_POINT, openPoint);

    expect((await row()).textContent).toContain('Sin preferencia');

    expect(pointReads(fetchMock)).toHaveLength(0);
  });

  it('shows the name of the saved point with its address, from one read of that point', async () => {
    const { fetchMock } = renderProfile(DONOR_WITH_POINT, openPoint);

    const line = await row();

    await within(line).findByText(POINT_FIXED.name);
    expect(within(line).getByText(POINT_FIXED.address)).toBeDefined();
    expect(pointReads(fetchMock)).toEqual([`/api/v1/donation-points/${DONOR_WITH_POINT.preferredPointId}`]);
  });

  it('says «Punto guardado (ya no disponible)» when the point answers 404, without a name', async () => {
    const { fetchMock } = renderProfile(DONOR_WITH_GONE_POINT, () => problem(404));

    const line = await row();

    await within(line).findByText('Punto guardado (ya no disponible)');
    expect(line.textContent).not.toContain(POINT_FIXED.name);
    // A 404 is an answer: it is not asked again.
    expect(pointReads(fetchMock)).toEqual([`/api/v1/donation-points/${POINT_GONE_ID}`]);
  });

  it('says the name could not be loaded when the read fails, and the rest of the profile is still shown', async () => {
    renderProfile(DONOR_WITH_POINT, () => new Response(null, { status: 403 }));

    const line = await row();

    await within(line).findByText('Punto guardado (no pudimos cargar su nombre)');
    expect(screen.getByText('Femenino')).toBeDefined();
  });

  it('says it is loading while the point is read', async () => {
    renderProfile(DONOR_WITH_POINT, () => new Promise<Response>(() => {}));

    expect((await within(await row()).findByText('Cargando…')).textContent).toBe('Cargando…');
  });

  it('adds no live region: the name appears in the list like the rest of the data', async () => {
    renderProfile(DONOR_WITH_POINT, openPoint);
    const line = await row();
    await within(line).findByText(POINT_FIXED.name);

    expect(screen.queryAllByRole('status')).toHaveLength(1);
    expect(line.closest('[role="status"]')).toBeNull();
  });
});
