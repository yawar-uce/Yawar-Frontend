import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient } from '@yawar/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { DonorConsents } from './DonorConsents';

const DATA_PROCESSING = {
  purpose: 'DATA_PROCESSING',
  policyVersion: '2026-1',
  grantedAt: '2026-11-02T10:00:00Z',
};
const COMMUNICATIONS = {
  purpose: 'COMMUNICATIONS',
  policyVersion: '2026-1',
  grantedAt: '2026-12-01T10:00:00Z',
};

const profile = (consents: unknown[]) => ({
  id: '1',
  birthDate: null,
  sex: null,
  weightKg: null,
  phone: null,
  telegramUsername: null,
  preferredChannel: null,
  preferredPointId: null,
  bloodType: null,
  bloodTypeConfirmed: false,
  profileComplete: false,
  missingFields: ['birthDate', 'sex'],
  consents,
});

interface Handlers {
  get?: () => Response;
  post?: () => Response;
}

function renderConsents({ get, post }: Handlers) {
  const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
    if (init?.method === 'POST') return (post ?? (() => new Response(null, { status: 500 })))();
    return (
      get ?? (() => Response.json(profile([DATA_PROCESSING]), { headers: { ETag: '"1"' } }))
    )();
  });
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
  const queryClient = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={auth}>
        <ApiContext.Provider value={api}>
          <MemoryRouter initialEntries={['/donor/consents']}>
            <DonorConsents />
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { auth, fetchMock, queryClient };
}

const postCall = (fetchMock: ReturnType<typeof renderConsents>['fetchMock']) =>
  fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;

const toggleBox = () => screen.findByRole('checkbox', { name: 'Quiero recibir mensajes de campañas' });

afterEach(() => cleanup());

