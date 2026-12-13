import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient, type PointPageResponse } from '@yawar/shared';
import { POINT_FIXED, POINT_TEMPORARY, POINTS_PAGE_ONLY } from '@yawar/shared/testing';
import {
  APPOINTMENT_BOOKED,
  APPOINTMENT_COMPLETED,
  APPOINTMENT_MOVED,
  PROBLEM_ALREADY_BOOKED,
  PROBLEM_APPOINTMENT_BUSY,
  PROBLEM_NOT_BOOKABLE_STATE,
  PROBLEM_NOT_ELIGIBLE,
  PROBLEM_SLOT_FULL,
  PROBLEM_STALE_APPOINTMENT,
} from '@yawar/shared/testing/booking';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../../api/context';
import { AuthContext, type AuthContextValue } from '../../auth/context';
import { RescheduleDialog } from './RescheduleDialog';

type Reply = () => Response | Promise<Response>;
const problem = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json' } });
const moved = () => Response.json(APPOINTMENT_MOVED, { status: 200, headers: { ETag: '"1"' } });

interface Gateway {
  /** What GET /donation-points answers, one per read; the last repeats. */
  lists?: PointPageResponse[];
  /** What PUT answers, in order; the last repeats. */
  puts: Reply[];
  /** What GET /appointments/{id} answers. */
  get?: Reply;
}

function renderDialog({ lists = [POINTS_PAGE_ONLY], puts, get }: Gateway) {
  let reads = 0;
  let writes = 0;
  const calls: Array<{ method: string; url: string; ifMatch: string | null; body: unknown }> = [];
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const method = init?.method ?? 'GET';
    const url = String(input);
    calls.push({ method, url, ifMatch: new Headers(init?.headers).get('If-Match'), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (method === 'PUT') return puts[Math.min(writes++, puts.length - 1)]();
    if (url.includes('/donation-points')) return Response.json(lists[Math.min(reads++, lists.length - 1)]);
    if (get) return get();
    return Response.json(APPOINTMENT_BOOKED, { headers: { ETag: '"0"' } });
  });
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const onClose = vi.fn();
  const auth: AuthContextValue = {
    state: { status: 'authenticated', session: { name: 'Ana Torres', roles: ['donor'] } },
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
          <MemoryRouter>
            <RescheduleDialog appointment={APPOINTMENT_BOOKED} onClose={onClose} />
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  const puts_ = () => calls.filter((call) => call.method === 'PUT');
  return { fetchMock, calls, puts: puts_, invalidate, onClose, auth, client };
}

afterEach(cleanup);

const MONDAY_0830 = 'Reprogramar para el lunes 14 de diciembre a las 08:30, 1 cupo';
const WEDNESDAY_0900 = 'Reprogramar para el miércoles 16 de diciembre a las 09:00, 5 cupos';
const pickSlot = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
const confirmButton = () => screen.findByRole('button', { name: 'Confirmar reprogramación' });

describe('RescheduleDialog: choosing the new slot', () => {
  it('lists the point of the appointment first, then the others, without the slot it already has or points with no free slot', async () => {
    renderDialog({ puts: [moved] });

    await screen.findByRole('heading', { level: 3, name: /Cruz Roja Quito/ });
    const headings = screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);

    expect(headings).toEqual(['Cruz Roja Quito (tu punto)', 'Jornada Universidad Central']);
    expect(screen.queryByRole('button', { name: /lunes 14 de diciembre a las 08:00/ })).toBeNull();
    expect(screen.getByRole('button', { name: MONDAY_0830 })).toBeDefined();
    expect(screen.getByRole('button', { name: WEDNESDAY_0900 })).toBeDefined();
  });

  it('puts the other points first only when the point of the appointment has nothing else free', async () => {
    renderDialog({ lists: [{ ...POINTS_PAGE_ONLY, items: [POINT_TEMPORARY, { ...POINT_FIXED, freeSlots: [POINT_FIXED.freeSlots[0]] }] }], puts: [moved] });

    await screen.findByRole('button', { name: WEDNESDAY_0900 });

    expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['Jornada Universidad Central']);
  });

  it('says so when no other slot is free', async () => {
    renderDialog({ lists: [{ ...POINTS_PAGE_ONLY, items: [] }], puts: [moved] });

    expect(await screen.findByText('No hay otros horarios disponibles por ahora.')).toBeDefined();
  });

  it('shows the loading state and an error with a retry when the points cannot be read', async () => {
    let fail = true;
    const fetchMock = vi.fn<typeof fetch>(async () => (fail ? problem(503, { status: 503 }) : Response.json(POINTS_PAGE_ONLY)));
    const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthContext.Provider value={{ state: { status: 'authenticated', session: { name: 'Ana Torres', roles: ['donor'] } } } as AuthContextValue}>
          <ApiContext.Provider value={api}>
            <MemoryRouter>
              <RescheduleDialog appointment={APPOINTMENT_BOOKED} onClose={vi.fn()} />
            </MemoryRouter>
          </ApiContext.Provider>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    expect(screen.getByText('Cargando horarios…')).toBeDefined();
    expect(await screen.findByText('No pudimos cargar los horarios')).toBeDefined();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('button', { name: MONDAY_0830 })).toBeDefined();
  });
});

