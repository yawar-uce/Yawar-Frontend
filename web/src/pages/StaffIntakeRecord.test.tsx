import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient, isIdempotencyKey } from '@yawar/shared';
import { POINT_FIXED, POINTS_PAGE_ONLY } from '@yawar/shared/testing';
import { PROBLEM_APPOINTMENT_BUSY, PROBLEM_APPOINTMENT_NOT_FOUND, PROBLEM_DONOR_NOT_READY, PROBLEM_NOT_BOOKABLE_STATE } from '@yawar/shared/testing/booking';
import {
  INTAKE_BOOKED,
  INTAKE_DAY,
  INTAKE_DONATION,
  INTAKE_NOW,
  INTAKE_PAGE_ONLY,
  PROBLEM_APPOINTMENT_NOT_TODAY,
  PROBLEM_DONATION_ALREADY_RECORDED,
  PROBLEM_DONATION_NOT_ELIGIBLE,
  PROBLEM_PROFILE_INCOMPLETE,
} from '@yawar/shared/testing/intake';
import type { IntakeAppointmentResponse } from '@yawar/shared/intake';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { StaffIntake } from './StaffIntake';

type Answer = Response | (() => Response | Promise<Response>);

const json = (body: unknown, init: ResponseInit = {}) => Response.json(body, init);
const problem = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json', ...headers } });
const empty = (status: number) => new Response(null, { status });
const created = () => json(INTAKE_DONATION, { status: 201, headers: { ETag: '"1"' } });

interface Serve {
  /** The lines the list serves; a copy that the recording can change, like the service does. */
  lines?: IntakeAppointmentResponse[];
  /** The answer to POST .../donation; called with the id, the key and the number of the attempt. */
  record?: (appointmentId: string, key: string | null, attempt: number) => Answer;
  /** Serve the lines on 14 December whatever day is asked, like a service whose clock is not the device's. */
  fixedDay?: boolean;
}

/** Serves the points (only Cruz Roja Quito, so it is preselected), the intake list and the recording by path. */
function renderIntake({ lines = structuredClone(INTAKE_PAGE_ONLY.items), record = () => created(), fixedDay = false }: Serve = {}) {
  let attempt = 0;
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/v1/donation-points') return json({ ...POINTS_PAGE_ONLY, items: [POINT_FIXED] });
    const donation = /^\/api\/v1\/appointments\/([^/]+)\/donation$/.exec(url.pathname);
    if (donation) {
      attempt += 1;
      const answer = record(donation[1], new Headers(init?.headers).get('Idempotency-Key'), attempt);
      return typeof answer === 'function' ? answer() : answer;
    }
    // The service lists the day that was asked: the lines are dated that day, as they would be for real.
    const day = fixedDay ? INTAKE_DAY : (url.searchParams.get('date') ?? INTAKE_DAY);
    return json({ page: 0, size: 20, hasNext: false, items: lines.map((line) => ({ ...line, startsAt: line.startsAt.replace(INTAKE_DAY, day) })) });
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
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  const view = render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth}>
        <ApiContext.Provider value={api}>
          <MemoryRouter initialEntries={['/staff/intake']}>
            <Routes>
              <Route path="/staff/intake" element={<StaffIntake />} />
            </Routes>
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
  const keysSent = () => posts().map(([, init]) => new Headers(init?.headers).get('Idempotency-Key'));
  const listReads = () => fetchMock.mock.calls.filter(([input]) => new URL(String(input)).pathname === '/api/v1/appointments').length;
  return { fetchMock, auth, client, view, lines, posts, keysSent, listReads };
}

const rowOf = async (reference: string) => {
  const table = await screen.findByRole('table');
  return within(table).getAllByRole('row').find((row) => within(row).queryByText(reference)) as HTMLElement;
};
const recordButton = (row: HTMLElement) => within(row).getByRole('button', { name: /^Registrar donación/ });
const dialog = () => screen.findByRole('dialog', { name: /Registrar donación|Donación registrada/ });
/** What the one live region of the dialog says once it contains `fragment` (progress, result and failures all go there). */
const dialogSays = (fragment: string) =>
  waitFor(() => {
    const text = within(screen.getByRole('dialog')).getByRole('status').textContent ?? '';
    expect(text).toContain(fragment);
    return text;
  });

