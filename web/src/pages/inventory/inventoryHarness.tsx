import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient, type Role } from '@yawar/shared';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { vi } from 'vitest';
import { ApiContext } from '../../api/context';
import { AuthContext, type AuthContextValue } from '../../auth/context';

/**
 * Test harness of the inventory screens: renders them, signed in with some roles, over the `fetch` a test gives (the simulated
 * API of @yawar/shared/testing/inventoryBackend), through the real API client. Imported by *.test.tsx files only.
 */

/** Shows where the router is, so a test can read the address as text: «Dirección: /staff/inventory/units?estado=…». */
function Address() {
  const location = useLocation();
  return <p>Dirección: {location.pathname + location.search}</p>;
}

export function renderScreens(routes: ReadonlyArray<{ path: string; element: ReactNode }>, entry: string, fetch: typeof globalThis.fetch, roles: readonly Role[]) {
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch });
  const auth: AuthContextValue = {
    state: { status: 'authenticated', session: { name: 'Persona de prueba', roles: [...roles] } },
    login: vi.fn(),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    logout: vi.fn(),
    getToken: vi.fn(),
  };
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  const view = render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth}>
        <ApiContext.Provider value={api}>
          <MemoryRouter initialEntries={[entry]}>
            <Address />
            <Routes>
              {routes.map((route) => (
                <Route key={route.path} path={route.path} element={route.element} />
              ))}
              <Route path="*" element={<p>Otra pantalla</p>} />
            </Routes>
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { auth, client, view };
}