describe('RescheduleDialog: confirming', () => {
  it('shows the current and the new appointment and sends nothing until the donor confirms', async () => {
    const { puts } = renderDialog({ puts: [moved] });

    await pickSlot(MONDAY_0830);

    const dialog = screen.getByRole('dialog', { name: 'Confirma la reprogramación' });
    expect(dialog.textContent).toContain('Cruz Roja Quito, el lunes 14 de diciembre a las 08:00');
    expect(dialog.textContent).toContain('Av. Colombia y Elia Liut, Quito');
    expect(dialog.textContent).toContain('08:30 (hora de Ecuador)');
    expect(puts()).toHaveLength(0);
    const confirm = await confirmButton();
    await waitFor(() => expect(document.activeElement).toBe(confirm));
  });

  it('does not take the focus back to the main button when the slots are read again in the background', async () => {
    // The second read of the points differs from the first, so the dialog renders again with new data.
    const { client, calls } = renderDialog({ lists: [POINTS_PAGE_ONLY, { ...POINTS_PAGE_ONLY, items: [POINT_FIXED] }], puts: [moved] });
    await pickSlot(MONDAY_0830);
    const confirm = await confirmButton();
    await waitFor(() => expect(document.activeElement).toBe(confirm));
    const other = screen.getByRole('button', { name: 'Elegir otro horario' });
    other.focus();
    const reads = () => calls.filter((call) => call.url.includes('/donation-points')).length;
    const before = reads();

    await act(async () => {
      await client.invalidateQueries({ queryKey: ['donation-points'] });
      // The observers of the query are told in a task of their own: give React the time to render the new data.
      await new Promise((resolve) => setTimeout(resolve, 30));
    });

    expect(reads()).toBeGreaterThan(before);
    expect(screen.queryByRole('button', { name: 'Elegir otro horario' })).toBe(other);
    expect(document.activeElement).toBe(other);
  });

  it('goes back to the choice from "Elegir otro horario" and puts the focus on the first slot', async () => {
    renderDialog({ puts: [moved] });
    await pickSlot(MONDAY_0830);

    fireEvent.click(screen.getByRole('button', { name: 'Elegir otro horario' }));

    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: MONDAY_0830 })));
  });

  it('sends one PUT with the slot and the ETag of the appointment in If-Match, then says the new day and hour', async () => {
    const { puts, invalidate } = renderDialog({ puts: [moved] });
    await pickSlot(MONDAY_0830);

    fireEvent.click(await confirmButton());

    expect(await screen.findByRole('dialog', { name: 'Tu cita se reprogramó' })).toBeDefined();
    expect(puts()).toHaveLength(1);
    expect(puts()[0].url).toBe(`http://gateway/api/v1/appointments/${APPOINTMENT_BOOKED.id}`);
    expect(puts()[0].ifMatch).toBe('"0"');
    expect(puts()[0].body).toEqual({ slotId: POINT_FIXED.freeSlots[1].id });
    expect(screen.getByRole('status').textContent).toBe('Tu cita se reprogramó para Cruz Roja Quito el lunes 14 de diciembre a las 08:30 (hora de Ecuador).');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['appointments', 'me'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['donation-points'] });
  });

  it('hands the text to the page when the donor closes the dialog after the change', async () => {
    const { onClose } = renderDialog({ puts: [moved] });
    await pickSlot(MONDAY_0830);
    fireEvent.click(await confirmButton());
    await screen.findByRole('dialog', { name: 'Tu cita se reprogramó' });

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));

    expect(onClose).toHaveBeenCalledWith({
      kind: 'rescheduled',
      text: 'Tu cita se reprogramó para Cruz Roja Quito el lunes 14 de diciembre a las 08:30 (hora de Ecuador).',
    });
  });

  it('ignores a second press while the request is out', async () => {
    let answer: (response: Response) => void = () => {};
    const { puts } = renderDialog({ puts: [() => new Promise<Response>((resolve) => (answer = resolve))] });
    await pickSlot(MONDAY_0830);

    const button = await confirmButton();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(puts()).toHaveLength(1));

    expect(screen.getByRole('status').textContent).toBe('Reprogramando tu cita…');
    expect((screen.getByRole('button', { name: 'Cerrar diálogo' }) as HTMLButtonElement).disabled).toBe(true);
    answer(moved());
    await screen.findByRole('dialog', { name: 'Tu cita se reprogramó' });
    expect(puts()).toHaveLength(1);
  });
});