describe('DonorConsents', () => {
  it('shows both purposes: data processing is active without a way to revoke it', async () => {
    renderConsents({});

    expect(await screen.findByRole('heading', { name: 'Tratamiento de datos personales' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Comunicaciones y campañas' })).toBeTruthy();
    expect(screen.getByText(/retirarlo significa eliminar tu cuenta/)).toBeTruthy();
    expect(screen.getByText(/Política 2026-1, aceptado el/)).toBeTruthy();
    // The only control is the communications one.
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(((await toggleBox()) as HTMLInputElement).checked).toBe(false);
  });

  it('grants the communications consent and shows the state the server answers', async () => {
    const { fetchMock, queryClient } = renderConsents({
      post: () =>
        Response.json(profile([DATA_PROCESSING, COMMUNICATIONS]), { headers: { ETag: '"2"' } }),
    });

    fireEvent.click(await toggleBox());

    expect(await screen.findByText('Aceptaste recibir mensajes de campañas.')).toBeTruthy();
    const [url, init] = postCall(fetchMock);
    expect(String(url)).toBe('http://gateway/api/v1/donors/me/consents');
    expect(JSON.parse(init?.body as string)).toEqual({ purpose: 'COMMUNICATIONS', granted: true });
    expect(((await toggleBox()) as HTMLInputElement).checked).toBe(true);
    // The profile edit form reads this ETag next.
    const cached = queryClient.getQueryData<{ etag?: string }>(['donors', 'me']);
    expect(cached?.etag).toBe('"2"');
  });

  it('revokes the communications consent', async () => {
    const { fetchMock } = renderConsents({
      get: () =>
        Response.json(profile([DATA_PROCESSING, COMMUNICATIONS]), { headers: { ETag: '"2"' } }),
      post: () => Response.json(profile([DATA_PROCESSING]), { headers: { ETag: '"3"' } }),
    });

    const box = (await toggleBox()) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);

    expect(await screen.findByText('Ya no recibirás mensajes de campañas.')).toBeTruthy();
    expect(JSON.parse(postCall(fetchMock)[1]?.body as string)).toEqual({
      purpose: 'COMMUNICATIONS',
      granted: false,
    });
    await waitFor(() => expect(((screen.getByRole('checkbox')) as HTMLInputElement).checked).toBe(false));
  });

  it('keeps the control disabled while saving and does not move before the answer', async () => {
    let answer: (response: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      answer = resolve;
    });
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) =>
      init?.method === 'POST'
        ? pending
        : Response.json(profile([DATA_PROCESSING]), { headers: { ETag: '"1"' } }),
    );
    const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
    const auth = { state: { status: 'authenticated', session: { name: 'Ana', roles: ['donor'] } }, login: vi.fn() } as unknown as AuthContextValue;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthContext.Provider value={auth}>
          <ApiContext.Provider value={api}>
            <MemoryRouter>
              <DonorConsents />
            </MemoryRouter>
          </ApiContext.Provider>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    const box = (await toggleBox()) as HTMLInputElement;
    fireEvent.click(box);
    await waitFor(() => expect(box.disabled).toBe(true));
    // No optimistic change: it still shows the server state.
    expect(box.checked).toBe(false);

    answer(Response.json(profile([DATA_PROCESSING, COMMUNICATIONS]), { headers: { ETag: '"2"' } }));
    await waitFor(() => expect(box.disabled).toBe(false));
    expect(box.checked).toBe(true);
  });

  it('asks to retry after a 409 and leaves the state as it was', async () => {
    renderConsents({ post: () => new Response(null, { status: 409 }) });

    fireEvent.click(await toggleBox());

    expect((await screen.findByRole('alert')).textContent).toContain('Inténtalo de nuevo');
    expect(((await toggleBox()) as HTMLInputElement).checked).toBe(false);
  });

  it('explains a 422 on the data processing consent', async () => {
    renderConsents({ post: () => new Response(null, { status: 422 }) });

    fireEvent.click(await toggleBox());

    expect((await screen.findByRole('alert')).textContent).toContain('eliminar tu cuenta');
  });

  it('says the account has no access after a 403 on save', async () => {
    renderConsents({ post: () => new Response(null, { status: 403 }) });

    fireEvent.click(await toggleBox());

    expect((await screen.findByRole('alert')).textContent).toContain('no tiene acceso');
  });

  it('shows the 403 message and no controls when the profile cannot be read', async () => {
    renderConsents({ get: () => new Response(null, { status: 403 }) });

    expect((await screen.findByRole('alert')).textContent).toContain('no tiene acceso');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('offers to sign in again after a 410', async () => {
    const { auth } = renderConsents({ get: () => new Response(null, { status: 410 }) });

    fireEvent.click(await screen.findByRole('button', { name: 'Ingresar de nuevo' }));

    expect(auth.login).toHaveBeenCalledWith('/donor/consents');
  });

  it('shows a loading state, then each purpose in its own card', async () => {
    renderConsents({});

    expect(screen.getByRole('status').textContent).toContain('Cargando tus consentimientos');
    expect(await screen.findByRole('region', { name: 'Tratamiento de datos personales' })).toBeDefined();
    expect(screen.getByRole('region', { name: 'Comunicaciones y campañas' })).toBeDefined();
    expect(screen.queryByText('Cargando tus consentimientos…')).toBeNull();
  });

  it('shows the error state with a retry when the service is down', async () => {
    const { fetchMock } = renderConsents({ get: () => new Response(null, { status: 503, headers: { 'Retry-After': '0' } }) });

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('no está disponible');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeDefined();
  });

  it('keeps the live region on the page and puts the result inside it', async () => {
    renderConsents({
      post: () => Response.json(profile([DATA_PROCESSING, COMMUNICATIONS]), { headers: { ETag: '"2"' } }),
    });
    const box = await toggleBox();
    const region = screen.getByRole('status');
    expect(region.textContent).toBe('');

    fireEvent.click(box);

    await waitFor(() => expect(region.textContent).toBe('Aceptaste recibir mensajes de campañas.'));
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('writes nothing to the browser storage', async () => {
    renderConsents({
      post: () => Response.json(profile([DATA_PROCESSING, COMMUNICATIONS]), { headers: { ETag: '"2"' } }),
    });
    fireEvent.click(await toggleBox());
    await screen.findByText('Aceptaste recibir mensajes de campañas.');

    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
