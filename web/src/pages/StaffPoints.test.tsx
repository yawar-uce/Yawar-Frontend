import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient } from '@yawar/shared';
import {
  POINT_CLOSED,
  POINT_FIXED,
  POINT_NO_SLOTS,
  POINT_SECOND_PAGE,
  POINT_TEMPORARY,
  POINTS_PAGE_EMPTY,
  POINTS_PAGE_FIRST,
  POINTS_PAGE_LAST,
  POINTS_PAGE_ONLY,
  PROBLEM_BUSY,
} from '@yawar/shared/testing';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { StaffPoints } from './StaffPoints';

type Answer = Response | (() => Response);

/** Serves the pages of the points by their `page` query, like the gateway. */
function renderPoints(
  answer: (page: number) => Answer,
  { state, client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } }) }: { state?: unknown; client?: QueryClient } = {},
) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const result = answer(Number(new URL(String(input)).searchParams.get('page')));
    return typeof result === 'function' ? result() : result;
  });
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
  const auth: AuthContextValue = {
    state: { status: 'authenticated', session: { name: 'Rita Reclutadora', roles: ['recruitment'] } },
    login: vi.fn(),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    logout: vi.fn(),
    getToken: vi.fn(),
  };
  render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth}>
        <ApiContext.Provider value={api}>
          <MemoryRouter initialEntries={[{ pathname: '/staff/points', state }]}>
            <Routes>
              <Route path="/staff/points" element={<StaffPoints />} />
            </Routes>
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { fetchMock, auth };
}

const page = (body: unknown, headers: Record<string, string> = {}) => Response.json(body, { headers });
const problem = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json', ...headers } });
const pages = (index: number) => page(index === 0 ? POINTS_PAGE_FIRST : POINTS_PAGE_LAST);