describe('RescheduleDialog: what each answer says', () => {
  it('on 409 slot-full goes back to the choice, reads the slots again and says the place is gone', async () => {
    const { calls } = renderDialog({
      lists: [POINTS_PAGE_ONLY, { ...POINTS_PAGE_ONLY, items: [POINT_TEMPORARY] }],
      puts: [() => problem(409, PROBLEM_SLOT_FULL)],
    });
    await pickSlot(MONDAY_0830);

    fireEvent.click(await confirmButton());

    expect((await screen.findByRole('status')).textContent).toContain('Ese cupo ya no está disponible. Elige otro horario.');
    await waitFor(() => expect(calls.filter((call) => call.url.includes('/donation-points'))).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole('button', { name: MONDAY_0830 })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: WEDNESDAY_0900 })));
  });

  it('on 409 already-booked goes back to the choice too', async () => {
    renderDialog({ puts: [() => problem(409, PROBLEM_ALREADY_BOOKED)] });
    await pickSlot(MONDAY_0830);

    fireEvent.click(await confirmButton());

    expect((await screen.findByRole('status')).textContent).toContain('Ya tienes una cita para ese día');
  });

  it('on 422 not-eligible says from which day she can donate, as a local date, and goes back to the choice of a later slot', async () => {
    renderDialog({ puts: [() => problem(422, PROBLEM_NOT_ELIGIBLE)] });
    await pickSlot(WEDNESDAY_0900);

    fireEvent.click(await confirmButton());

    expect((await screen.findByRole('status')).textContent).toBe('Puedes donar desde el 4 de marzo de 2027. Elige un horario desde ese día.');
    expect(await screen.findByRole('button', { name: WEDNESDAY_0900 })).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });

  it('on 409 not-bookable-state closes asking the page to read the list again', async () => {
    const { onClose } = renderDialog({ puts: [() => problem(409, PROBLEM_NOT_BOOKABLE_STATE)] });
    await pickSlot(MONDAY_0830);

    fireEvent.click(await confirmButton());
    const alert = await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));

    expect(alert.textContent).toContain('ya no se puede reprogramar');
    expect(onClose).toHaveBeenCalledWith({ kind: 'refresh', text: alert.textContent });
  });

  it('on 412 reads the appointment again, keeps the choice, and asks again with the NEW ETag', async () => {
    const { puts, calls } = renderDialog({
      puts: [() => problem(412, PROBLEM_STALE_APPOINTMENT), moved],
      get: () => Response.json({ ...APPOINTMENT_BOOKED, etag: '"5"' }, { headers: { ETag: '"5"' } }),
    });
    await pickSlot(MONDAY_0830);

    fireEvent.click(await confirmButton());

    expect((await screen.findByRole('status')).textContent).toContain('Tu cita cambió desde otro dispositivo');
    expect(calls.filter((call) => call.method === 'GET' && call.url.endsWith(APPOINTMENT_BOOKED.id))).toHaveLength(1);
    expect(screen.getByRole('dialog', { name: 'Confirma la reprogramación' }).textContent).toContain('08:30');
    fireEvent.click(await confirmButton());
    await screen.findByRole('dialog', { name: 'Tu cita se reprogramó' });

    expect(puts().map((call) => call.ifMatch)).toEqual(['"0"', '"5"']);
  });

  it('on 412 shows the appointment as it is NOW before she confirms again: where it is, which slot is left out, which point is first', async () => {
    // Another device moved the appointment to Friday 19:00 of the same point and the version is now "5".
    const elsewhere = { ...APPOINTMENT_BOOKED, slotId: POINT_FIXED.freeSlots[3].id, startsAt: POINT_FIXED.freeSlots[3].startsAt, etag: '"5"' };
    const { puts } = renderDialog({
      puts: [() => problem(412, PROBLEM_STALE_APPOINTMENT), moved],
      get: () => Response.json(elsewhere, { headers: { ETag: '"5"' } }),
    });
    await pickSlot(MONDAY_0830);

    fireEvent.click(await confirmButton());

    const dialog = await screen.findByRole('dialog', { name: 'Confirma la reprogramación' });
    await waitFor(() => expect(dialog.textContent).toContain('Cruz Roja Quito, el viernes 18 de diciembre a las 19:00'));
    expect(dialog.textContent).not.toContain('Cruz Roja Quito, el lunes 14 de diciembre a las 08:00');
    // Back at the choice: the slot she holds now is no longer offered, and the one she gave up is.
    fireEvent.click(screen.getByRole('button', { name: 'Elegir otro horario' }));
    expect(await screen.findByRole('button', { name: /^Reprogramar para el lunes 14 de diciembre a las 08:00, 3 cupos/ })).toBeDefined();
    expect(screen.queryByRole('button', { name: /viernes 18 de diciembre a las 19:00/ })).toBeNull();
    // And the next PUT goes with the version she saw.
    await pickSlot(MONDAY_0830);
    fireEvent.click(await confirmButton());
    await screen.findByRole('dialog', { name: 'Tu cita se reprogramó' });
    expect(puts().map((call) => call.ifMatch)).toEqual(['"0"', '"5"']);
  });

  it('on 412 lists the point where the appointment is now first', async () => {
    // Another device moved it to the other point.
    const held = POINT_TEMPORARY.freeSlots[0];
    const temporary = { ...POINT_TEMPORARY, freeSlots: [held, { ...held, id: 'a2000000-0000-4000-8000-000000000002', startsAt: '2026-12-16T14:30:00Z' }] };
    const elsewhere = { ...APPOINTMENT_BOOKED, pointId: POINT_TEMPORARY.id, pointName: POINT_TEMPORARY.name, slotId: held.id, startsAt: held.startsAt, etag: '"2"' };
    renderDialog({
      lists: [{ ...POINTS_PAGE_ONLY, items: [POINT_FIXED, temporary] }],
      puts: [() => problem(412, PROBLEM_STALE_APPOINTMENT)],
      get: () => Response.json(elsewhere, { headers: { ETag: '"2"' } }),
    });
    await pickSlot(MONDAY_0830);
    fireEvent.click(await confirmButton());
    await screen.findByRole('dialog', { name: 'Confirma la reprogramación' });

    fireEvent.click(screen.getByRole('button', { name: 'Elegir otro horario' }));

    await screen.findByRole('heading', { level: 3, name: /Jornada Universidad Central/ });
    expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
      'Jornada Universidad Central (tu punto)',
      'Cruz Roja Quito',
    ]);
  });

  it('on 412 treats the change as done when the appointment is already in the slot the donor chose', async () => {
    renderDialog({
      puts: [() => problem(412, PROBLEM_STALE_APPOINTMENT)],
      get: () => Response.json(APPOINTMENT_MOVED, { headers: { ETag: '"1"' } }),
    });
    await pickSlot(MONDAY_0830);

    fireEvent.click(await confirmButton());

    expect(await screen.findByRole('dialog', { name: 'Tu cita se reprogramó' })).toBeDefined();
  });

  it('on 412 closes asking for a new list when the appointment is no longer booked', async () => {
    renderDialog({
      puts: [() => problem(412, PROBLEM_STALE_APPOINTMENT)],
      get: () => Response.json({ ...APPOINTMENT_COMPLETED, id: APPOINTMENT_BOOKED.id }),
    });
    await pickSlot(MONDAY_0830);

    fireEvent.click(await confirmButton());

    expect((await screen.findByRole('alert')).textContent).toContain('ya no se puede reprogramar');
  });

  it('on a 503 offers to repeat the same PUT with the same ETag', async () => {
    const { puts } = renderDialog({ puts: [() => problem(503, PROBLEM_APPOINTMENT_BUSY), moved] });
    await pickSlot(MONDAY_0830);

    fireEvent.click(await confirmButton());
    expect((await screen.findByRole('alert')).textContent).toContain('tu cita no cambió');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByRole('dialog', { name: 'Tu cita se reprogramó' });

    expect(puts().map((call) => call.ifMatch)).toEqual(['"0"', '"0"']);
  });

  it('after a lost answer offers to repeat, and a 412 then finds the change already applied', async () => {
    renderDialog({
      puts: [() => Promise.reject(new TypeError('offline')), () => problem(412, PROBLEM_STALE_APPOINTMENT)],
      get: () => Response.json(APPOINTMENT_MOVED, { headers: { ETag: '"1"' } }),
    });
    await pickSlot(MONDAY_0830);

    fireEvent.click(await confirmButton());
    expect((await screen.findByRole('alert')).textContent).toContain('no sabemos si ya se aplicó');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('dialog', { name: 'Tu cita se reprogramó' })).toBeDefined();
  });

  it('sends a donor whose session expired to sign in again', async () => {
    const { auth } = renderDialog({ puts: [() => new Response(null, { status: 401 })] });
    await pickSlot(MONDAY_0830);

    fireEvent.click(await confirmButton());
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));

    expect(auth.login).toHaveBeenCalledWith('/donor/appointments');
  });

  it('has one polite status region, mounted with the dialog', async () => {
    renderDialog({ puts: [moved] });
    await screen.findByRole('button', { name: MONDAY_0830 });

    expect(within(screen.getByRole('dialog')).getAllByRole('status')).toHaveLength(1);
  });
});
