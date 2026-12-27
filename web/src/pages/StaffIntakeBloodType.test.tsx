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