/** A narrow screen: the media query of the table does not match. */
function narrowScreen() {
  window.matchMedia = vi.fn((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

afterEach(() => {
  cleanup();
  // @ts-expect-error jsdom has no matchMedia: remove what a test installed
  delete window.matchMedia;
});

describe('StaffPoints', () => {
  it('lists the open points in a table with their data, and focuses the title', async () => {
    renderPoints(() => page(POINTS_PAGE_ONLY));

    const heading = screen.getByRole('heading', { level: 1, name: 'Gestión de puntos' });
    expect(document.activeElement).toBe(heading);
    const table = await screen.findByRole('table', { name: 'Puntos de donación abiertos' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(1 + POINTS_PAGE_ONLY.items.length);

    const fixed = within(rows[1]);
    expect(fixed.getByRole('rowheader', { name: /Cruz Roja Quito/ })).toBeDefined();
    expect(fixed.getByText('Av. Colombia y Elia Liut, Quito')).toBeDefined();
    expect(fixed.getByText('Fijo')).toBeDefined();
    expect(fixed.getByText('Permanente')).toBeDefined();
    expect(fixed.getByText('Activo')).toBeDefined();
    expect(fixed.getByText('Lunes a jueves: 08:00 a 12:00')).toBeDefined();
    expect(fixed.getByText('Viernes: 08:00 a 12:00, 14:00 a 20:00')).toBeDefined();

    const temporary = within(rows[2]);
    expect(temporary.getByText('Temporal')).toBeDefined();
    expect(temporary.getByText('Del 14 de diciembre de 2026 al 18 de diciembre de 2026')).toBeDefined();
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
      'Punto',
      'Tipo y vigencia',
      'Estado',
      'Horario (hora de Ecuador)',
      'Acciones',
    ]);
  });

  it('asks the API for the first page of 20 with the token', async () => {
    const { fetchMock } = renderPoints(() => page(POINTS_PAGE_ONLY));

    await screen.findByRole('table');

    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway/api/v1/donation-points?page=0&size=20');
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('Authorization')).toBe('Bearer jwt');
  });

  it('gives each row an edit link named after the point, and a link to create one', async () => {
    renderPoints(() => page(POINTS_PAGE_ONLY));

    const edit = await screen.findByRole('link', { name: 'Editar Cruz Roja Quito' });

    expect(edit.getAttribute('href')).toBe(`/staff/points/${POINT_FIXED.id}/edit`);
    expect(screen.getByRole('link', { name: 'Editar Jornada Universidad Central' }).getAttribute('href')).toBe(
      `/staff/points/${POINT_TEMPORARY.id}/edit`,
    );
    expect(screen.getByRole('link', { name: 'Nuevo punto' }).getAttribute('href')).toBe('/staff/points/new');
    expect(screen.getByRole('link', { name: 'Volver al portal del personal' }).getAttribute('href')).toBe('/staff');
  });

  it('says closed points are not listed, so the list is not taken for complete', async () => {
    renderPoints(() => page(POINTS_PAGE_ONLY));

    await screen.findByRole('table');

    expect(screen.getByText(/Los puntos cerrados ya no aparecen en esta lista\./)).toBeDefined();
    expect(screen.getByText(/Los horarios son hora de Ecuador\./)).toBeDefined();
  });

  it('shows a closed point it is given with its status, without inventing a filter', async () => {
    renderPoints(() => page({ ...POINTS_PAGE_ONLY, items: [POINT_CLOSED, POINT_NO_SLOTS] }));

    const table = await screen.findByRole('table');

    expect(within(table).getByText('Cerrado')).toBeDefined();
    expect(within(table).getByText('Activo')).toBeDefined();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('says when a point has no schedule', async () => {
    renderPoints(() => page({ ...POINTS_PAGE_ONLY, items: [{ ...POINT_FIXED, schedules: [] }] }));

    expect(await screen.findByText('Sin horario.')).toBeDefined();
  });

  describe('on a narrow screen', () => {
    it('stacks each point in a card with its facts and actions instead of a table', async () => {
      narrowScreen();
      renderPoints(() => page(POINTS_PAGE_ONLY));

      const card = await screen.findByRole('article', { name: 'Cruz Roja Quito' });

      expect(screen.queryByRole('table')).toBeNull();
      expect(screen.getAllByRole('article')).toHaveLength(3);
      const facts = within(card);
      expect(facts.getByText('Av. Colombia y Elia Liut, Quito')).toBeDefined();
      expect(facts.getByText('Tipo').nextElementSibling?.textContent).toBe('Fijo');
      expect(facts.getByText('Vigencia').nextElementSibling?.textContent).toBe('Permanente');
      expect(facts.getByText('Estado').nextElementSibling?.textContent).toBe('Activo');
      expect(facts.getByText('Lunes a jueves: 08:00 a 12:00')).toBeDefined();
      expect(facts.getByRole('link', { name: 'Editar Cruz Roja Quito' }).getAttribute('href')).toBe(`/staff/points/${POINT_FIXED.id}/edit`);
    });

    it('follows the screen when it is resized, with the query it listens to', async () => {
      let listener: () => void = () => {};
      let matches = false;
      window.matchMedia = vi.fn((query: string) => ({
        media: query,
        get matches() {
          return matches;
        },
        addEventListener: (_type: string, callback: () => void) => {
          listener = callback;
        },
        removeEventListener: () => {},
      })) as unknown as typeof window.matchMedia;
      renderPoints(() => page(POINTS_PAGE_ONLY));
      await screen.findAllByRole('article');

      matches = true;
      listener();

      expect(await screen.findByRole('table')).toBeDefined();
      expect(vi.mocked(window.matchMedia).mock.calls[0][0]).toBe('(min-width: 60rem)');
    });
  });

  it('shows a loading state, then the points', async () => {
    renderPoints(() => page(POINTS_PAGE_ONLY));

    expect(screen.getByText('Cargando los puntos…')).toBeDefined();
    await screen.findByRole('table');
    expect(screen.queryByText('Cargando los puntos…')).toBeNull();
  });

  it('shows an empty state that points to "Nuevo punto"', async () => {
    renderPoints(() => page(POINTS_PAGE_EMPTY));

    expect(await screen.findByText('Aún no hay puntos de donación abiertos.')).toBeDefined();
    expect(screen.getByText('Crea el primero con «Nuevo punto».')).toBeDefined();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('link', { name: 'Nuevo punto' })).toBeDefined();
  });

  it('tells the data is not fresh when the gateway serves cached points', async () => {
    renderPoints(() => page(POINTS_PAGE_ONLY, { 'X-Data-Age': '42' }));

    expect(await screen.findByText('Actualizado hace 42 s.')).toBeDefined();
  });

  describe('when the list cannot be read', () => {
    it('offers to retry a busy service and shows the points when it recovers', async () => {
      let calls = 0;
      renderPoints(() => (++calls <= 2 ? problem({ ...PROBLEM_BUSY, status: 503 }, 503, { 'Retry-After': '0' }) : page(POINTS_PAGE_ONLY)));

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toContain('El servicio está ocupado');
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

      expect(await screen.findByRole('table')).toBeDefined();
    });

    it('asks to sign in again after a 401, and signs in on the same screen', async () => {
      const { auth } = renderPoints(() => new Response(null, { status: 401, headers: { 'WWW-Authenticate': 'Bearer' } }));

      expect((await screen.findByRole('alert')).textContent).toContain('Tu sesión expiró');
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));

      expect(auth.login).toHaveBeenCalledWith('/staff/points');
    });

    it('says the account has no permission after a 403, without a retry', async () => {
      renderPoints(() => new Response(null, { status: 403 }));

      expect((await screen.findByRole('alert')).textContent).toContain('no tiene permiso para gestionar puntos');
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Ingresar de nuevo' })).toBeNull();
    });

    it('keeps the screen usable: the new point link is still there', async () => {
      renderPoints(() => new Response(null, { status: 403 }));

      await screen.findByRole('alert');

      expect(screen.getByRole('link', { name: 'Nuevo punto' })).toBeDefined();
    });
  });

  describe('load more', () => {
    it('adds the next page, focuses its first point and removes the button at the end', async () => {
      const { fetchMock } = renderPoints(pages);
      await screen.findByRole('table');
      expect(screen.queryByRole('rowheader', { name: new RegExp(POINT_SECOND_PAGE.name) })).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

      await waitFor(() => expect(screen.getByRole('rowheader', { name: new RegExp(POINT_SECOND_PAGE.name) })).toBeDefined());
      await waitFor(() => expect(document.activeElement?.textContent).toBe(POINT_SECOND_PAGE.name));
      expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull();
      expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
        'http://gateway/api/v1/donation-points?page=0&size=20',
        'http://gateway/api/v1/donation-points?page=1&size=20',
      ]);
    });

    it('keeps the points when the next page fails, and lets the user try again', async () => {
      let failing = true;
      renderPoints((index) => (index === 1 && failing ? new Response(null, { status: 500 }) : pages(index)));
      await screen.findByRole('table');

      fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

      // The read is retried once after a second before it counts as failed.
      expect((await screen.findByRole('alert', {}, { timeout: 4000 })).textContent).toContain('No pudimos cargar más puntos');
      expect(screen.getByRole('rowheader', { name: /Cruz Roja Quito/ })).toBeDefined();
      failing = false;
      fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));
      await waitFor(() => expect(screen.getByRole('rowheader', { name: new RegExp(POINT_SECOND_PAGE.name) })).toBeDefined());
    });
  });

  describe('the notice of the previous screen', () => {
    it.each([
      ['created', 'Punto creado. Ya aparece en la lista y los donantes pueden verlo.'],
      ['updated', 'Cambios guardados.'],
      ['closed', 'Punto cerrado. Ya no aparece en la lista ni se ofrece a los donantes.'],
    ])('announces "%s" in a status region that was already on the page', async (notice, text) => {
      renderPoints(() => page(POINTS_PAGE_ONLY), { state: { notice } });
      const region = screen.getAllByRole('status')[0];
      expect(region.textContent).toBe('');

      await waitFor(() => expect(region.textContent).toBe(text));
    });

    it('shows nothing when the router state holds no notice', async () => {
      renderPoints(() => page(POINTS_PAGE_ONLY), { state: { notice: 'something else' } });
      await screen.findByRole('table');

      expect(screen.getAllByRole('status')[0].textContent).toBe('');
    });
  });
});
