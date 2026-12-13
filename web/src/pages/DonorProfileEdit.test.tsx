import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient } from '@yawar/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { DonorProfileEdit } from './DonorProfileEdit';

const POINT = '7d444840-9dc0-11d1-b245-5ffdce74fad2';

const incomplete = {
  id: '1',
  birthDate: null,
  sex: null,
  weightKg: null,
  phone: null,
  telegramUsername: null,
  preferredChannel: null,
  preferredPointId: POINT,
  bloodType: 'O+',
  bloodTypeConfirmed: false,
  profileComplete: false,
  missingFields: ['birthDate', 'sex'],
  consents: [],
};

interface Handlers {
  get?: (call: number) => Response;
  put?: () => Response;
  post?: () => Response;
  /** The pages of GET /donation-points; by default no open point. */
  points?: (page: number) => Response;
}

const POINTS_URL = '/api/v1/donation-points';
const noPoints = () => Response.json({ page: 0, size: 50, hasNext: false, items: [] });

/** Stands in for the view the form returns to, and shows what the form handed over. */
function ViewStub() {
  const state = useLocation().state as { saved?: boolean } | null;
  return <p>Vista del perfil, guardado: {String(state?.saved === true)}</p>;
}

function renderEdit({ get, put, post, points }: Handlers) {
  let gets = 0;
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const method = init?.method ?? 'GET';
    if (String(input).includes(POINTS_URL)) {
      return (points ?? noPoints)(Number(new URL(String(input)).searchParams.get('page')));
    }
    if (method === 'PUT') return (put ?? (() => new Response(null, { status: 500 })))();
    if (method === 'POST') return (post ?? (() => new Response(null, { status: 500 })))();
    gets += 1;
    return (get ?? (() => Response.json(incomplete, { headers: { ETag: '"3"' } })))(gets);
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
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })}
    >
      <AuthContext.Provider value={auth}>
        <ApiContext.Provider value={api}>
          <MemoryRouter initialEntries={['/donor/profile/edit']}>
            <Routes>
              <Route path="/donor/profile/edit" element={<DonorProfileEdit />} />
              <Route path="/donor/profile" element={<ViewStub />} />
            </Routes>
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { auth, fetchMock };
}

/** The methods of the calls about the profile: the reads of the points have their own tests. */
const methodsOf = (fetchMock: ReturnType<typeof renderEdit>['fetchMock']) =>
  fetchMock.mock.calls.filter(([input]) => !String(input).includes(POINTS_URL)).map(([, init]) => init?.method ?? 'GET');

const putCall = (fetchMock: ReturnType<typeof renderEdit>['fetchMock']) =>
  fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')!;

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

async function fillMandatory() {
  await screen.findByLabelText('Fecha de nacimiento');
  type('Fecha de nacimiento', '1995-03-07');
  fireEvent.click(screen.getByLabelText('Femenino'));
}

afterEach(cleanup);

