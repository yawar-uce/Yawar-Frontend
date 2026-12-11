import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient } from '@yawar/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { DonorDeleteAccount } from './DonorDeleteAccount';

const EMAIL = 'ana.torres@example.test';

const deleted = () => new Response(null, { status: 204 });

const problem = (status: number) =>
  new Response(JSON.stringify({ title: 'x', status }), {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(cleanup);

interface Options {
  answer?: () => Response | Promise<Response>;
  /** `null` renders a session without email (undefined would pick the default). */
  email?: string | null;
  logout?: () => Promise<void>;
}

function renderPage(options: Options = {}) {
  const answer = options.answer ?? deleted;
  const email = options.email === undefined ? EMAIL : options.email;
  const fetchMock = vi.fn<typeof fetch>(async () => answer());
  const api = createApiClient({
    baseUrl: 'http://gateway',
    getToken: async () => 'jwt',
    fetch: fetchMock,
  });
  const logout = vi.fn(options.logout ?? (async () => undefined));
  const login = vi.fn();
  const auth: AuthContextValue = {
    state: {
      status: 'authenticated',
      session: { name: 'Ana Torres', email: email ?? undefined, roles: ['donor'] },
    },
    login,
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    logout,
    getToken: vi.fn(),
  };
  const queryClient = new QueryClient();
  queryClient.setQueryData(['donors', 'me'], { data: { id: 'seeded' } });
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={auth}>
        <ApiContext.Provider value={api}>
          <MemoryRouter initialEntries={['/donor/delete-account']}>
            <Routes>
              <Route path="/donor/delete-account" element={<DonorDeleteAccount />} />
              <Route path="/" element={<p>Inicio de Yawar</p>} />
            </Routes>
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { fetchMock, logout, login, queryClient };
}

const button = () => screen.getByRole('button', { name: 'Eliminar mi cuenta definitivamente' });
/** The failure notice takes the focus and has no live role: it is announced once, by the focus. */
const findFailure = async () => {
  const notice = await waitFor(() => {
    const found = document.querySelector<HTMLElement>('.ui-alert--danger[tabindex="-1"]');
    if (!found) throw new Error('no failure notice yet');
    return found;
  });
  expect(notice.hasAttribute('role')).toBe(false);
  return notice;
};
const emailInput = () => screen.getByLabelText(/escribe el correo de tu cuenta/i) as HTMLInputElement;
const checkbox = () => screen.getByLabelText('Entiendo que es irreversible') as HTMLInputElement;

function fillConfirmation(typed: string = EMAIL) {
  fireEvent.change(emailInput(), { target: { value: typed } });
  fireEvent.click(checkbox());
}

describe('DonorDeleteAccount', () => {
  it('warns that it is immediate and irreversible and says what goes and what stays', () => {
    renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Eliminar mi cuenta' })).toBeDefined();
    expect(screen.getByText('Esta acción es inmediata e irreversible')).toBeDefined();
    expect(screen.getByText(/no podremos recuperarla/i)).toBeDefined();
    expect(screen.getByText('Qué se elimina')).toBeDefined();
    expect(screen.getByText('Qué se conserva')).toBeDefined();
    const download = screen.getByRole('link', { name: /descargar una copia de tus datos/i });
    expect(download.getAttribute('href')).toBe('/donor/export');
  });

  it('shows the irreversible warning as a static danger notice that describes the form', () => {
    renderPage();

    const notice = screen.getByText('Esta acción es inmediata e irreversible').closest('.ui-alert') as HTMLElement;
    expect(notice.classList.contains('ui-alert--danger')).toBe(true);
    expect(notice.hasAttribute('role')).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'Esta acción es inmediata e irreversible' })).toBeDefined();
    const form = button().closest('form') as HTMLFormElement;
    expect(form.getAttribute('aria-describedby')).toBe('delete-warning');
  });

  it('uses a danger button, disabled until the confirmation is complete', () => {
    renderPage();

    expect(button().classList.contains('ui-button--danger')).toBe(true);
    expect((button() as HTMLButtonElement).disabled).toBe(true);
  });

  it('moves the focus to the heading', () => {
    renderPage();

    expect(document.activeElement).toBe(
      screen.getByRole('heading', { level: 1, name: 'Eliminar mi cuenta' }),
    );
  });

  it('keeps the button disabled until the email matches and the box is ticked', () => {
    renderPage();
    expect(button().hasAttribute('disabled')).toBe(true);

    fillConfirmation('otra@example.test');
    expect(button().hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(/todavía no coincide/i)).toBeDefined();

    fireEvent.change(emailInput(), { target: { value: EMAIL } });
    expect(screen.getByText('El correo coincide.')).toBeDefined();
    expect(button().hasAttribute('disabled')).toBe(false);

    fireEvent.click(checkbox());
    expect(button().hasAttribute('disabled')).toBe(true);
  });

  it('ignores case and surrounding spaces in the typed email', () => {
    renderPage();

    fillConfirmation(`  ${EMAIL.toUpperCase()} `);

    expect(button().hasAttribute('disabled')).toBe(false);
  });

  it('does not print or prefill the email of the account', () => {
    renderPage();

    expect(emailInput().value).toBe('');
    expect(emailInput().placeholder).toBe('Escribe tu correo');
    expect(document.body.textContent).not.toContain(EMAIL);
  });

  it('has no note about the deletion being unavailable and is enabled from the start', () => {
    renderPage();

    expect(screen.queryByText(/próxima versión/i)).toBeNull();
    expect(emailInput().disabled).toBe(false);
    expect(checkbox().disabled).toBe(false);
  });

  it('never enables the button when the session has no email', () => {
    renderPage({ email: null });

    expect(screen.getByRole('alert').textContent).toContain('No pudimos leer el correo');
    fillConfirmation();
    expect(button().hasAttribute('disabled')).toBe(true);
  });

  it('deletes with DELETE and the typed email, then clears the cache, signs out and goes home', async () => {
    const { fetchMock, logout, queryClient } = renderPage();

    fillConfirmation(` ${EMAIL} `);
    fireEvent.click(button());

    await waitFor(() => expect(screen.getByText('Inicio de Yawar')).toBeDefined());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('http://gateway/api/v1/donors/me');
    expect(init?.method).toBe('DELETE');
    expect(init?.body).toBe(JSON.stringify({ email: EMAIL }));
    expect(logout).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(['donors', 'me'])).toBeUndefined();
  });

  it('still goes home when the sign-out fails', async () => {
    const { queryClient } = renderPage({
      logout: async () => {
        throw new Error('logout failed');
      },
    });

    fillConfirmation();
    fireEvent.click(button());

    await waitFor(() => expect(screen.getByText('Inicio de Yawar')).toBeDefined());
    expect(queryClient.getQueryData(['donors', 'me'])).toBeUndefined();
  });

  it('sends one request when the form is submitted twice and shows it is busy', async () => {
    let release: () => void = () => undefined;
    const pending = new Promise<Response>((resolve) => {
      release = () => resolve(deleted());
    });
    const { fetchMock } = renderPage({ answer: () => pending });

    fillConfirmation();
    const form = button().closest('form') as HTMLFormElement;
    fireEvent.submit(form);
    fireEvent.submit(form);

    // While the request runs the button reads "Eliminando…", so it is found by either label.
    const busyButton = () =>
      screen.getByRole('button', { name: /eliminando|eliminar mi cuenta definitivamente/i });
    await waitFor(() => expect(busyButton().getAttribute('aria-busy')).toBe('true'));
    expect(busyButton().hasAttribute('disabled')).toBe(true);
    expect(emailInput().disabled).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    release();
    await waitFor(() => expect(screen.getByText('Inicio de Yawar')).toBeDefined());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('answers a 422 with a generic message that does not reveal any email and keeps the account', async () => {
    const { logout, queryClient } = renderPage({ answer: () => problem(422) });

    // The server may disagree with the client (e.g. another normalization): the button is enabled here.
    fillConfirmation();
    fireEvent.click(button());

    const alert = await findFailure();
    expect(alert.textContent).toContain('No pudimos confirmar el correo');
    expect(alert.textContent).not.toContain(EMAIL);
    expect(document.body.textContent).not.toContain(EMAIL);
    expect(logout).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(['donors', 'me'])).toBeDefined();
    expect(screen.queryByText('Inicio de Yawar')).toBeNull();
  });

  it('says the account cannot be deleted here on a 403', async () => {
    renderPage({ answer: () => problem(403) });

    fillConfirmation();
    fireEvent.click(button());

    const alert = await findFailure();
    expect(alert.textContent).toContain('Esta cuenta no se puede eliminar desde Yawar');
  });

  it.each([409, 503])('says nothing was deleted on a %i and lets the donor repeat it', async (status) => {
    let calls = 0;
    const { fetchMock, logout } = renderPage({
      answer: () => (++calls === 1 ? problem(status) : deleted()),
    });

    fillConfirmation();
    fireEvent.click(button());

    const alert = await findFailure();
    expect(alert.textContent).toContain('Nada se eliminó');
    await waitFor(() => expect(document.activeElement).toBe(alert));
    expect(button().hasAttribute('disabled')).toBe(false);
    expect(logout).not.toHaveBeenCalled();

    fireEvent.click(button());
    await waitFor(() => expect(screen.getByText('Inicio de Yawar')).toBeDefined());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('offers to sign in again after a 401', async () => {
    const { login } = renderPage({ answer: () => problem(401) });

    fillConfirmation();
    fireEvent.click(button());

    await findFailure();
    fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));
    expect(login).toHaveBeenCalledWith('/donor');
  });

  it('shows a retry message when the gateway cannot be reached', async () => {
    renderPage({
      answer: () => {
        throw new TypeError('network');
      },
    });

    fillConfirmation();
    fireEvent.click(button());

    const alert = await findFailure();
    expect(alert.textContent).toContain('No pudimos completar la eliminación');
    expect(button().hasAttribute('disabled')).toBe(false);
  });

  it('writes nothing to the browser storage', async () => {
    renderPage();

    fillConfirmation();
    fireEvent.click(button());
    await waitFor(() => expect(screen.getByText('Inicio de Yawar')).toBeDefined());

    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('never mentions the Keycloak delete_account action', () => {
    renderPage();

    expect(document.body.innerHTML).not.toContain('kc_action');
    expect(document.body.innerHTML).not.toContain('delete_account');
  });
});
