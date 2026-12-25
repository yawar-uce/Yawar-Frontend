import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient, type PointResponse } from '@yawar/shared';
import {
  POINT_CLOSED,
  POINT_FIXED,
  POINT_TEMPORARY,
  PROBLEM_CONCURRENT_CHANGE,
  PROBLEM_IF_MATCH_REQUIRED,
  PROBLEM_INVALID_POINT,
  PROBLEM_INVALID_POINT_REQUEST,
  PROBLEM_POINT_CLOSED,
  PROBLEM_POINT_NOT_FOUND,
  PROBLEM_STALE_POINT,
} from '@yawar/shared/testing';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { atFirstSight, onASlowMachine } from '../testing/slowMachine';
import { StaffPointForm } from './StaffPointForm';

interface Call {
  method: string;
  path: string;
  body: unknown;
  headers: Headers;
}

type Handler = (call: Call) => Response | Promise<Response>;

const json = (body: unknown, init: ResponseInit = {}) => Response.json(body, init);
const problem = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json' } });

/** What the list screen would receive: the notice the form leaves in the router state. */
function Landed() {
  const state = useLocation().state as { notice?: string } | null;
  return <p>Lista con aviso {state?.notice ?? 'ninguno'}</p>;
}

function renderForm(path: string, handler: Handler = () => json(POINT_FIXED, { status: 201 })) {
  const calls: Call[] = [];
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const call: Call = {
      method: init?.method ?? 'GET',
      path: new URL(String(input)).pathname,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      headers: new Headers(init?.headers),
    };
    calls.push(call);
    return handler(call);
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
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/staff/points/new" element={<StaffPointForm />} />
              <Route path="/staff/points/:id/edit" element={<StaffPointForm />} />
              <Route path="/staff/points" element={<Landed />} />
            </Routes>
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { calls, auth };
}

afterEach(cleanup);

