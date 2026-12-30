import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient, type Role } from '@yawar/shared';
import { POINT_FIXED, POINTS_PAGE_ONLY } from '@yawar/shared/testing';
import { PROBLEM_BLOOD_TYPE_CONFLICT, PROBLEM_CONFIRM_DONOR_NOT_FOUND } from '@yawar/shared/testing/donors';
import { INTAKE_NOW, INTAKE_PAGE_ONLY } from '@yawar/shared/testing/intake';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  /** The answer of the PUT of the blood type; 204 by default. */
  confirm?: () => Response | Promise<Response>;
}

function renderIntake({ roles = ['recruitment'], confirm = () => new Response(null, { status: 204 }) }: Serve = {}) {
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    if (init?.method === 'PUT') return confirm();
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
  const puts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT');
  return { fetchMock, auth, client, seen, puts };
}

/** Opens the dialog of the 08:00 line. */
async function openDialog() {
  const table = await screen.findByRole('table');
  fireEvent.click(within(table).getByRole('button', { name: /^Confirmar tipo de sangre de la cita de las 08:00/ }));
  return screen.findByRole('dialog', { name: 'Confirmar tipo de sangre' });
}

/** Chooses `type` and goes on to the step that asks to confirm it. */
function review(dialog: HTMLElement, type: string) {
  fireEvent.click(within(dialog).getByRole('radio', { name: new RegExp(`^${type.replace('+', '\\+')} `) }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Continuar' }));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(INTAKE_NOW));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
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

describe('StaffIntake: the choice and the confirmation of a blood type', () => {
  it('offers the 8 types as labelled radios, none chosen, and cannot go on before one is chosen', async () => {
    renderIntake();

    const dialog = await openDialog();

    const group = within(dialog).queryByRole('group', { name: 'Tipo de sangre' });
    expect(group).not.toBeNull();
    const radios = within(group!).getAllByRole('radio') as HTMLInputElement[];
    expect(radios.map((radio) => radio.labels?.[0]?.textContent)).toEqual([
      'O- negativo',
      'O+ positivo',
      'A- negativo',
      'A+ positivo',
      'B- negativo',
      'B+ positivo',
      'AB- negativo',
      'AB+ positivo',
    ]);
    expect(radios.some((radio) => radio.checked)).toBe(false);
    expect(radios.every((radio) => radio.getAttribute('autocomplete') === 'off')).toBe(true);
    expect((within(dialog).getByRole('button', { name: 'Continuar' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the chosen type large and in words, with what it means, and sends nothing before the confirmation', async () => {
    const { puts } = renderIntake();
    const dialog = await openDialog();

    review(dialog, 'B+');

    const question = within(dialog).queryByText('Vas a confirmar B+. Después el donante no podrá cambiarlo.');
    expect(question).not.toBeNull();
    expect(dialog.querySelector('.blood-type__chosen')?.textContent).toBe('B+');
    expect(within(dialog).queryByText('B positivo')).not.toBeNull();
    expect(document.activeElement).toBe(dialog.querySelector('.blood-type__review'));
    expect(within(dialog).queryByRole('button', { name: 'Sí, confirmar B+' })).not.toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Cancelar' })).not.toBeNull();
    expect(within(dialog).queryAllByRole('radio')).toHaveLength(0);
    expect(puts()).toHaveLength(0);
  });

  it('goes back to the choice keeping it, so a slip can be corrected', async () => {
    const { puts } = renderIntake();
    const dialog = await openDialog();
    review(dialog, 'B+');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Volver' }));

    const chosen = within(dialog).getByRole('radio', { name: 'B+ positivo' }) as HTMLInputElement;
    expect(chosen.checked).toBe(true);
    expect(document.activeElement).toBe(chosen);
    expect(puts()).toHaveLength(0);
  });

  it('forgets the choice on «Cancelar»: the next dialog starts empty and nothing was sent', async () => {
    const { puts } = renderIntake();
    const dialog = await openDialog();
    review(dialog, 'B+');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    const again = await openDialog();
    expect((within(again).getAllByRole('radio') as HTMLInputElement[]).some((radio) => radio.checked)).toBe(false);
    expect(puts()).toHaveLength(0);
  });
});

const DONOR = 'd1000000-0000-4000-8000-000000000001';
const DONE = 'Tipo de sangre confirmado. Desde ahora el donante no puede cambiarlo.';
const CONSOLE = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;

/** Silences and records every console method, so a test can say nothing was written at all. */
const watchConsole = () => CONSOLE.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));

/** The type and the donor id must be nowhere the browser keeps: the URL, the history entry, web storage or the query cache. */
function expectNothingKept(page: ReturnType<typeof renderIntake>, type: string) {
  expect(page.seen.href).toBe('/staff/intake');
  expect(page.seen.state).toBeNull();
  expect(window.location.href).not.toContain(encodeURIComponent(type));
  expect(window.location.href).not.toContain(DONOR);
  expect(window.history.state).toBeNull();
  expect(localStorage).toHaveLength(0);
  expect(sessionStorage).toHaveLength(0);
  const cached = JSON.stringify([
    page.client.getQueryCache().getAll().map((query) => [query.queryKey, query.state.data]),
    page.client.getMutationCache().getAll().map((mutation) => mutation.state),
  ]);
  expect(cached).not.toContain(type);
}

const gets = (page: ReturnType<typeof renderIntake>) =>
  page.fetchMock.mock.calls.filter(([input, init]) => (init?.method ?? 'GET') === 'GET' && String(input).includes('/api/v1/appointments?'));

describe('StaffIntake: a confirmed blood type', () => {
  it('sends the type once, says it was saved, moves the focus to the message and reads the list again', async () => {
    const written = watchConsole();
    const page = renderIntake();
    const dialog = await openDialog();
    review(dialog, 'B+');
    const listReads = gets(page).length;

    fireEvent.click(within(dialog).getByRole('button', { name: 'Sí, confirmar B+' }));

    const done = await within(dialog).findByText(DONE);
    expect(page.puts()).toHaveLength(1);
    expect(String(page.puts()[0]?.[0])).toBe(`http://gateway/api/v1/donors/${DONOR}/blood-type`);
    expect(page.puts()[0]?.[1]?.body).toBe('{"bloodType":"B+"}');
    expect(done.closest('[role="status"]')).toBe(document.activeElement);
    await waitFor(() => expect(gets(page).length).toBeGreaterThan(listReads));
    // The type is not kept once it is saved, not even on the dialog.
    expect(dialog.textContent).not.toContain('B+');
    expectNothingKept(page, 'B+');
    for (const method of written) expect(method).not.toHaveBeenCalled();
  });

  it('cannot be sent twice nor closed while the request is out', async () => {
    let answer: (response: Response) => void = () => {};
    const page = renderIntake({ confirm: () => new Promise<Response>((resolve) => (answer = resolve)) });
    const dialog = await openDialog();
    review(dialog, 'O-');

    const send = within(dialog).getByRole('button', { name: 'Sí, confirmar O-' });
    fireEvent.click(send);
    fireEvent.click(send);

    await waitFor(() => expect(dialog.textContent).toContain('Guardando…'));
    expect(page.puts()).toHaveLength(1);
    expect((within(dialog).getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(dialog).getByRole('button', { name: 'Volver' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(dialog).getByRole('button', { name: 'Cerrar diálogo' }) as HTMLButtonElement).disabled).toBe(true);
    answer(new Response(null, { status: 204 }));
    expect(await within(dialog).findByText(DONE)).toBeDefined();
  });

  it('closes with «Cerrar» and the reception says the type was confirmed, without saying which', async () => {
    renderIntake();
    const dialog = await openDialog();
    review(dialog, 'AB-');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sí, confirmar AB-' }));
    await within(dialog).findByText(DONE);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    const status = document.querySelector('.intake__status');
    expect(status?.textContent).toContain(DONE);
    expect(document.body.textContent).not.toContain('AB-');
  });
});

const problem = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json' } });

/** Chooses `type` for the 08:00 line and confirms it. */
async function send(type: string) {
  const dialog = await openDialog();
  review(dialog, type);
  fireEvent.click(within(dialog).getByRole('button', { name: `Sí, confirmar ${type}` }));
  return dialog;
}

const buttonNames = (dialog: HTMLElement) =>
  within(dialog)
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label') ?? button.textContent);

describe('StaffIntake: a confirmation the service refuses', () => {
  it('explains a 404 (no donor with that id), forgets the choice and offers only to close', async () => {
    const written = watchConsole();
    const page = renderIntake({ confirm: () => problem(PROBLEM_CONFIRM_DONOR_NOT_FOUND, 404) });

    const dialog = await send('A+');

    const text = await within(dialog).findByText(
      'No existe un donante con ese identificador: la cita o la solicitud puede ser de una cuenta eliminada. No se guardó nada.',
    );
    expect(text.closest('[role="status"]')).toBe(document.activeElement);
    expect(buttonNames(dialog)).toEqual(['Cerrar diálogo', 'Cerrar']);
    expect(dialog.textContent).not.toContain('A+');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.querySelector('.intake__status')?.textContent).not.toContain('confirmado');
    expectNothingKept(page, 'A+');
    for (const method of written) expect(method).not.toHaveBeenCalled();
  });

  it('explains a 409 (the profile changed at the same time) and «Reintentar» sends the same choice again', async () => {
    let attempts = 0;
    const page = renderIntake({ confirm: () => (++attempts === 1 ? problem(PROBLEM_BLOOD_TYPE_CONFLICT, 409) : new Response(null, { status: 204 })) });

    const dialog = await send('AB+');

    const text = await within(dialog).findByText('El perfil del donante cambió al mismo tiempo y no se guardó nada. Vuelve a intentarlo.');
    expect(text.closest('[role="status"]')).toBe(document.activeElement);
    // The choice is kept and still on screen.
    expect(dialog.querySelector('.blood-type__chosen')?.textContent).toBe('AB+');
    expect(page.puts()).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reintentar' }));
    expect(await within(dialog).findByText(DONE)).toBeDefined();
    expect(page.puts().map(([, init]) => init?.body)).toEqual(['{"bloodType":"AB+"}', '{"bloodType":"AB+"}']);
  });

  it.each([
    ['400', 400, 'El servicio rechazó la confirmación y no se guardó nada. Cierra y vuelve a empezar; si se repite, avisa al equipo técnico.'],
    ['403', 403, 'Tu cuenta no tiene permiso para confirmar el tipo de sangre: solo lo hace el personal de reclutamiento.'],
  ])('explains a %s and offers only to close, dropping the choice', async (_name, status, words) => {
    renderIntake({ confirm: () => new Response(null, { status }) });

    const dialog = await send('O+');

    const text = await within(dialog).findByText(words);
    expect(text.closest('[role="status"]')).toBe(document.activeElement);
    expect(buttonNames(dialog)).toEqual(['Cerrar diálogo', 'Cerrar']);
    expect(dialog.textContent).not.toContain('O+');
  });

  it('asks to sign in again on a 401, coming back to the reception', async () => {
    const page = renderIntake({ confirm: () => new Response(null, { status: 401 }) });

    const dialog = await send('O+');

    expect(await within(dialog).findByText('Tu sesión expiró y no se guardó nada. Vuelve a ingresar.')).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ingresar de nuevo' }));
    expect(page.auth.login).toHaveBeenCalledWith('/staff/intake');
  });

  it.each([
    ['no answer', () => Promise.reject(new TypeError('offline')), 'No tuvimos respuesta del servicio, así que no sabemos si se guardó. Repetir la misma confirmación es seguro.'],
    ['a 503', () => new Response(null, { status: 503 }), 'No tuvimos respuesta del servicio, así que no sabemos si se guardó. Repetir la misma confirmación es seguro.'],
    ['a 429', () => new Response(null, { status: 429 }), 'Hiciste demasiadas solicitudes y no se guardó nada. Espera un minuto e inténtalo de nuevo.'],
  ])('keeps the choice and offers «Reintentar» after %s, without writing to the console', async (_name, confirm, words) => {
    const written = watchConsole();
    const page = renderIntake({ confirm });

    const dialog = await send('B-');

    expect(await within(dialog).findByText(words)).toBeDefined();
    expect(within(dialog).queryByRole('button', { name: 'Reintentar' })).not.toBeNull();
    expect(dialog.querySelector('.blood-type__chosen')?.textContent).toBe('B-');
    expectNothingKept(page, 'B-');
    for (const method of written) expect(method).not.toHaveBeenCalled();
  });
});
