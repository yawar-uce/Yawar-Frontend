import { createApiClient } from '@yawar/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { DonorExport } from './DonorExport';

const FILE_NAME = 'yawar-my-data-2026-12-09.json';

const file = () =>
  new Response('{"profile":{},"consents":[]}', {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="${FILE_NAME}"`,
    },
  });

const problem = (status: number) =>
  new Response(JSON.stringify({ title: 'x', status }), {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  });

let create: ReturnType<typeof vi.fn>;
let revoke: ReturnType<typeof vi.fn>;
let downloads: string[];

beforeEach(() => {
  create = vi.fn(() => 'blob:fake');
  revoke = vi.fn();
  Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
  downloads = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push(this.download);
  });
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderExport(answer: () => Response | Promise<Response> = file) {
  const fetchMock = vi.fn<typeof fetch>(async () => answer());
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
    <AuthContext.Provider value={auth}>
      <ApiContext.Provider value={api}>
        <MemoryRouter initialEntries={['/donor/export']}>
          <DonorExport />
        </MemoryRouter>
      </ApiContext.Provider>
    </AuthContext.Provider>,
  );
  return { auth, fetchMock };
}

const button = () => screen.getByRole('button', { name: 'Descargar mis datos' });

describe('DonorExport', () => {
  it('explains the file, focuses the heading and asks nothing on load', () => {
    const { fetchMock } = renderExport();

    const heading = screen.getByRole('heading', { level: 1, name: 'Descargar mis datos' });
    expect(document.activeElement).toBe(heading);
    expect(screen.getByText(/el correo y el nombre de tu cuenta/)).toBeTruthy();
    expect(screen.getByText(/Guárdalo en un lugar seguro/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('downloads once on click with the name the API gave and revokes the URL', async () => {
    const { fetchMock } = renderExport();

    fireEvent.click(button());

    expect(await screen.findByText('La descarga comenzó.')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('http://gateway/api/v1/donors/me/export');
    expect(init?.method ?? 'GET').toBe('GET');
    expect(downloads).toEqual([FILE_NAME]);
    expect(create).toHaveBeenCalledTimes(1);
    expect(revoke).toHaveBeenCalledWith('blob:fake');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('marks the button busy and aria-disabled, keeps its focus and ignores a second click', async () => {
    let release: (response: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const { fetchMock } = renderExport(() => pending);

    button().focus();
    fireEvent.click(button());

    const busy = await screen.findByRole('button', { name: 'Preparando el archivo…' });
    expect((busy as HTMLButtonElement).disabled).toBe(false);
    expect(busy.getAttribute('aria-disabled')).toBe('true');
    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect(document.activeElement).toBe(busy);
    fireEvent.click(busy);
    fireEvent.click(busy);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    release(file());
    await waitFor(() => expect(button().getAttribute('aria-busy')).toBeNull());
    expect(button().getAttribute('aria-disabled')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(downloads).toEqual([FILE_NAME]);
  });

  it('shows the privacy warning as a static notice, not a live region', () => {
    renderExport();

    const notice = screen.getByText(/Guárdalo en un lugar seguro/).closest('.ui-alert') as HTMLElement;
    expect(notice.hasAttribute('role')).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('announces the start of the download through a live region that was already there', async () => {
    renderExport();
    const region = screen.getByRole('status');
    expect(region.textContent).toBe('');

    fireEvent.click(button());

    await waitFor(() => expect(region.textContent).toBe('La descarga comenzó.'));
  });

  it('tells a donor without profile to open it first', async () => {
    renderExport(() => problem(404));

    fireEvent.click(button());

    expect((await screen.findByRole('alert')).textContent).toMatch(/abre Mi perfil primero/);
    expect(screen.getByRole('link', { name: 'Abrir mi perfil' }).getAttribute('href')).toBe(
      '/donor/profile',
    );
    expect(downloads).toEqual([]);
    expect(create).not.toHaveBeenCalled();
  });

  it('says the account has no donor access on 403', async () => {
    renderExport(() => new Response(null, { status: 403 }));

    fireEvent.click(button());

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Tu cuenta no tiene acceso al portal del donante.',
    );
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });

  it('offers to sign in again on 401', async () => {
    const { auth } = renderExport(() => new Response(null, { status: 401 }));

    fireEvent.click(button());

    expect((await screen.findByRole('alert')).textContent).toContain('Tu sesión expiró.');
    fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));
    expect(auth.login).toHaveBeenCalledWith('/donor/export');
  });

  it('offers to retry on a server error and works the second time', async () => {
    const answers = [() => problem(503), file];
    const { fetchMock } = renderExport(() => answers.shift()!());

    fireEvent.click(button());
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('La descarga comenzó.')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the retry message, not the success one, when saving the file fails', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
      throw new Error('cannot save');
    });
    renderExport();

    fireEvent.click(button());

    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(screen.queryByText('La descarga comenzó.')).toBeNull();
    expect(screen.getByRole('alert').textContent).not.toContain('cannot save');
    expect(revoke).toHaveBeenCalledWith('blob:fake');
  });
});