/** Opens the dialog of the first line (08:00, ready to donate). */
async function openFirst() {
  const row = await rowOf('000 001');
  fireEvent.click(recordButton(row));
  return within(await dialog());
}

function narrowScreen() {
  window.matchMedia = vi.fn((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  // A fixed clock: "hoy" is Monday 14 December 2026 in Ecuador.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(INTAKE_NOW));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  // @ts-expect-error jsdom has no matchMedia: remove what a test installed
  delete window.matchMedia;
  sessionStorage.clear();
  localStorage.clear();
});

/** Every button of a line or card but «Confirmar tipo de sangre» (YAW-431), which every line offers. */
const besidesBloodType = (scope: ReturnType<typeof within>) =>
  scope.queryAllByRole('button').filter((button: HTMLElement) => !button.textContent?.startsWith('Confirmar tipo de sangre'));

describe('the action of each line', () => {
  it('offers «Registrar donación» only on the booked line of today that the service does not flag', async () => {
    renderIntake();
    const table = await screen.findByRole('table');

    expect(within(table).getAllByRole('button', { name: /^Registrar donación/ })).toHaveLength(1);
    expect(within(await rowOf('000 001')).getByRole('button', { name: 'Registrar donación de la cita de las 08:00, Código de cita: 0 0 0 0 0 1' })).toBeDefined();
  });

  it('says why a flagged line has no button, instead of a disabled one', async () => {
    renderIntake();

    const incomplete = within(await rowOf('000 002'));
    const ineligible = within(await rowOf('000 003'));

    expect(besidesBloodType(incomplete)).toEqual([]);
    expect(incomplete.getByText('No se puede registrar la donación. El donante debe completar su perfil en Yawar («Mi perfil»).')).toBeDefined();
    expect(besidesBloodType(ineligible)).toEqual([]);
    expect(ineligible.getByText('No se puede registrar la donación. El donante todavía no cumple el intervalo entre donaciones.')).toBeDefined();
  });

  it('offers nothing on a line that is recorded or a no-show', async () => {
    renderIntake();

    expect(besidesBloodType(within(await rowOf('000 004')))).toEqual([]);
    expect(besidesBloodType(within(await rowOf('000 005')))).toEqual([]);
  });

  it.each(['Ayer', 'Mañana'])('offers no button on %s, and says the donation is recorded on the day of the appointment', async (day) => {
    renderIntake();
    await screen.findByRole('table');

    fireEvent.click(screen.getByRole('radio', { name: day }));

    await waitFor(() => expect(screen.getAllByText('La donación se registra el día de la cita.').length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: /^Registrar donación/ })).toBeNull();
  });

  it('decides by the day of each line, not by the day that is selected: a line of today is offered whatever tab shows it', async () => {
    // The service answers with the lines of 14 December although yesterday was asked (its clock is not the device's).
    renderIntake({ fixedDay: true });
    await screen.findByRole('table');

    fireEvent.click(screen.getByRole('radio', { name: 'Ayer' }));

    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Registrar donación/ })).toHaveLength(1));
  });

  it('stops offering the button without any interaction when the clock passes the midnight of Ecuador', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-15T04:59:50Z'));
    // The list stays the one of the 14th (a service that is still on the old day): after midnight its lines are yesterday's.
    renderIntake({ fixedDay: true });
    await screen.findByRole('table');
    expect(screen.getAllByRole('button', { name: /^Registrar donación/ })).toHaveLength(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000);
    });

    await waitFor(() => expect(screen.queryByRole('button', { name: /^Registrar donación/ })).toBeNull());
    expect(screen.getAllByText('La donación se registra el día de la cita.').length).toBeGreaterThan(0);
  });

  it('reads the clock again when the button is pressed: after midnight no dialog opens and nothing is sent', async () => {
    const { posts } = renderIntake();
    const opener = recordButton(await rowOf('000 001'));
    // The tab slept through the midnight of Ecuador: no timer ran, the clock moved on.
    vi.setSystemTime(new Date('2026-12-15T05:30:00Z'));

    fireEvent.click(opener);

    expect(await screen.findByText(/Pasó la medianoche en Ecuador/)).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(posts()).toHaveLength(0);
    // The new day replaces the list, so the line that was pressed is gone: the focus goes to the title.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 })));
  });

  it('puts the same action in the card of a line on a narrow screen', async () => {
    narrowScreen();
    renderIntake();

    const cards = await screen.findAllByRole('article');

    expect(within(cards[0]).getByRole('button', { name: /^Registrar donación/ })).toBeDefined();
    expect(besidesBloodType(within(cards[1]))).toEqual([]);
    expect(within(cards[1]).getByText(/El donante debe completar su perfil/)).toBeDefined();
    expect(besidesBloodType(within(cards[3]))).toEqual([]);
  });
});

