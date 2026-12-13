import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient, type PointResponse } from '@yawar/shared';
import {
  POINT_FIXED,
  POINT_NO_SLOTS,
  POINT_TEMPORARY,
  PROBLEM_CONCURRENT_CHANGE,
  PROBLEM_INVALID_POINT,
  PROBLEM_INVALID_POINT_REQUEST,
  PROBLEM_POINT_NOT_FOUND,
  PROBLEM_STALE_POINT,
} from '@yawar/shared/testing';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { StaffPoints } from './StaffPoints';

interface Call {
  method: string;
  path: string;
  body: unknown;
  ifMatch: string | null;
}

const json = (body: unknown, init: ResponseInit = {}) => Response.json(body, init);
const problem = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json' } });

/**
 * The staff list over a small in-memory API: the open points are listed, GET of a point gives its ETag, and the PUT that
 * closes it is answered by `onPut` (by default it closes the point, as the API does).
 */
function renderList(onPut?: (call: Call, store: Map<string, PointResponse>) => Response | Promise<Response>) {
  const store = new Map<string, PointResponse>([POINT_FIXED, POINT_TEMPORARY, POINT_NO_SLOTS].map((point) => [point.id, point]));
  const calls: Call[] = [];
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    const call: Call = {
      method: init?.method ?? 'GET',
      path: url.pathname,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      ifMatch: new Headers(init?.headers).get('If-Match'),
    };
    calls.push(call);
    if (url.pathname === '/api/v1/donation-points') {
      const open = [...store.values()].filter((point) => point.status === 'ACTIVE');
      return json({ page: 0, size: 20, hasNext: false, items: open });
    }
    const id = decodeURIComponent(url.pathname.split('/').pop()!);
    if (call.method === 'GET') {
      const point = store.get(id);
      return point ? json(point, { headers: { ETag: '"3"' } }) : problem(PROBLEM_POINT_NOT_FOUND, 404);
    }
    if (onPut) return onPut(call, store);
    store.set(id, { ...store.get(id)!, status: 'CLOSED', freeSlots: [] });
    return json(store.get(id), { headers: { ETag: '"4"' } });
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
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })}>
      <AuthContext.Provider value={auth}>
        <ApiContext.Provider value={api}>
          <MemoryRouter>
            <StaffPoints />
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { calls, store, auth };
}

afterEach(() => {
  cleanup();
  document.body.className = '';
});

const openDialog = async (name = 'Cruz Roja Quito') => {
  const opener = await screen.findByRole('button', { name: `Cerrar punto ${name}` });
  opener.focus();
  fireEvent.click(opener);
  return { opener, dialog: await screen.findByRole('dialog', { name: '¿Cerrar este punto?' }) };
};
const confirm = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar punto' }));
const puts = (calls: Call[]) => calls.filter((call) => call.method === 'PUT');