describe('DonorProfileEdit', () => {
  it('starts from the current profile and moves the focus to the heading', async () => {
    renderEdit({
      get: () =>
        Response.json(
          { ...incomplete, birthDate: '1990-01-02', sex: 'MALE', phone: '+593990000000' },
          { headers: { ETag: '"3"' } },
        ),
    });

    expect(
      ((await screen.findByLabelText('Fecha de nacimiento')) as HTMLInputElement).value,
    ).toBe('1990-01-02');
    expect((screen.getByLabelText('Masculino') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Teléfono (opcional)') as HTMLInputElement).value).toBe(
      '+593990000000',
    );
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 })));
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('saves a profile without birth date and sex (RF-03, RN-11): nothing is mandatory to save', async () => {
    const { fetchMock } = renderEdit({ put: () => Response.json(incomplete, { headers: { ETag: '"4"' } }) });
    await screen.findByLabelText('Fecha de nacimiento');
    type('Teléfono (opcional)', '+593990000000');

    save();

    expect(await screen.findByText('Vista del perfil, guardado: true')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
    // Empty means null (the API clears it), never ''.
    expect(JSON.parse(String(putCall(fetchMock)[1]?.body))).toEqual({
      birthDate: null,
      sex: null,
      weightKg: null,
      phone: '+593990000000',
      telegramUsername: null,
      preferredChannel: null,
      preferredPointId: POINT,
      bloodType: 'O+',
    });
  });

  it('saves a completely empty form: it is the server that decides what it accepts', async () => {
    const { fetchMock } = renderEdit({ put: () => Response.json(incomplete, { headers: { ETag: '"4"' } }) });
    await screen.findByLabelText('Fecha de nacimiento');

    save();

    expect(await screen.findByText('Vista del perfil, guardado: true')).toBeDefined();
    expect(methodsOf(fetchMock)).toContain('PUT');
  });

  it('still checks the format of a birth date that was typed: one live region, focus on the field', async () => {
    const { fetchMock } = renderEdit({});
    await screen.findByLabelText('Fecha de nacimiento');
    type('Fecha de nacimiento', '2999-01-01');

    save();

    // One live region: only the summary is announced; each error is read through aria-describedby.
    const alerts = await screen.findAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.textContent).toContain('Revisa los campos');
    const birthDate = screen.getByLabelText('Fecha de nacimiento');
    expect(birthDate.getAttribute('aria-invalid')).toBe('true');
    expect(birthDate.getAttribute('aria-describedby')).toBe('birthDate-hint birthDate-error');
    expect(document.getElementById('birthDate-error')?.textContent).toBe('La fecha de nacimiento no puede estar en el futuro.');
    expect(document.getElementById('birthDate-error')?.hasAttribute('role')).toBe(false);
    expect(document.getElementById('sex-error')).toBeNull();
    expect((birthDate as HTMLInputElement).autocomplete).toBe('bday');
    await waitFor(() => expect(document.activeElement).toBe(birthDate));
    expect(methodsOf(fetchMock)).not.toContain('PUT');
  });

  it('reads the partial entry of the date control at submit, even when no input event was fired', async () => {
    const { fetchMock } = renderEdit({
      get: () => Response.json({ ...incomplete, birthDate: '1990-01-02' }, { headers: { ETag: '"3"' } }),
    });
    const birthDate = (await screen.findByLabelText('Fecha de nacimiento')) as HTMLInputElement;
    // Chrome fires no event while a date is half typed: the only sign is `validity.badInput` when the form is sent.
    Object.defineProperty(birthDate, 'validity', { configurable: true, value: { badInput: true } });

    save();

    expect(await screen.findByText('Escribe una fecha válida.')).toBeDefined();
    expect(methodsOf(fetchMock)).not.toContain('PUT');
  });

  it('does not save a partial date as "no date": the stored date stays and the field asks for a valid one', async () => {
    const { fetchMock } = renderEdit({
      get: () => Response.json({ ...incomplete, birthDate: '1990-01-02' }, { headers: { ETag: '"3"' } }),
    });
    const birthDate = (await screen.findByLabelText('Fecha de nacimiento')) as HTMLInputElement;
    // A date input with a half-typed or impossible entry reports '' and `validity.badInput`.
    Object.defineProperty(birthDate, 'validity', { configurable: true, value: { badInput: true } });
    fireEvent.change(birthDate, { target: { value: '' } });

    save();

    expect(await screen.findByText('Escribe una fecha válida.')).toBeDefined();
    expect(birthDate.getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(birthDate));
    expect(methodsOf(fetchMock)).not.toContain('PUT');
  });

  it('rejects a weight, phone and Telegram user that are not valid', async () => {
    const { fetchMock } = renderEdit({});
    await fillMandatory();
    type('Peso en kg (opcional)', '0');
    type('Teléfono (opcional)', '12-34');
    type('Usuario de Telegram (opcional)', 'ab');

    save();

    await waitFor(() => expect(document.getElementById('weightKg-error')).not.toBeNull());
    expect(document.getElementById('phone-error')).not.toBeNull();
    expect(document.getElementById('telegramUsername-error')).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Peso en kg (opcional)')));
    expect(methodsOf(fetchMock)).not.toContain('PUT');
  });

  it('saves with the ETag as read and keeps the blood type and the preferred point', async () => {
    const saved = {
      ...incomplete,
      birthDate: '1995-03-07',
      sex: 'FEMALE',
      profileComplete: true,
      missingFields: [],
    };
    const { fetchMock } = renderEdit({
      put: () => Response.json(saved, { headers: { ETag: '"4"' } }),
    });
    await fillMandatory();
    type('Peso en kg (opcional)', '62,5');
    type('Teléfono (opcional)', '+593990000000');
    type('Usuario de Telegram (opcional)', '@yawar_donor');
    type('Canal preferido para que te contactemos', 'EMAIL');

    save();

    expect(await screen.findByText('Vista del perfil, guardado: true')).toBeDefined();
    const [url, init] = putCall(fetchMock);
    expect(url).toBe('http://gateway/api/v1/donors/me');
    expect(new Headers(init?.headers).get('If-Match')).toBe('"3"');
    expect(JSON.parse(String(init?.body))).toEqual({
      birthDate: '1995-03-07',
      sex: 'FEMALE',
      weightKg: 62.5,
      phone: '+593990000000',
      telegramUsername: 'yawar_donor',
      preferredChannel: 'EMAIL',
      preferredPointId: POINT,
      bloodType: 'O+',
    });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('clears an optional field the donor emptied', async () => {
    const { fetchMock } = renderEdit({
      get: () =>
        Response.json(
          { ...incomplete, birthDate: '1990-01-02', sex: 'MALE', phone: '+593990000000' },
          { headers: { ETag: '"3"' } },
        ),
      put: () => Response.json(incomplete, { headers: { ETag: '"4"' } }),
    });
    await screen.findByLabelText('Fecha de nacimiento');
    type('Teléfono (opcional)', '');

    save();

    await screen.findByText(/Vista del perfil/);
    expect(JSON.parse(String(putCall(fetchMock)[1]?.body)).phone).toBeNull();
  });

  it('warns on a 412 and reloads the current version, keeping what the donor typed', async () => {
    const { fetchMock } = renderEdit({
      get: (call) =>
        call === 1
          ? Response.json(incomplete, { headers: { ETag: '"3"' } })
          : Response.json(
              { ...incomplete, phone: '+593111111111' },
              { headers: { ETag: '"4"' } },
            ),
      put: () => new Response(null, { status: 412 }),
    });
    await fillMandatory();

    save();

    expect((await screen.findByRole('alert')).textContent).toContain(
      'cambiaron en otro lugar; recargamos la versión actual',
    );
    await waitFor(() =>
      expect((screen.getByLabelText('Teléfono (opcional)') as HTMLInputElement).value).toBe(
        '+593111111111',
      ),
    );
    expect(methodsOf(fetchMock).filter((method) => method === 'GET')).toHaveLength(2);
    // What the donor typed is kept on top of the fresh version (it used to be dropped with the stale one); the rest is fresh.
    expect((screen.getByLabelText('Fecha de nacimiento') as HTMLInputElement).value).toBe('1995-03-07');
    expect((screen.getByLabelText('Femenino') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('alert').textContent ?? '')).toContain('Mantuvimos los cambios que habías hecho');
  });

  it('asks to try again after a 409 and keeps what was typed', async () => {
    renderEdit({ put: () => new Response(null, { status: 409 }) });
    await fillMandatory();

    save();

    expect((await screen.findByRole('alert')).textContent).toContain('Inténtalo de nuevo');
    expect((screen.getByLabelText('Fecha de nacimiento') as HTMLInputElement).value).toBe(
      '1995-03-07',
    );
    expect(
      (screen.getByRole('button', { name: 'Guardar cambios' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('answers a 422 with a generic message that does not repeat the typed values', async () => {
    renderEdit({ put: () => new Response(null, { status: 422 }) });
    await fillMandatory();
    type('Teléfono (opcional)', '+593990000000');

    save();

    const text = (await screen.findByRole('alert')).textContent ?? '';
    expect(text).toContain('revisa que los datos sean válidos');
    expect(text).not.toContain('593990000000');
  });

  it('asks to sign in again after a 401 on save', async () => {
    const { auth } = renderEdit({ put: () => new Response(null, { status: 401 }) });
    await fillMandatory();

    save();

    fireEvent.click(await screen.findByRole('button', { name: 'Ingresar de nuevo' }));
    expect(auth.login).toHaveBeenCalledWith('/donor/profile/edit');
  });

  it('shows the unconfirmed blood type without a correction button', async () => {
    renderEdit({});

    expect(await screen.findByText('O+ (declarado, sin confirmar)')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Pedir corrección al personal' })).toBeNull();
  });

  describe('confirmed blood type', () => {
    const confirmed = () =>
      Response.json({ ...incomplete, bloodTypeConfirmed: true }, { headers: { ETag: '"3"' } });

    it('is read only and lets the donor ask staff for a correction', async () => {
      const { fetchMock } = renderEdit({ get: confirmed, post: () => new Response(null, { status: 202 }) });

      expect(await screen.findByText('O+ (confirmado por el personal)')).toBeDefined();
      fireEvent.click(screen.getByRole('button', { name: 'Pedir corrección al personal' }));

      expect((await screen.findByRole('status')).textContent).toContain('Enviamos tu solicitud');
      const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
      expect(post[0]).toBe('http://gateway/api/v1/donors/me/blood-type-correction');
      expect(screen.queryByRole('textbox', { name: /tipo de sangre/i })).toBeNull();
    });

    it('explains a 422 and a 409 of the request', async () => {
      renderEdit({ get: confirmed, post: () => new Response(null, { status: 422 }) });
      fireEvent.click(await screen.findByRole('button', { name: 'Pedir corrección al personal' }));

      expect((await screen.findByRole('alert')).textContent).toContain('puedes editarlo tú');
    });

    it('asks to retry after a 409 of the request', async () => {
      renderEdit({ get: confirmed, post: () => new Response(null, { status: 409 }) });
      fireEvent.click(await screen.findByRole('button', { name: 'Pedir corrección al personal' }));

      expect((await screen.findByRole('alert')).textContent).toContain('Inténtalo de nuevo');
    });
  });

  it('explains a failed read without showing the form', async () => {
    renderEdit({ get: () => new Response(null, { status: 403 }) });

    expect((await screen.findByRole('alert')).textContent).toContain('no tiene acceso');
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull();
  });

  it('shows a loading state while the profile is read', () => {
    renderEdit({ get: () => new Response(null, { status: 500 }) });

    expect(screen.getByRole('status').textContent).toContain('Cargando tu perfil');
  });

  it('offers a retry when the service is down and a sign-in when the session ended', async () => {
    const down = renderEdit({ get: () => new Response(null, { status: 503, headers: { 'Retry-After': '0' } }) });
    expect((await screen.findByRole('alert')).textContent).toContain('no está disponible');
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeDefined();
    expect(down.fetchMock.mock.calls.length).toBe(2);
    cleanup();

    const expired = renderEdit({ get: () => new Response(null, { status: 401 }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Ingresar de nuevo' }));
    expect(expired.auth.login).toHaveBeenCalledWith('/donor/profile/edit');
  });

  it('says birth date and sex are needed for the first donation, and marks neither as required', async () => {
    renderEdit({});

    const birthDate = (await screen.findByLabelText('Fecha de nacimiento')) as HTMLInputElement;
    expect(birthDate.required).toBe(false);
    expect(birthDate.getAttribute('aria-describedby')).toBe('birthDate-hint');
    expect(document.getElementById('birthDate-hint')?.textContent).toBe('Necesario para registrar una donación.');
    expect(birthDate.classList.contains('ui-input')).toBe(true);
    const group = screen.getByRole('group', { name: 'Sexo' });
    expect(group.getAttribute('aria-describedby')).toBe('sex-hint');
    expect(document.getElementById('sex-hint')?.textContent).toBe('Necesario para registrar una donación.');
    const radios = group.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    expect(radios).toHaveLength(2);
    expect([...radios].some((radio) => radio.required)).toBe(false);
    expect((screen.getByLabelText('Peso en kg (opcional)') as HTMLInputElement).required).toBe(false);
    expect(screen.getByLabelText('Canal preferido para que te contactemos').tagName).toBe('SELECT');
    expect(screen.getByText('Puedes guardar lo que quieras ahora y completar el resto cuando quieras.')).toBeDefined();
    expect(screen.queryByText(/obligatorios/)).toBeNull();
  });

  it('shows the saving state on the button and ignores a second click', async () => {
    let finish: (response: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const { fetchMock } = renderEdit({ put: () => pending as unknown as Response });
    await fillMandatory();

    save();

    const busy = await screen.findByRole('button', { name: 'Guardando…' });
    expect(busy.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(busy);
    expect(methodsOf(fetchMock).filter((method) => method === 'PUT')).toHaveLength(1);

    finish(Response.json({ ...incomplete, birthDate: '1995-03-07', sex: 'FEMALE' }, { headers: { ETag: '"4"' } }));
    expect(await screen.findByText(/Vista del perfil/)).toBeDefined();
  });
});