describe('the confirmation', () => {
  it('says what will happen and that it cannot be undone from here, names the X apart and starts on «Cancelar»', async () => {
    renderIntake();

    const dialogView = await openFirst();
    const modal = await dialog();

    expect(dialogView.getByText('Al confirmar, la cita se marca como completada y se registra la donación. Desde aquí no se puede deshacer.')).toBeDefined();
    expect(modal.getAttribute('aria-describedby')).toBeTruthy();
    expect(dialogView.getByRole('button', { name: 'Cerrar diálogo' })).toBeDefined();
    expect(dialogView.getByText('Cruz Roja Quito')).toBeDefined();
    await waitFor(() => expect(document.activeElement).toBe(dialogView.getByRole('button', { name: 'Cancelar' })));
  });

  it('repeats the code of the appointment and its hour prominently, and asks to check them with the donor and the document', async () => {
    renderIntake();

    const dialogView = await openFirst();
    const modal = await dialog();

    // The two facts that tie the dialog to the person at the door, once and large, not repeated in the list of details.
    expect(modal.querySelector('.intake-confirm__code')?.textContent).toBe('000 001Código de cita: 0 0 0 0 0 1');
    expect(modal.querySelector('.intake-confirm__note')).toBeNull();
    expect(modal.querySelector('.intake-confirm__hour')?.textContent).toBe('08:00 (hora de Ecuador)');
    expect(dialogView.getAllByText('000 001')).toHaveLength(1);
    expect(dialogView.getByText('Confirma que el donante te dijo este código y que verificaste su documento.')).toBeDefined();
  });

  it('shows the longer code when another line of the list ends the same way', async () => {
    const lines = structuredClone(INTAKE_PAGE_ONLY.items);
    lines[0] = { ...lines[0], appointmentId: 'b2000000-0000-4000-8000-0000aa123456' };
    lines[1] = { ...lines[1], appointmentId: 'b2000000-0000-4000-8000-0000bb123456' };
    renderIntake({ lines });
    fireEvent.click(recordButton(await rowOf('aa 123 456')));

    const modal = await dialog();

    expect(modal.querySelector('.intake-confirm__code')?.textContent).toBe('aa 123 456Código de cita: a a 1 2 3 4 5 6');
  });

  it('tells reception to confirm the hour too, and does not say the donor read out the extra characters', async () => {
    const lines = structuredClone(INTAKE_PAGE_ONLY.items);
    lines[0] = { ...lines[0], appointmentId: 'b2000000-0000-4000-8000-0000aa123456' };
    lines[1] = { ...lines[1], appointmentId: 'b2000000-0000-4000-8000-0000bb123456' };
    renderIntake({ lines });
    const row = await rowOf('aa 123 456');

    // On the line: the note next to the code. The line that is not extended has none.
    expect(within(row).getByText('Otra cita termina igual: confirma también la hora.')).toBeDefined();
    expect(within(await rowOf('000 003')).queryByText('Otra cita termina igual: confirma también la hora.')).toBeNull();

    fireEvent.click(recordButton(row));
    const modal = await dialog();
    const dialogView = within(modal);

    expect(dialogView.getByText('Otra cita termina igual: confirma también la hora.')).toBeDefined();
    const check = modal.querySelector('.intake-confirm__check')?.textContent ?? '';
    expect(check).toContain('el final del código');
    expect(check).toContain('123 456');
    expect(check).not.toContain('aa');
    expect(check).not.toBe('Confirma que el donante te dijo este código y que verificaste su documento.');
  });

  it('records nothing when it is cancelled, and gives the focus back to the button that opened it', async () => {
    const { posts } = renderIntake();
    const opener = recordButton(await rowOf('000 001'));
    // A real click focuses the button; fireEvent does not.
    opener.focus();
    fireEvent.click(opener);

    fireEvent.click(within(await dialog()).getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(posts()).toHaveLength(0);
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});

describe('recording the donation', () => {
  it('posts to the donation of the appointment with one valid Idempotency-Key and no body, and says it was recorded', async () => {
    const { fetchMock, keysSent } = renderIntake();
    const dialogView = await openFirst();

    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));

    expect(await dialogView.findByText('Donación registrada: código 0 0 0 0 0 1, 08:00. La cita quedó completada.')).toBeDefined();
    const [call] = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(call[0]).toBe(`http://gateway/api/v1/appointments/${INTAKE_BOOKED.appointmentId}/donation`);
    expect(call[1]?.body).toBeUndefined();
    expect(keysSent()).toHaveLength(1);
    expect(isIdempotencyKey(keysSent()[0] ?? '')).toBe(true);
  });

  it('updates the row to «Donación registrada», announces it in the one status region and puts the focus on the line', async () => {
    const lines = structuredClone(INTAKE_PAGE_ONLY.items);
    const { view } = renderIntake({
      lines,
      record: () => {
        // The service completes the appointment when it answers 201.
        lines[0] = { ...lines[0], status: 'COMPLETED', donationId: INTAKE_DONATION.donationId };
        return created();
      },
    });
    const dialogView = await openFirst();
    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));
    await dialogView.findByText(/Donación registrada: código 0 0 0 0 0 1/);

    fireEvent.click(dialogView.getByRole('button', { name: 'Cerrar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const row = within(await rowOf('000 001'));
    expect(row.getByText('Donación registrada')).toBeDefined();
    expect(besidesBloodType(row)).toEqual([]);
    const regions = view.container.querySelectorAll('[role="status"]');
    expect(regions).toHaveLength(1);
    expect(regions[0].textContent).toContain('Donación registrada: código 0 0 0 0 0 1, 08:00. La cita quedó completada.');
    await waitFor(() => expect(document.activeElement?.id).toBe(`intake-line-${INTAKE_BOOKED.appointmentId}`));
  });

  it('completes the row at once, before the list is read again', async () => {
    renderIntake();
    const dialogView = await openFirst();
    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));
    await dialogView.findByText(/Donación registrada: código 0 0 0 0 0 1/);

    fireEvent.click(dialogView.getByRole('button', { name: 'Cerrar' }));

    await waitFor(() => expect(within(screen.getByRole('table')).getAllByText('Donación registrada').length).toBeGreaterThan(0));
  });

  it('cannot be sent twice: a second press while the request is out sends nothing, and the dialog cannot be closed meanwhile', async () => {
    let release: (answer: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => (release = resolve));
    const { posts } = renderIntake({ record: () => () => pending });
    const dialogView = await openFirst();
    const confirm = dialogView.getByRole('button', { name: 'Registrar donación' });

    fireEvent.click(confirm);
    fireEvent.click(confirm);
    fireEvent.click(confirm);

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect((dialogView.getByRole('button', { name: 'Cerrar diálogo' }) as HTMLButtonElement).disabled).toBe(true);
    expect((dialogView.getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement).disabled).toBe(true);
    release(created());
    await dialogView.findByText(/Donación registrada: código 0 0 0 0 0 1/);
    expect(posts()).toHaveLength(1);
  });

  it('keeps the same key when the answer is lost and the staff member retries, and one donation exists', async () => {
    const stored = new Map<string, string>();
    const { keysSent, posts } = renderIntake({
      record: (id, key, attempt) => {
        // The first request reaches the service and records the donation, but its answer never arrives.
        stored.set(key ?? '', id);
        return attempt === 1 ? () => Promise.reject(new TypeError('offline')) : created();
      },
    });
    const dialogView = await openFirst();

    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));
    expect(await dialogView.findByText(/No recibimos respuesta, así que no sabemos si la donación quedó registrada/)).toBeDefined();
    fireEvent.click(dialogView.getByRole('button', { name: 'Reintentar' }));

    await dialogView.findByText(/Donación registrada: código 0 0 0 0 0 1/);
    expect(posts()).toHaveLength(2);
    expect(new Set(keysSent()).size).toBe(1);
    expect(stored.size).toBe(1);
  });

  it('reads the list again when the dialog is closed after a lost answer, and reuses the key when it is opened again', async () => {
    const { keysSent, listReads } = renderIntake({ record: (_id, _key, attempt) => (attempt === 1 ? () => Promise.reject(new TypeError('offline')) : created()) });
    const dialogView = await openFirst();
    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));
    await dialogView.findByText(/No recibimos respuesta/);
    const readsBefore = listReads();

    fireEvent.click(dialogView.getByRole('button', { name: 'Cerrar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(listReads()).toBeGreaterThan(readsBefore));
    const again = await openFirst();
    fireEvent.click(again.getByRole('button', { name: 'Registrar donación' }));
    await again.findByText(/Donación registrada: código 0 0 0 0 0 1/);
    expect(new Set(keysSent()).size).toBe(1);
    expect(keysSent()).toHaveLength(2);
  });

  it('still reads the list again when the answer arrives after the screen is gone', async () => {
    let release: (answer: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => (release = resolve));
    const { client, view, posts } = renderIntake({ record: () => () => pending });
    const dialogView = await openFirst();
    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));
    await waitFor(() => expect(posts()).toHaveLength(1));

    view.unmount();
    release(created());

    await waitFor(() => {
      const states = client.getQueryCache().findAll({ queryKey: ['intake'] });
      expect(states.length).toBeGreaterThan(0);
      expect(states.every((query) => query.state.isInvalidated)).toBe(true);
    });
  });
});

