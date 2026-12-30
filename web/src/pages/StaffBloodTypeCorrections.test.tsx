import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient } from '@yawar/shared';
import { PENDING_CORRECTIONS } from '@yawar/shared/testing/donors';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { StaffBloodTypeCorrections } from './StaffBloodTypeCorrections';

/** The list of the donors who asked recruitment to review a confirmed blood type, and its confirmation (YAW-431). */

const [FIRST] = PENDING_CORRECTIONS;

function renderList(list: () => Response = () => Response.json(PENDING_CORRECTIONS)) {
  const fetchMock = vi.fn<typeof fetch>(async (_input, init) => (init?.method === 'PUT' ? new Response(null, { status: 204 }) : list()));
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
  const auth: AuthContextValue = {
    state: { status: 'authenticated', session: { name: 'Rita Reclutadora', roles: ['recruitment'] } },
    login: vi.fn(),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    logout: vi.fn(),
    getToken: vi.fn(),
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const seen = { href: '', state: null as unknown };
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
          <MemoryRouter initialEntries={['/staff/blood-type-corrections']}>
            <Spy />
            <Routes>
              <Route path="/staff/blood-type-corrections" element={<StaffBloodTypeCorrections />} />
            </Routes>
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  const calls = (method: string) => fetchMock.mock.calls.filter(([, init]) => (init?.method ?? 'GET') === method);
  return { fetchMock, client, seen, calls };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

describe('StaffBloodTypeCorrections: the list', () => {
  it('reads the open requests once and lists them oldest first, each with its date and its donor', async () => {
    const { calls } = renderList();

    const list = await screen.findByRole('list', { name: 'Solicitudes de corrección' });
    const items = within(list).getAllByRole('listitem');

    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('Pedida el 13 de diciembre de 2026, 10:00');
    expect(items[0].textContent).toContain(`Donante ${FIRST.donorId}`);
    expect(items[1].textContent).toContain('Pedida el 14 de diciembre de 2026, 08:30');
    expect(within(items[0]).getByRole('button', { name: 'Revisar el tipo de sangre de la solicitud del 13 de diciembre de 2026, 10:00' })).toBeDefined();
    expect(calls('GET')).toHaveLength(1);
    expect(String(calls('GET')[0][0])).toBe('http://gateway/api/v1/donors/blood-type-corrections');
    expect(screen.getByRole('status').textContent).toBe('2 solicitudes pendientes');
  });

  it('says so when nobody asked', async () => {
    renderList(() => Response.json([]));

    expect(await screen.findByText('No hay solicitudes pendientes')).toBeDefined();
    expect(screen.queryByRole('list', { name: 'Solicitudes de corrección' })).toBeNull();
  });

  it('explains a failed read and reads again on «Reintentar»', async () => {
    let fail = true;
    const { calls } = renderList(() => (fail ? new Response(null, { status: 503 }) : Response.json(PENDING_CORRECTIONS)));

    // A 503 is read once more by itself, a second later, before the screen gives up.
    expect(await screen.findByText('No pudimos cargar las solicitudes', undefined, { timeout: 5_000 })).toBeDefined();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('list', { name: 'Solicitudes de corrección' })).toBeDefined();
    expect(calls('GET').length).toBeGreaterThanOrEqual(2);
  });
});

describe('StaffBloodTypeCorrections: the confirmation of a request', () => {
  it('confirms the type of the donor of the request, reads the list again and keeps the type nowhere', async () => {
    const { calls, client, seen } = renderList();
    const log = [vi.spyOn(console, 'log'), vi.spyOn(console, 'info'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error'), vi.spyOn(console, 'debug')];

    fireEvent.click(await screen.findByRole('button', { name: /^Revisar el tipo de sangre de la solicitud del 13 de diciembre de 2026/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Confirmar tipo de sangre' });
    expect(dialog.textContent).toContain('Solicitud del 13 de diciembre de 2026, 10:00');
    expect(calls('PUT')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('radio', { name: /^AB- / }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continuar' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sí, confirmar AB-' }));

    await waitFor(() => expect(calls('PUT')).toHaveLength(1));
    const [url, init] = calls('PUT')[0];
    expect(String(url)).toBe(`http://gateway/api/v1/donors/${FIRST.donorId}/blood-type`);
    expect(init?.body).toBe('{"bloodType":"AB-"}');
    await waitFor(() => expect(calls('GET').length).toBeGreaterThanOrEqual(2));
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Cerrar' }));

    expect(await screen.findByText('Tipo de sangre confirmado. Desde ahora el donante no puede cambiarlo.')).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    // Health data: not in the address, the router, the storages, the cache of the queries nor the console.
    expect(seen.href).toBe('/staff/blood-type-corrections');
    expect(seen.state).toBeNull();
    expect(sessionStorage.length + localStorage.length).toBe(0);
    expect(JSON.stringify(client.getQueryCache().getAll().map((query) => [query.queryKey, query.state.data]))).not.toContain('AB-');
    expect(JSON.stringify(client.getMutationCache().getAll().map((mutation) => mutation.state))).not.toContain('AB-');
    for (const spy of log) expect(JSON.stringify(spy.mock.calls)).not.toContain('AB-');
    expect(document.body.textContent).not.toContain('AB-');
  });

  it('closes without a notice when nothing was confirmed', async () => {
    const { calls } = renderList();

    fireEvent.click(await screen.findByRole('button', { name: /^Revisar el tipo de sangre de la solicitud del 14 de diciembre de 2026/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Confirmar tipo de sangre' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText(/Tipo de sangre confirmado/)).toBeNull();
    expect(calls('PUT')).toHaveLength(0);
  });
});
