import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient, type Role } from '@yawar/shared';
import { POINT_FIXED, POINTS_PAGE_ONLY } from '@yawar/shared/testing';
import { INTAKE_NOW, INTAKE_PAGE_ONLY } from '@yawar/shared/testing/intake';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { StaffIntake } from './StaffIntake';

/** The confirmation of a donor's blood type from the reception (YAW-431). */

const ACTION = /^Confirmar tipo de sangre de la cita de las/;
const json = (body: unknown) => Response.json(body);

interface Serve {
  roles?: Role[];
}

function renderIntake({ roles = ['recruitment'] }: Serve = {}) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/v1/donation-points') return json({ ...POINTS_PAGE_ONLY, items: [POINT_FIXED] });
    return json(INTAKE_PAGE_ONLY);
  });
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
  const auth: AuthContextValue = {
    state: { status: 'authenticated', session: { name: 'Rita Reclutadora', roles } },
    login: vi.fn(),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    logout: vi.fn(),
    getToken: vi.fn(),
  };
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  const seen: { href: string; state: unknown } = { href: '', state: null };
  function Spy() {
    const location = useLocation();
    seen.href = `${location.pathname}${location.search}${location.hash}`;
    seen.state = location.state;
    return null;
  }
  render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth}>
        <ApiContext.Provider value={api}>
          <MemoryRouter initialEntries={['/staff/intake']}>
            <Spy />
            <Routes>
              <Route path="/staff/intake" element={<StaffIntake />} />
            </Routes>
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { fetchMock, auth, client, seen };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(INTAKE_NOW));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('StaffIntake: the action to confirm a blood type', () => {
  it('offers it on every line to recruitment, named by the hour and the code of the line', async () => {
    renderIntake();

    const table = await screen.findByRole('table');
    const actions = within(table).queryAllByRole('button', { name: ACTION });

    expect(actions).toHaveLength(INTAKE_PAGE_ONLY.items.length);
    expect(within(table).queryByRole('button', { name: 'Confirmar tipo de sangre de la cita de las 08:00, Código de cita: 0 0 0 0 0 1' })).not.toBeNull();
  });

  it('offers it to no other role', async () => {
    renderIntake({ roles: ['administrator'] });

    const table = await screen.findByRole('table');

    expect(within(table).queryAllByRole('button', { name: ACTION })).toHaveLength(0);
  });

  it('opens a dialog that says which appointment it is about and sends nothing by opening it', async () => {
    const { fetchMock, seen } = renderIntake();
    const table = await screen.findByRole('table');

    fireEvent.click(within(table).getByRole('button', { name: /^Confirmar tipo de sangre de la cita de las 08:00/ }));

    const dialog = await screen.findByRole('dialog', { name: 'Confirmar tipo de sangre' });
    expect(dialog.textContent).toContain('Cita de las 08:00');
    expect(dialog.textContent).toContain('000 001');
    expect(fetchMock.mock.calls.every(([, init]) => (init?.method ?? 'GET') === 'GET')).toBe(true);
    expect(seen.href).toBe('/staff/intake');
    expect(seen.state).toBeNull();
  });
});