describe('what the service answers', () => {
  it('shows a donation a colleague already recorded as information, not as an error, refreshes the list and shows the row as recorded', async () => {
    const lines = structuredClone(INTAKE_PAGE_ONLY.items);
    const { view } = renderIntake({
      lines,
      record: () => {
        lines[0] = { ...lines[0], status: 'COMPLETED', donationId: INTAKE_DONATION.donationId };
        return problem(PROBLEM_DONATION_ALREADY_RECORDED, 409);
      },
    });
    const dialogView = await openFirst();

    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));

    expect(await dialogView.findByText(/La donación de esta cita ya estaba registrada, por otra persona del personal/)).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(dialogView.getByRole('button', { name: 'Actualizar la lista' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(within(await rowOf('000 001')).getByText('Donación registrada')).toBeDefined();
    expect(view.container.querySelector('[role="status"]')?.textContent).toContain('La donación de esta cita ya estaba registrada. Actualizamos la lista.');
  });

  it('explains profile-incomplete (HU-03 scenario 3) in the dialog and records nothing', async () => {
    renderIntake({ record: () => problem(PROBLEM_PROFILE_INCOMPLETE, 422) });
    const dialogView = await openFirst();

    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));

    const text = await dialogSays('Faltan datos obligatorios del perfil del donante');
    expect(text).toContain('«Mi perfil»');
    expect(dialogView.getByRole('button', { name: 'Cerrar' })).toBeDefined();
  });

  it('says when the donor can donate from, as a local date, on not-eligible', async () => {
    renderIntake({ record: () => problem(PROBLEM_DONATION_NOT_ELIGIBLE, 422) });
    const dialogView = await openFirst();

    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));

    await dialogSays('Puede donar desde el 4 de marzo de 2027.');
  });

  it('makes a new key for the next confirmation after a final answer such as not-eligible', async () => {
    const { keysSent } = renderIntake({ record: (_id, _key, attempt) => (attempt === 1 ? problem(PROBLEM_DONATION_NOT_ELIGIBLE, 422) : created()) });
    const dialogView = await openFirst();
    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));
    await dialogSays('El donante todavía no puede donar');
    fireEvent.click(dialogView.getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const again = await openFirst();
    fireEvent.click(again.getByRole('button', { name: 'Registrar donación' }));
    await again.findByText(/Donación registrada: código 0 0 0 0 0 1/);

    expect(keysSent()).toHaveLength(2);
    expect(new Set(keysSent()).size).toBe(2);
  });

  it('blames the date of the device when the server says appointment-not-today for a line the device believes is today', async () => {
    const { view } = renderIntake({ record: () => problem(PROBLEM_APPOINTMENT_NOT_TODAY, 422) });
    const dialogView = await openFirst();

    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));
    await dialogSays('La fecha de este dispositivo no coincide con la del servidor.');
    fireEvent.click(dialogView.getByRole('button', { name: 'Actualizar la lista' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(view.container.querySelector('[role="status"]')?.textContent).toContain('La fecha de este dispositivo no coincide con la del servidor.');
  });

  it('says the appointment is not today when the device itself already counts another day by the time the server answers', async () => {
    const { view } = renderIntake({
      record: () => () => {
        // The answer arrives after the midnight of Ecuador.
        vi.setSystemTime(new Date('2026-12-15T05:30:00Z'));
        return problem(PROBLEM_APPOINTMENT_NOT_TODAY, 422);
      },
    });
    const dialogView = await openFirst();

    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));
    const text = await dialogSays('solo se registra el día de la cita');
    fireEvent.click(dialogView.getByRole('button', { name: 'Actualizar la lista' }));

    expect(text).not.toContain('dispositivo');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(view.container.querySelector('[role="status"]')?.textContent).toContain('La cita no es de hoy');
  });

  it('explains appointment-not-bookable-state and appointment-not-found, and refreshes the list', async () => {
    renderIntake({ record: (_id, _key, attempt) => (attempt === 1 ? problem(PROBLEM_NOT_BOOKABLE_STATE, 409) : problem(PROBLEM_APPOINTMENT_NOT_FOUND, 404)) });
    const dialogView = await openFirst();
    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));
    await dialogSays('Esta cita ya no está reservada');
    fireEvent.click(dialogView.getByRole('button', { name: 'Actualizar la lista' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const again = await openFirst();
    fireEvent.click(again.getByRole('button', { name: 'Registrar donación' }));

    await dialogSays('Esa cita ya no existe');
  });

  it('keeps the same key for the manual retry of a donor-not-ready that asks for more than the cap, and says nothing was recorded', async () => {
    const { keysSent } = renderIntake({
      record: (_id, _key, attempt) => (attempt === 1 ? problem(PROBLEM_DONOR_NOT_READY, 409, { 'Retry-After': '30' }) : created()),
    });
    const dialogView = await openFirst();

    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));
    await dialogSays('todavía no llegaron al sistema');
    fireEvent.click(dialogView.getByRole('button', { name: 'Reintentar' }));

    await dialogView.findByText(/Donación registrada: código 0 0 0 0 0 1/);
    expect(keysSent()).toHaveLength(2);
    expect(new Set(keysSent()).size).toBe(1);
  });

  it('repeats donor-not-ready by itself after its Retry-After, with the same key, and announces the wait', async () => {
    const { keysSent } = renderIntake({
      record: (_id, _key, attempt) => (attempt === 1 ? problem(PROBLEM_DONOR_NOT_READY, 409, { 'Retry-After': '1' }) : created()),
    });
    const dialogView = await openFirst();

    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));

    expect(await dialogView.findByText('Los datos del donante todavía están llegando. Volvemos a intentarlo en unos segundos…')).toBeDefined();
    await dialogView.findByText(/Donación registrada: código 0 0 0 0 0 1/, undefined, { timeout: 3000 });
    expect(keysSent()).toHaveLength(2);
    expect(new Set(keysSent()).size).toBe(1);
  });

  it('says the service is busy on 503 with a long Retry-After and lets the staff member retry with the same key', async () => {
    const { keysSent } = renderIntake({
      record: (_id, _key, attempt) => (attempt === 1 ? problem(PROBLEM_APPOINTMENT_BUSY, 503, { 'Retry-After': '30' }) : created()),
    });
    const dialogView = await openFirst();

    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));
    await dialogSays('El servicio está ocupado y todavía no se registró nada');
    fireEvent.click(dialogView.getByRole('button', { name: 'Reintentar' }));

    await dialogView.findByText(/Donación registrada: código 0 0 0 0 0 1/);
    expect(new Set(keysSent()).size).toBe(1);
  });

  it.each([
    ['busy', () => problem(PROBLEM_APPOINTMENT_BUSY, 503, { 'Retry-After': '30' }), 'El servicio está ocupado y todavía no se registró nada'],
    ['donor-not-ready', () => problem(PROBLEM_DONOR_NOT_READY, 409, { 'Retry-After': '30' }), 'todavía no llegaron al sistema'],
  ])('puts the focus on the message after %s, not on «Reintentar», and the dialog has one live region', async (_name, answer, text) => {
    renderIntake({ record: answer });
    const dialogView = await openFirst();

    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));
    await dialogSays(text);

    const modal = await dialog();
    const region = within(modal).getByRole('status');
    await waitFor(() => expect(document.activeElement).toBe(region));
    expect(document.activeElement).not.toBe(dialogView.getByRole('button', { name: 'Reintentar' }));
    expect(modal.querySelectorAll('[role="status"], [role="alert"]')).toHaveLength(1);
  });

  it('puts the focus on «Cerrar» when a failure has nothing to retry', async () => {
    renderIntake({ record: () => problem(PROBLEM_PROFILE_INCOMPLETE, 422) });
    const dialogView = await openFirst();

    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));
    await dialogSays('Faltan datos obligatorios');

    await waitFor(() => expect(document.activeElement).toBe(dialogView.getByRole('button', { name: 'Cerrar' })));
  });

  it('asks to sign in again on 401, returning to this screen', async () => {
    const { auth } = renderIntake({ record: () => empty(401) });
    const dialogView = await openFirst();

    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));
    await dialogSays('Tu sesión expiró. Vuelve a ingresar.');
    fireEvent.click(dialogView.getByRole('button', { name: 'Ingresar de nuevo' }));

    expect(auth.login).toHaveBeenCalledWith('/staff/intake');
  });

  it('explains 403: only recruitment records donations', async () => {
    renderIntake({ record: () => empty(403) });
    const dialogView = await openFirst();

    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));

    await dialogSays('solo lo hace el personal de reclutamiento');
  });
});

describe('the data of the screen', () => {
  it('shows no personal data in the dialog, the notice or the requests: ids never reach the page text', async () => {
    const { view, fetchMock } = renderIntake();
    const dialogView = await openFirst();
    fireEvent.click(dialogView.getByRole('button', { name: 'Registrar donación' }));
    await dialogView.findByText(/Donación registrada: código 0 0 0 0 0 1/);

    expect(document.body.textContent).not.toContain(INTAKE_BOOKED.donorId);
    expect(view.container.textContent).not.toContain(INTAKE_DONATION.donationId);
    expect(localStorage.length + sessionStorage.length).toBe(0);
    expect(fetchMock.mock.calls.every(([input]) => !String(input).includes(INTAKE_BOOKED.donorId))).toBe(true);
    expect(INTAKE_DAY).toBe('2026-12-14');
  });
});