describe('closing a point', () => {
  it('puts a "Cerrar punto" button, named after the point, in every row of an open point only', async () => {
    renderList();

    expect((await screen.findAllByRole('button', { name: /^Cerrar punto / })).map((button) => button.textContent?.trim())).toEqual([
      'Cerrar punto Cruz Roja Quito',
      'Cerrar punto Jornada Universidad Central',
      'Cerrar punto Hospital Eugenio Espejo',
    ]);
  });

  it('opens a dialog that says the booked appointments are cancelled and promises no message, with the focus on Cancelar', async () => {
    renderList();

    const { dialog } = await openDialog();

    expect(dialog.hasAttribute('open')).toBe(true);
    const description = dialog.getAttribute('aria-describedby')!;
    expect(document.getElementById(description)?.textContent).toBe(
      'Vas a cerrar «Cruz Roja Quito». Es definitivo: un punto cerrado ya no se ofrece a los donantes, no se puede editar ni volver a abrir, y desaparece de esta lista. Las citas ya reservadas en este punto se cancelarán y cada donante lo verá en «Mis citas».',
    );
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toBe(document.activeElement);
    // The X is named apart from the "Cerrar punto" action, and is available while nothing is pending.
    const x = within(dialog).getByRole('button', { name: 'Cerrar diálogo' }) as HTMLButtonElement;
    expect(x.disabled).toBe(false);
    expect(within(dialog).queryByRole('button', { name: 'Cerrar' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Cerrar punto' }).className).toContain('ui-button--danger');
    expect(document.body.textContent).not.toMatch(/notific/i);
  });

  it('sends nothing when the dialog is cancelled, and gives the focus back to the button that opened it', async () => {
    const { calls } = renderList();
    const { opener, dialog } = await openDialog();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(opener);
    expect(calls.filter((call) => call.method !== 'GET' || call.path !== '/api/v1/donation-points')).toHaveLength(0);
  });

  it('closes the dialog on Escape without sending anything', async () => {
    const { calls } = renderList();
    const { opener, dialog } = await openDialog();

    fireEvent(dialog, new Event('cancel', { bubbles: false, cancelable: true }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(opener);
    expect(puts(calls)).toHaveLength(0);
  });

  it('reads the point, closes it with its data and the ETag of that read, and drops the row with a notice', async () => {
    const { calls } = renderList();
    const { dialog } = await openDialog();

    confirm(dialog);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(screen.queryByRole('rowheader', { name: /Cruz Roja Quito/ })).toBeNull());
    expect(screen.getByRole('rowheader', { name: /Jornada Universidad Central/ })).toBeDefined();
    const sent = calls.filter((call) => call.path === `/api/v1/donation-points/${POINT_FIXED.id}`);
    expect(sent.map((call) => call.method)).toEqual(['GET', 'PUT']);
    expect(sent[1].ifMatch).toBe('"3"');
    expect(sent[1].body).toMatchObject({ status: 'CLOSED', name: 'Cruz Roja Quito', lat: -0.2102 });
    expect(Object.keys(sent[1].body as object)).not.toContain('type');
    expect(screen.getAllByRole('status')[0].textContent).toBe('Punto cerrado. Ya no aparece en la lista ni se ofrece a los donantes.');
    // The row that had the button is gone: the focus is on the title, where the notice is.
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('shows the closing state and sends once however many times the button is pressed', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { calls } = renderList(async (_call, store) => {
      await gate;
      store.set(POINT_FIXED.id, { ...POINT_FIXED, status: 'CLOSED', freeSlots: [] });
      return json(store.get(POINT_FIXED.id), { headers: { ETag: '"4"' } });
    });
    const { dialog } = await openDialog();

    confirm(dialog);
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Cerrando…' })).toBeDefined());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrando…' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    // The X is disabled while the request is out.
    expect((within(dialog).getByRole('button', { name: 'Cerrar diálogo' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar diálogo' }));
    // Cancelling or Escape while the request is out does not close the dialog.
    fireEvent(dialog, new Event('cancel', { bubbles: false, cancelable: true }));
    expect(screen.queryByRole('dialog')).not.toBeNull();
    release();

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(puts(calls)).toHaveLength(1);
  });

  describe('when it fails', () => {
    const failWith = async (answer: () => Response, name = 'Cruz Roja Quito') => {
      const view = renderList(answer);
      const { dialog } = await openDialog(name);
      confirm(dialog);
      return { ...view, dialog };
    };

    it('412: says the point changed, keeps the dialog, and a second try reads it again and closes it', async () => {
      let first = true;
      const view = renderList((_call, store) => {
        if (first) {
          first = false;
          return problem(PROBLEM_STALE_POINT, 412);
        }
        store.set(POINT_FIXED.id, { ...POINT_FIXED, status: 'CLOSED', freeSlots: [] });
        return json(store.get(POINT_FIXED.id), { headers: { ETag: '"5"' } });
      });
      const { dialog } = await openDialog();

      confirm(dialog);

      const alert = await within(dialog).findByRole('alert');
      expect(alert.textContent).toContain('Otra persona modificó este punto mientras lo cerrabas. No se cerró.');
      expect(screen.queryByRole('dialog')).not.toBeNull();
      expect(screen.getByRole('rowheader', { name: /Cruz Roja Quito/ })).toBeDefined();
      confirm(dialog);
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(view.calls.filter((call) => call.method === 'GET' && call.path.endsWith(POINT_FIXED.id))).toHaveLength(2);
      expect(puts(view.calls)).toHaveLength(2);
    });

    it('409 concurrent-change: nothing was closed, try again', async () => {
      const { dialog } = await failWith(() => problem(PROBLEM_CONCURRENT_CHANGE, 409));

      expect((await within(dialog).findByRole('alert')).textContent).toContain('No se cerró nada: vuelve a intentarlo.');
    });

    it('403: no permission', async () => {
      const { dialog } = await failWith(() => new Response(null, { status: 403 }));

      expect((await within(dialog).findByRole('alert')).textContent).toContain('no tiene permiso para cerrar puntos');
      expect(within(dialog).queryByRole('button', { name: 'Ingresar de nuevo' })).toBeNull();
    });

    it('401: offers to sign in again, back on this screen', async () => {
      const { dialog, auth } = await failWith(() => new Response(null, { status: 401 }));

      await within(dialog).findByText('Tu sesión expiró. Vuelve a ingresar.');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Ingresar de nuevo' }));

      expect(auth.login).toHaveBeenCalledWith('/staff/points');
    });

    it('422 invalid-point: the stored data is not accepted, so it says to edit the point first', async () => {
      const { dialog } = await failWith(() => problem(PROBLEM_INVALID_POINT, 422));

      expect((await within(dialog).findByRole('alert')).textContent).toBe(
        'No se pudo cerrar: el punto tiene datos que el servidor no acepta. Edítalo y vuelve a intentarlo.',
      );
    });

    it('400 invalid-request: the same advice', async () => {
      const { dialog } = await failWith(() => problem(PROBLEM_INVALID_POINT_REQUEST, 400));

      expect((await within(dialog).findByRole('alert')).textContent).toContain('el punto tiene datos que el servidor no acepta');
    });

    it('404 on the PUT: says the point is gone', async () => {
      const { dialog } = await failWith(() => problem(PROBLEM_POINT_NOT_FOUND, 404));

      expect((await within(dialog).findByRole('alert')).textContent).toContain('Este punto ya no existe.');
    });

    it('503: says the service is not available and lets the user try again', async () => {
      const { dialog } = await failWith(() => new Response(null, { status: 503 }));

      expect((await within(dialog).findByRole('alert')).textContent).toContain('No pudimos cerrar el punto.');
      expect(within(dialog).getByRole('button', { name: 'Cerrar punto' }).getAttribute('aria-busy')).toBeNull();
    });

    it('does not send the PUT when the point cannot be read first, and says why', async () => {
      const view = renderList();
      const { dialog } = await openDialog();
      view.store.delete(POINT_FIXED.id);

      confirm(dialog);

      expect((await within(dialog).findByRole('alert')).textContent).toContain('Este punto ya no existe.');
      expect(puts(view.calls)).toHaveLength(0);
      // The list is read again, so the point that is gone leaves it.
      await waitFor(() => expect(screen.queryByRole('rowheader', { name: /Cruz Roja Quito/ })).toBeNull());
    });

    it('clears the error when the dialog is opened for another point', async () => {
      const { dialog } = await failWith(() => new Response(null, { status: 503 }));
      await within(dialog).findByRole('alert');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

      const next = await openDialog('Hospital Eugenio Espejo');

      expect(within(next.dialog).queryByRole('alert')).toBeNull();
    });
  });

  it('closes on a narrow screen too, from the card of the point', async () => {
    window.matchMedia = vi.fn((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    try {
      renderList();
      const card = await screen.findByRole('article', { name: 'Cruz Roja Quito' });
      fireEvent.click(within(card).getByRole('button', { name: 'Cerrar punto Cruz Roja Quito' }));

      confirm(await screen.findByRole('dialog', { name: '¿Cerrar este punto?' }));

      await waitFor(() => expect(screen.queryByRole('article', { name: 'Cruz Roja Quito' })).toBeNull());
    } finally {
      // @ts-expect-error jsdom has no matchMedia: remove what the test installed
      delete window.matchMedia;
    }
  });
});