/** A label given as text is the whole label, with or without the "(obligatorio)" marker the control carries. */
const labelled = (label: string | RegExp) =>
  typeof label === 'string' ? new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\(obligatorio\\))?$`) : label;
const control = (label: string | RegExp) => screen.getByLabelText(labelled(label)) as HTMLInputElement;
const type = (label: string | RegExp, value: string) => fireEvent.change(control(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

function fillBasics() {
  type(/Nombre del punto/, 'Cruz Roja Cuenca');
  type(/Dirección/, 'Av. Loja, Cuenca');
  type(/Latitud/, '-2.9001');
  type(/Longitud/, '-79,0059');
}

const EDIT_PATH = `/staff/points/${POINT_FIXED.id}/edit`;
const readPoint =
  (point: PointResponse = POINT_FIXED, etag = '"3"'): Handler =>
  (call) => {
    if (call.method === 'GET') return json(point, { headers: { ETag: etag } });
    return json({ ...point, name: 'Guardado' }, { headers: { ETag: '"4"' } });
  };

describe('creating a point', () => {
  it('shows an empty form with one window, the type to choose and the focus on the title', () => {
    renderForm('/staff/points/new');

    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Nuevo punto' }));
    expect(control(/Nombre del punto/).value).toBe('');
    const radios = screen.getAllByRole('radio') as HTMLInputElement[];
    expect(radios.map((radio) => radio.labels?.[0].textContent?.split(' —')[0])).toEqual(['Fijo', 'Temporal']);
    expect(radios[0].checked).toBe(true);
    expect(screen.getAllByRole('group', { name: /Horario \d/ })).toHaveLength(1);
    expect(screen.queryByLabelText(/Primer día/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Cancelar' }).getAttribute('href')).toBe('/staff/points');
  });

  it('labels every control of a row with the row it belongs to', () => {
    renderForm('/staff/points/new');

    for (const label of ['Día', 'Abre', 'Cierra', 'Minutos por cupo', 'Personas por cupo']) {
      expect(control(`${label} del horario 1`)).toBeDefined();
    }
    // The only row cannot be removed: a point needs a window.
    expect(screen.queryByRole('button', { name: /^Quitar/ })).toBeNull();
  });

  it('sends the point as typed (times with seconds, comma decimals) and goes to the list with a notice', async () => {
    const { calls } = renderForm('/staff/points/new');
    fillBasics();

    press('Crear punto');

    expect(await screen.findByText('Lista con aviso created')).toBeDefined();
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].path).toBe('/api/v1/donation-points');
    expect(calls[0].headers.get('If-Match')).toBeNull();
    expect(calls[0].body).toEqual({
      name: 'Cruz Roja Cuenca',
      address: 'Av. Loja, Cuenca',
      lat: -2.9001,
      lon: -79.0059,
      type: 'FIXED',
      schedules: [{ dayOfWeek: 'MONDAY', opens: '08:00:00', closes: '12:00:00', slotMinutes: 30, capacity: 4 }],
    });
  });

  it('sends the dates of a temporary point, and none for a fixed one', async () => {
    const { calls } = renderForm('/staff/points/new');
    fillBasics();
    fireEvent.click(screen.getByRole('radio', { name: /Temporal/ }));
    type(/Primer día/, '2099-01-05');
    type(/Último día/, '2099-01-09');

    press('Crear punto');

    await screen.findByText('Lista con aviso created');
    expect(calls[0].body).toMatchObject({ type: 'TEMPORARY', validFrom: '2099-01-05', validTo: '2099-01-09' });
  });

  it('shows the saving state and sends once however many times the user presses save', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { calls } = renderForm('/staff/points/new', async () => {
      await gate;
      return json(POINT_FIXED, { status: 201 });
    });
    fillBasics();
    const submit = screen.getByRole('button', { name: 'Crear punto' });

    fireEvent.click(submit);
    fireEvent.click(screen.getByRole('button', { name: 'Guardando…' }));
    fireEvent.submit(submit.closest('form')!);

    expect(screen.getByRole('button', { name: 'Guardando…' }).getAttribute('aria-busy')).toBe('true');
    release();
    await screen.findByText('Lista con aviso created');
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  describe('the rules of the form', () => {
    function submitWith(changes: () => void) {
      const view = renderForm('/staff/points/new');
      fillBasics();
      changes();
      press('Crear punto');
      return view;
    }

    it('lists every problem of an empty form in one summary that takes the focus, and sends nothing', async () => {
      const { calls } = renderForm('/staff/points/new');

      press('Crear punto');

      const summary = await screen.findByRole('alert');
      expect(within(summary).getByText('Revisa estos datos antes de guardar.')).toBeDefined();
      expect(within(summary).getAllByRole('link').map((link) => link.textContent)).toEqual([
        'Nombre: Escribe el nombre del punto.',
        'Dirección: Escribe la dirección del punto.',
        'Latitud: Escribe la latitud como un número, por ejemplo -0.2102.',
        'Longitud: Escribe la longitud como un número, por ejemplo -78.5043.',
      ]);
      expect(summary.closest('[tabindex="-1"]')).toBe(document.activeElement);
      expect(calls).toHaveLength(0);
      // The messages are on the controls too, linked to them, and are not live regions of their own.
      const name = control(/Nombre del punto/);
      expect(name.getAttribute('aria-invalid')).toBe('true');
      const message = document.getElementById(name.getAttribute('aria-describedby')!.split(' ').pop()!)!;
      expect(message.textContent).toBe('Escribe el nombre del punto.');
      expect(message.getAttribute('role')).toBeNull();
      expect(screen.getAllByRole('alert')).toHaveLength(1);
    });

    it('takes the focus to the control when a summary link is followed', async () => {
      renderForm('/staff/points/new');
      press('Crear punto');

      fireEvent.click(await screen.findByRole('link', { name: /^Latitud:/ }));

      expect(document.activeElement).toBe(control(/Latitud/));
    });

    it('clears the message of a control when the user fixes it, without a new announcement', async () => {
      renderForm('/staff/points/new');
      press('Crear punto');
      await screen.findByRole('alert');

      type(/Nombre del punto/, 'Cruz Roja');

      expect(control(/Nombre del punto/).getAttribute('aria-invalid')).toBeNull();
      expect(screen.queryByText('Escribe el nombre del punto.', { selector: 'p' })).toBeNull();
    });

    it.each([
      ['a name over 120 characters', () => type(/Nombre del punto/, 'n'.repeat(121)), 'El nombre no puede tener más de 120 caracteres.'],
      ['an address over 250 characters', () => type(/Dirección/, 'a'.repeat(251)), 'La dirección no puede tener más de 250 caracteres.'],
      ['a latitude out of range', () => type(/Latitud/, '91'), 'La latitud debe estar entre -90 y 90.'],
      ['a longitude out of range', () => type(/Longitud/, '-181'), 'La longitud debe estar entre -180 y 180.'],
      ['a latitude that is not a number', () => type(/Latitud/, 'norte'), 'Escribe la latitud como un número, por ejemplo -0.2102.'],
    ])('rejects %s', async (_name, change, message) => {
      const { calls } = submitWith(change);

      expect(await screen.findByText(message, { selector: '.ui-field__error' })).toBeDefined();
      expect(calls).toHaveLength(0);
    });

    it('asks for both dates of a temporary point, in order and not in the past', async () => {
      const { calls } = submitWith(() => fireEvent.click(screen.getByRole('radio', { name: /Temporal/ })));
      expect(await screen.findByText('Indica el primer día de la jornada.', { selector: '.ui-field__error' })).toBeDefined();
      expect(screen.getByText('Indica el último día de la jornada.', { selector: '.ui-field__error' })).toBeDefined();

      type(/Primer día/, '2099-01-09');
      type(/Último día/, '2099-01-05');
      expect(screen.getByText('El último día no puede ser anterior al primero.', { selector: '.ui-field__error' })).toBeDefined();

      type(/Primer día/, '2020-01-01');
      type(/Último día/, '2020-01-05');
      expect(screen.getByText('El último día no puede ser anterior a hoy.', { selector: '.ui-field__error' })).toBeDefined();
      expect(calls).toHaveLength(0);
    });

    it.each([
      ['closing before opening', () => type('Cierra del horario 1', '07:00'), 'La hora de cierre debe ser posterior a la de apertura.'],
      ['an empty opening time', () => type('Abre del horario 1', ''), 'Indica la hora de apertura.'],
      ['a window that is not a whole number of slots', () => type('Cierra del horario 1', '12:10'), 'El tiempo entre apertura y cierre debe ser un múltiplo de los minutos por cupo.'],
      ['slot minutes below 5', () => type('Minutos por cupo del horario 1', '4'), 'Los minutos por cupo deben ser un número entero de 5 a 240.'],
      ['slot minutes above 240', () => type('Minutos por cupo del horario 1', '241'), 'Los minutos por cupo deben ser un número entero de 5 a 240.'],
      ['a capacity of 0', () => type('Personas por cupo del horario 1', '0'), 'Las personas por cupo deben ser un número entero de 1 a 500.'],
      ['a capacity above 500', () => type('Personas por cupo del horario 1', '501'), 'Las personas por cupo deben ser un número entero de 1 a 500.'],
    ])('rejects %s, on the row', async (_name, change, message) => {
      const { calls } = submitWith(change);

      const row = within(await screen.findByRole('group', { name: 'Horario 1' }));
      expect(row.getByText(message)).toBeDefined();
      expect(calls).toHaveLength(0);
    });

    it('rejects two windows of a day that overlap, naming the other one, and accepts them once they touch', async () => {
      const { calls } = submitWith(() => {
        press('Agregar horario');
        type('Día del horario 2', 'MONDAY');
        type('Abre del horario 2', '11:00');
        type('Cierra del horario 2', '15:00');
      });

      expect((await screen.findAllByText('Se cruza con el horario 2 del mismo día.')).length).toBeGreaterThan(0);
      expect(screen.getAllByText('Se cruza con el horario 1 del mismo día.').length).toBeGreaterThan(0);
      expect(screen.getByRole('group', { name: 'Horario 1' }).getAttribute('aria-describedby')).toBeTruthy();

      type('Abre del horario 2', '12:00');
      expect(screen.queryByText(/Se cruza con/)).toBeNull();
      press('Crear punto');
      await screen.findByText('Lista con aviso created');
      expect(calls).toHaveLength(1);
    });

    it('shows a summary link for a row and follows it to the control of that row', async () => {
      submitWith(() => type('Personas por cupo del horario 1', '0'));

      fireEvent.click(await screen.findByRole('link', { name: /^Horario 1: Las personas por cupo/ }));

      expect(document.activeElement).toBe(control('Personas por cupo del horario 1'));
    });
  });

  describe('the schedule rows', () => {
    it('adds a row for the next day and puts the focus on its day', () => {
      renderForm('/staff/points/new');

      press('Agregar horario');

      expect(screen.getAllByRole('group', { name: /Horario \d/ })).toHaveLength(2);
      expect(document.activeElement).toBe(control('Día del horario 2'));
      expect((document.activeElement as HTMLSelectElement).value).toBe('TUESDAY');
    });

    it('removes a row and moves the focus to the one that took its place or the one before, and keeps the last one', () => {
      renderForm('/staff/points/new');
      press('Agregar horario');
      press('Agregar horario');
      expect(screen.getAllByRole('button', { name: /^Quitar/ })).toHaveLength(3);

      press('Quitar horario 2');
      expect(screen.getAllByRole('group', { name: /Horario \d/ })).toHaveLength(2);
      // The rows are renumbered, and the focus is on the day of the row now in second place.
      expect(document.activeElement).toBe(control('Día del horario 2'));
      expect((document.activeElement as HTMLSelectElement).value).toBe('WEDNESDAY');

      press('Quitar horario 2');
      expect(document.activeElement).toBe(control('Día del horario 1'));
      // One row is left: it has no "Quitar", so the form cannot get to a point without windows.
      expect(screen.getAllByRole('group', { name: /Horario \d/ })).toHaveLength(1);
      expect(screen.queryByRole('button', { name: /^Quitar/ })).toBeNull();
    });

    it('keeps what was typed in a row when another row is removed', () => {
      renderForm('/staff/points/new');
      press('Agregar horario');
      type('Minutos por cupo del horario 2', '45');

      press('Quitar horario 1');

      expect(control('Minutos por cupo del horario 1').value).toBe('45');
    });

    it('refuses to save without a window: a stored point that has none must get one first', async () => {
      const { calls } = renderForm(EDIT_PATH, readPoint({ ...POINT_FIXED, schedules: [] }));
      await screen.findByDisplayValue('Cruz Roja Quito');
      expect(screen.getByText('Este punto no tiene horarios. Agrega al menos uno para poder guardarlo.')).toBeDefined();

      press('Guardar cambios');

      const summary = await screen.findByRole('alert');
      const link = within(summary).getByRole('link', { name: 'Agrega al menos un horario.' });
      expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(0);
      // The message is next to the control that adds a row, which it describes, and the summary leads to it.
      const add = screen.getByRole('button', { name: 'Agregar horario' });
      const message = document.getElementById(add.getAttribute('aria-describedby')!)!;
      expect(message.textContent).toBe('Agrega al menos un horario.');
      fireEvent.click(link);
      expect(document.activeElement).toBe(add);

      press('Agregar horario');
      press('Guardar cambios');
      await screen.findByText('Lista con aviso updated');
      expect((calls.find((call) => call.method === 'PUT')!.body as { schedules: unknown[] }).schedules).toHaveLength(1);
    });

    it('keeps a time with seconds as it is stored, so saving does not change what the user did not touch', async () => {
      const stored = { ...POINT_FIXED, schedules: [{ dayOfWeek: 'MONDAY' as const, opens: '08:00:30', closes: '12:00:30', slotMinutes: 30, capacity: 4 }] };
      const { calls } = renderForm(EDIT_PATH, readPoint(stored));
      await screen.findByDisplayValue('Cruz Roja Quito');
      expect(control('Abre del horario 1').value).toBe('08:00:30');

      press('Guardar cambios');

      await screen.findByText('Lista con aviso updated');
      expect((calls.find((call) => call.method === 'PUT')!.body as { schedules: unknown[] }).schedules).toEqual([
        { dayOfWeek: 'MONDAY', opens: '08:00:30', closes: '12:00:30', slotMinutes: 30, capacity: 4 },
      ]);
    });

    it('marks every control of a row as required', () => {
      renderForm('/staff/points/new');

      for (const label of ['Día del horario 1', 'Abre del horario 1', 'Cierra del horario 1', 'Minutos por cupo del horario 1', 'Personas por cupo del horario 1']) {
        const field = control(label);
        expect(field.required, label).toBe(true);
        expect(field.labels?.[0].textContent, label).toContain('(obligatorio)');
      }
    });

    it.each(['0x1E', '1e1', '1.5'])('does not take %j as a number of minutes', async (text) => {
      const { calls } = renderForm('/staff/points/new');
      fillBasics();
      type('Minutos por cupo del horario 1', text);

      press('Crear punto');

      expect(await screen.findByText(/Los minutos por cupo deben ser un número entero/, { selector: '.ui-field__error' })).toBeDefined();
      expect(calls).toHaveLength(0);
    });

    it('stops adding at 28 rows and says so', () => {
      renderForm('/staff/points/new');
      for (let rows = 1; rows < 28; rows += 1) press('Agregar horario');

      expect(screen.getAllByRole('group', { name: /Horario \d/ })).toHaveLength(28);
      expect((screen.getByRole('button', { name: 'Agregar horario' }) as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getByText('Llegaste al máximo de 28 horarios.')).toBeDefined();
    });
  });

  it('fills latitude and longitude from a pair pasted into the latitude', () => {
    renderForm('/staff/points/new');

    type(/Latitud/, '-0.2102, -78.5043');

    expect(control(/Latitud/).value).toBe('-0.2102');
    expect(control(/Longitud/).value).toBe('-78.5043');
  });

  it('does not split a single number written with a decimal comma', () => {
    renderForm('/staff/points/new');

    type(/Latitud/, '-0,2102');

    expect(control(/Latitud/).value).toBe('-0,2102');
    expect(control(/Longitud/).value).toBe('');
  });

  it('offers a map link only once the coordinates are usable', () => {
    renderForm('/staff/points/new');
    expect(screen.queryByRole('link', { name: /Ver en el mapa/ })).toBeNull();

    type(/Latitud/, '-0.2102');
    type(/Longitud/, '-78.5043');

    const link = screen.getByRole('link', { name: /Ver en el mapa/ });
    expect(link.getAttribute('href')).toBe('https://www.openstreetmap.org/?mlat=-0.2102&mlon=-78.5043#map=17/-0.2102/-78.5043');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  describe('when the API refuses', () => {
    const answer = (response: () => Response) => {
      const view = renderForm('/staff/points/new', response);
      fillBasics();
      press('Crear punto');
      return view;
    };

    it('puts the fields of a 400 on their controls and in the summary', async () => {
      answer(() => problem(PROBLEM_INVALID_POINT_REQUEST, 400));

      const summary = await screen.findByRole('alert');

      expect(within(summary).getByText('El servidor no aceptó algunos datos. Revisa los campos marcados.')).toBeDefined();
      expect(within(summary).getAllByRole('link').map((link) => link.textContent)).toEqual([
        'Latitud: El servidor no aceptó este dato. Revísalo.',
        'Nombre: El servidor no aceptó este dato. Revísalo.',
      ]);
      expect(control(/Latitud/).getAttribute('aria-invalid')).toBe('true');
      // Changing a value clears what the server said.
      type(/Latitud/, '-2.9');
      expect(control(/Latitud/).getAttribute('aria-invalid')).toBeNull();
    });

    it('maps a field of a row named by the server to that row', async () => {
      answer(() => problem({ ...PROBLEM_INVALID_POINT_REQUEST, fields: ['schedules[0].slotMinutes'] }, 400));

      await screen.findByRole('alert');

      expect(within(screen.getByRole('group', { name: 'Horario 1' })).getByText('El servidor no aceptó este dato. Revísalo.')).toBeDefined();
    });

    it('maps the field schedules of a 400 to the control that adds a row', async () => {
      answer(() => problem({ ...PROBLEM_INVALID_POINT_REQUEST, fields: ['schedules'] }, 400));

      const summary = await screen.findByRole('alert');
      const link = within(summary).getByRole('link', { name: 'El servidor no aceptó los horarios. Agrega al menos uno y revisa los demás.' });
      const add = screen.getByRole('button', { name: 'Agregar horario' });

      expect(document.getElementById(add.getAttribute('aria-describedby')!)?.textContent).toContain('El servidor no aceptó los horarios.');
      fireEvent.click(link);
      expect(document.activeElement).toBe(add);
    });

    it('shows the Spanish detail of a 422 invalid-point and never the English reason', async () => {
      answer(() => problem(PROBLEM_INVALID_POINT, 422));

      const alert = await screen.findByRole('alert');

      expect(alert.textContent).toContain('El punto no cumple una regla de Yawar, así que no se guardó.');
      expect(alert.textContent).toContain('Los datos del punto no cumplen las reglas de negocio.');
      expect(document.body.textContent).not.toContain('validTo is before today');
    });

    it('says the account has no permission after a 403', async () => {
      answer(() => new Response(null, { status: 403 }));

      expect((await screen.findByRole('alert')).textContent).toContain('Tu cuenta no tiene permiso para guardar puntos de donación.');
      expect(screen.getByRole('link', { name: 'Volver a la lista' })).toBeDefined();
    });

    it('asks to sign in again after a 401 and comes back to this screen', async () => {
      const { auth } = answer(() => new Response(null, { status: 401 }));

      await screen.findByText('Tu sesión expiró. Vuelve a ingresar.');
      fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));

      expect(auth.login).toHaveBeenCalledWith('/staff/points/new');
    });

    it('keeps the form and offers to save again after a failure of the service', async () => {
      let calls = 0;
      answer(() => (++calls === 1 ? new Response(null, { status: 503 }) : json(POINT_FIXED, { status: 201 })));

      await screen.findByText(/El servicio no está disponible en este momento; inténtalo de nuevo/);
      expect(control(/Nombre del punto/).value).toBe('Cruz Roja Cuenca');
      press('Guardar de nuevo');

      await screen.findByText('Lista con aviso created');
    });

    it('saves again through the same checks as the first time: a form that is no longer valid is not sent', async () => {
      const view = answer(() => new Response(null, { status: 503 }));
      await screen.findByText(/El servicio no está disponible en este momento/);
      type(/Nombre del punto/, '');

      press('Guardar de nuevo');

      expect(await screen.findByText('Nombre: Escribe el nombre del punto.')).toBeDefined();
      expect(view.calls).toHaveLength(1);
    });

    describe('a create whose answer never came: the point may exist', () => {
      const NETWORK = () => {
        throw new TypeError('Failed to fetch');
      };

      it.each([
        ['no connection or a timeout', NETWORK],
        ['a 502', () => new Response(null, { status: 502 })],
        ['a 504', () => new Response(null, { status: 504 })],
      ])('after %s it says so, links to the list and does not offer a blind "Guardar de nuevo"', async (_name, response) => {
        answer(response);

        const alert = await screen.findByRole('alert');

        expect(alert.textContent).toContain('Puede que el punto se haya creado. Revisa la lista antes de volver a intentarlo.');
        const link = within(alert).getByRole('link', { name: /Ver la lista de puntos/ });
        expect(link.getAttribute('href')).toBe('/staff/points');
        expect(link.getAttribute('target')).toBe('_blank');
        expect(screen.queryByRole('button', { name: 'Guardar de nuevo' })).toBeNull();
        expect(control(/Nombre del punto/).value).toBe('Cruz Roja Cuenca');
        // After the warning there is an explicit, secondary way to try again.
        expect(within(alert).getByRole('button', { name: 'Intentar de nuevo' })).toBeDefined();
      });

      it('sends a second POST only when the user asks, through the normal checks', async () => {
        let attempts = 0;
        const view = answer(() => (++attempts === 1 ? new Response(null, { status: 504 }) : json(POINT_FIXED, { status: 201 })));
        await screen.findByText(/Puede que el punto se haya creado/);
        expect(view.calls).toHaveLength(1);

        press('Intentar de nuevo');

        await screen.findByText('Lista con aviso created');
        expect(view.calls.filter((call) => call.method === 'POST')).toHaveLength(2);
      });

      it('does not apply to a 503 of the service, which refused the request', async () => {
        answer(() => new Response(null, { status: 503 }));

        await screen.findByText(/El servicio no está disponible en este momento/);

        expect(screen.queryByText(/Puede que el punto se haya creado/)).toBeNull();
        expect(screen.getByRole('button', { name: 'Guardar de nuevo' })).toBeDefined();
      });
    });
  });
});

describe('editing a point', () => {
  it('reads the point, fills the form with it and shows the type as text, not as a choice', async () => {
    const { calls } = renderForm(EDIT_PATH, readPoint());

    await screen.findByDisplayValue('Cruz Roja Quito');

    expect(calls[0]).toMatchObject({ method: 'GET', path: `/api/v1/donation-points/${POINT_FIXED.id}` });
    expect(screen.getByRole('heading', { level: 1, name: 'Editar punto' })).toBeDefined();
    expect(control(/Dirección/).value).toBe('Av. Colombia y Elia Liut, Quito');
    expect(control(/Latitud/).value).toBe('-0.2102');
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.getByText('Fijo', { selector: 'strong' })).toBeDefined();
    expect(screen.getByText(/El tipo no se puede cambiar/)).toBeDefined();
    // Plain text in a description list, not a paragraph named by aria-labelledby.
    expect(screen.getByText('Tipo de punto', { selector: 'dt' })).toBeDefined();
    expect(document.querySelector('[aria-labelledby="point-type-label"]')).toBeNull();
    expect(screen.getAllByRole('group', { name: /Horario \d/ })).toHaveLength(7);
    expect(control('Abre del horario 6').value).toBe('14:00');
    expect((control('Día del horario 6') as unknown as HTMLSelectElement).value).toBe('FRIDAY');
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDefined();
  });

  it('pre-fills the dates of a temporary point', async () => {
    renderForm(`/staff/points/${POINT_TEMPORARY.id}/edit`, readPoint(POINT_TEMPORARY));

    await screen.findByDisplayValue('Jornada Universidad Central');

    expect(control(/Primer día/).value).toBe('2026-12-14');
    expect(control(/Último día/).value).toBe('2026-12-18');
  });

  it('saves with If-Match exactly as read, without the type, and goes to the list with a notice', async () => {
    const { calls } = renderForm(EDIT_PATH, readPoint());
    await screen.findByDisplayValue('Cruz Roja Quito');
    type(/Nombre del punto/, 'Cruz Roja Quito Norte');

    press('Guardar cambios');

    expect(await screen.findByText('Lista con aviso updated')).toBeDefined();
    const put = calls.find((call) => call.method === 'PUT')!;
    expect(put.path).toBe(`/api/v1/donation-points/${POINT_FIXED.id}`);
    expect(put.headers.get('If-Match')).toBe('"3"');
    expect(put.body).toMatchObject({ name: 'Cruz Roja Quito Norte', status: 'ACTIVE', lat: -0.2102 });
    expect(Object.keys(put.body as object)).not.toContain('type');
    expect(Object.keys(put.body as object)).not.toContain('validFrom');
    expect((put.body as { schedules: unknown[] }).schedules).toHaveLength(7);
  });

  it('does not read the point again when the window regains focus: the ETag stays the one of the read', async () => {
    const { calls } = renderForm(EDIT_PATH, readPoint());
    await screen.findByDisplayValue('Cruz Roja Quito');

    act(() => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(calls.filter((call) => call.method === 'GET')).toHaveLength(1);
  });

  describe('412: somebody else saved first', () => {
    const NEWER: PointResponse = { ...POINT_FIXED, name: 'Cruz Roja Quito (otro nombre)', address: 'Otra dirección' };

    function setup() {
      let version = '"3"';
      let current: PointResponse = POINT_FIXED;
      const view = renderForm(EDIT_PATH, (call) => {
        if (call.method === 'GET') return json(current, { headers: { ETag: version } });
        return call.headers.get('If-Match') === version ? json({ ...current, name: 'Guardado' }, { headers: { ETag: '"6"' } }) : problem(PROBLEM_STALE_POINT, 412);
      });
      return {
        ...view,
        editElsewhere() {
          version = '"5"';
          current = NEWER;
        },
      };
    }

    it('explains, keeps what was typed and offers the honest way on: discard and load', async () => {
      const view = setup();
      await screen.findByDisplayValue('Cruz Roja Quito');
      type(/Nombre del punto/, 'Mi nombre');
      view.editElsewhere();

      press('Guardar cambios');

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toContain('Otra persona modificó este punto mientras lo editabas. No se guardó nada.');
      expect(alert.textContent).toContain('Tus cambios siguen en el formulario, sin guardar: puedes copiarlos desde ahí.');
      expect(control(/Nombre del punto/).value).toBe('Mi nombre');
      expect(within(alert).getByRole('button', { name: 'Descartar mis cambios y cargar la versión actual' })).toBeDefined();
      // Saving over somebody else's edit is the lost update If-Match exists to prevent: it is not offered.
      expect(screen.queryByRole('button', { name: /de todos modos/ })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Cargar la versión actual' })).toBeNull();
      expect(alert.closest('[tabindex="-1"]')).toBe(document.activeElement);
    });

    it('has the focus on the notice from the moment it is on the page, also on a slow machine', async () => {
      onASlowMachine();
      const view = setup();
      await screen.findByDisplayValue('Cruz Roja Quito');
      type(/Nombre del punto/, 'Mi nombre');
      view.editElsewhere();
      const seen = atFirstSight(
        () => screen.queryByRole('alert'),
        (alert) => ({ notice: alert.closest('[tabindex="-1"]'), focused: document.activeElement }),
      );

      press('Guardar cambios');

      const { notice, focused } = await seen;
      expect(notice).not.toBeNull();
      expect(focused).toBe(notice);
    });

    it('loads the current version on request, with a status message, and then saves with the new ETag', async () => {
      const view = setup();
      await screen.findByDisplayValue('Cruz Roja Quito');
      type(/Nombre del punto/, 'Mi nombre');
      view.editElsewhere();
      press('Guardar cambios');
      await screen.findByRole('alert');

      press('Descartar mis cambios y cargar la versión actual');

      await screen.findByDisplayValue('Cruz Roja Quito (otro nombre)');
      expect(screen.getByRole('status', { name: '' }).textContent).toContain('Cargamos la versión actual del punto.');
      expect(screen.queryByText('Otra persona modificó este punto mientras lo editabas. No se guardó nada.')).toBeNull();
      press('Guardar cambios');
      await screen.findByText('Lista con aviso updated');
      const puts = view.calls.filter((call) => call.method === 'PUT');
      expect(puts.map((call) => call.headers.get('If-Match'))).toEqual(['"3"', '"5"']);
    });

    it('never saves what was typed over the other version: saving again sends the same ETag and is refused again', async () => {
      const view = setup();
      await screen.findByDisplayValue('Cruz Roja Quito');
      type(/Nombre del punto/, 'Mi nombre');
      view.editElsewhere();
      press('Guardar cambios');
      await screen.findByRole('alert');

      press('Guardar cambios');

      await waitFor(() => expect(view.calls.filter((call) => call.method === 'PUT')).toHaveLength(2));
      await screen.findByText('Otra persona modificó este punto mientras lo editabas. No se guardó nada.');
      const puts = view.calls.filter((call) => call.method === 'PUT');
      expect(puts.map((call) => call.headers.get('If-Match'))).toEqual(['"3"', '"3"']);
      expect(view.calls.filter((call) => call.method === 'GET')).toHaveLength(1);
      expect(control(/Nombre del punto/).value).toBe('Mi nombre');
    });

    it('tells the point was closed meanwhile instead of loading it', async () => {
      let closed = false;
      renderForm(EDIT_PATH, (call) => {
        if (call.method === 'GET') return closed ? json({ ...POINT_FIXED, status: 'CLOSED' }, { headers: { ETag: '"9"' } }) : json(POINT_FIXED, { headers: { ETag: '"3"' } });
        closed = true;
        return problem(PROBLEM_STALE_POINT, 412);
      });
      await screen.findByDisplayValue('Cruz Roja Quito');
      press('Guardar cambios');
      await screen.findByRole('button', { name: 'Descartar mis cambios y cargar la versión actual' });

      press('Descartar mis cambios y cargar la versión actual');

      expect(await screen.findByText('Este punto ya está cerrado y no se puede modificar.')).toBeDefined();
    });
  });

  describe('other answers of the PUT', () => {
    const fail = async (response: () => Response) => {
      const view = renderForm(EDIT_PATH, (call) => (call.method === 'GET' ? json(POINT_FIXED, { headers: { ETag: '"3"' } }) : response()));
      await screen.findByDisplayValue('Cruz Roja Quito');
      press('Guardar cambios');
      return view;
    };

    it('409 concurrent-change: nothing was saved, repeat', async () => {
      await fail(() => problem(PROBLEM_CONCURRENT_CHANGE, 409));

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toContain('El punto se estaba modificando al mismo tiempo. No se guardó nada: vuelve a pulsar Guardar.');
      expect(control(/Nombre del punto/).value).toBe('Cruz Roja Quito');
      expect(within(alert).getByRole('button', { name: 'Guardar de nuevo' })).toBeDefined();
    });

    it('422 point-closed: explains and offers to go back', async () => {
      await fail(() => problem(PROBLEM_POINT_CLOSED, 422));

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toContain('Este punto ya está cerrado y no se puede modificar.');
      expect(within(alert).getByRole('link', { name: 'Volver a la lista' }).getAttribute('href')).toBe('/staff/points');
    });

    it('422 invalid-point: shows the detail of the API', async () => {
      await fail(() => problem(PROBLEM_INVALID_POINT, 422));

      expect((await screen.findByRole('alert')).textContent).toContain('Los datos del punto no cumplen las reglas de negocio.');
    });

    it('428 if-match-required: offers to load the current version, saying that the changes are discarded', async () => {
      await fail(() => problem(PROBLEM_IF_MATCH_REQUIRED, 428));

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toContain('No pudimos confirmar la versión del punto.');
      expect(within(alert).getByRole('button', { name: 'Descartar mis cambios y cargar la versión actual' })).toBeDefined();
    });

    it.each([
      ['no connection', () => { throw new TypeError('Failed to fetch'); }],
      ['a 504', () => new Response(null, { status: 504 })],
    ])('an edit that did not get an answer (%s) can be saved again: the PUT carries If-Match', async (_name, response) => {
      await fail(response);

      const alert = await screen.findByRole('alert');

      expect(alert.textContent).not.toContain('Puede que el punto se haya creado');
      expect(within(alert).getByRole('button', { name: 'Guardar de nuevo' })).toBeDefined();
    });

    it('404: the point is gone', async () => {
      await fail(() => problem(PROBLEM_POINT_NOT_FOUND, 404));

      expect((await screen.findByRole('alert')).textContent).toContain('Este punto ya no existe.');
    });

    it('403: no permission', async () => {
      await fail(() => new Response(null, { status: 403 }));

      expect((await screen.findByRole('alert')).textContent).toContain('Tu cuenta no tiene permiso para guardar puntos de donación.');
    });

    it('401: asks to sign in again and returns to the edit of the point', async () => {
      const { auth } = await fail(() => new Response(null, { status: 401 }));
      await screen.findByText('Tu sesión expiró. Vuelve a ingresar.');

      fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));

      expect(auth.login).toHaveBeenCalledWith(EDIT_PATH);
    });
  });

  describe('when the point cannot be read', () => {
    it('404: says it does not exist', async () => {
      renderForm(EDIT_PATH, () => problem(PROBLEM_POINT_NOT_FOUND, 404));

      expect((await screen.findByRole('alert')).textContent).toContain('No encontramos este punto.');
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull();
    });

    it('401: offers to sign in again', async () => {
      const { auth } = renderForm(EDIT_PATH, () => new Response(null, { status: 401 }));

      await screen.findByText('Tu sesión expiró. Vuelve a ingresar.');
      fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));

      expect(auth.login).toHaveBeenCalledWith(EDIT_PATH);
    });

    it('403: no permission, no retry', async () => {
      renderForm(EDIT_PATH, () => new Response(null, { status: 403 }));

      expect((await screen.findByRole('alert')).textContent).toContain('no tiene permiso para gestionar puntos');
      expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    });

    it('503: offers to retry and shows the form when it recovers', async () => {
      let calls = 0;
      renderForm(EDIT_PATH, () => (++calls <= 2 ? problem({ ...PROBLEM_CONCURRENT_CHANGE, status: 503 }, 503) : json(POINT_FIXED, { headers: { ETag: '"3"' } })));

      await waitFor(() => expect(screen.getByRole('button', { name: 'Reintentar' })).toBeDefined(), { timeout: 4000 });
      press('Reintentar');

      expect(await screen.findByDisplayValue('Cruz Roja Quito')).toBeDefined();
    });

    it('shows a loading state first', () => {
      renderForm(EDIT_PATH, readPoint());

      expect(screen.getByText('Cargando el punto…')).toBeDefined();
    });

    it('a closed point is not edited: says so and goes back', async () => {
      renderForm(`/staff/points/${POINT_CLOSED.id}/edit`, readPoint(POINT_CLOSED));

      expect(await screen.findByText('Este punto está cerrado y no se puede editar.')).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Guardar cambios' })).toBeNull();
      expect(screen.getByRole('link', { name: 'Volver a la lista' })).toBeDefined();
    });
  });
});
