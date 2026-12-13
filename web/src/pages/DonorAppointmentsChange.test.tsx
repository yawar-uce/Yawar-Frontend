import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient, type AppointmentPageResponse } from '@yawar/shared';
import { POINTS_PAGE_ONLY } from '@yawar/shared/testing';
import {
  APPOINTMENT_BOOKED,
  APPOINTMENT_CANCELLED_BY_DONOR,
  APPOINTMENT_COMPLETED,
  APPOINTMENT_MOVED,
  PROBLEM_NOT_BOOKABLE_STATE,
} from '@yawar/shared/testing/booking';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { DonorAppointments } from './DonorAppointments';

// Cancelling and rescheduling from "Mis citas" (HU-08, YAW-239). The API is a fake gateway that answers by method and path.

/** Sunday 13 December 2026, 10:00 in Ecuador: the slots of Monday the 14th are in the future. */
const NOW = new Date('2026-12-13T15:00:00Z');

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: NOW }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const page = (...items: AppointmentPageResponse['items']): AppointmentPageResponse => ({ page: 0, size: 20, hasNext: false, items });
const problem = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json' } });

interface Gateway {
  lists: AppointmentPageResponse[];
  delete?: () => Response;
  put?: () => Response;
}

function renderPage({ lists, delete: del = () => new Response(null, { status: 204 }), put = () => Response.json(APPOINTMENT_MOVED) }: Gateway) {
  let reads = 0;
  const calls: Array<{ method: string; path: string; ifMatch: string | null }> = [];
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const method = init?.method ?? 'GET';
    const path = new URL(String(input)).pathname;
    calls.push({ method, path, ifMatch: new Headers(init?.headers).get('If-Match') });
    if (method === 'DELETE') return del();
    if (method === 'PUT') return put();
    if (path === '/api/v1/donation-points') return Response.json(POINTS_PAGE_ONLY);
    return Response.json(lists[Math.min(reads++, lists.length - 1)]);
  });
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
  const auth: AuthContextValue = {
    state: { status: 'authenticated', session: { name: 'Ana Torres', roles: ['donor'] } },
    login: vi.fn(),
    register: vi.fn(),
    loginWithGoogle: vi.fn(),
    logout: vi.fn(),
    getToken: vi.fn(),
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthContext.Provider value={auth}>
        <ApiContext.Provider value={api}>
          <MemoryRouter>
            <DonorAppointments />
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  const listReads = () => calls.filter((call) => call.method === 'GET' && call.path === '/api/v1/appointments/me');
  return { calls, listReads };
}

const CANCEL = 'Cancelar cita el lunes 14 de diciembre a las 08:00';
const RESCHEDULE = 'Reprogramar la cita el lunes 14 de diciembre a las 08:00';
const heading = () => screen.getByRole('heading', { level: 1, name: 'Mis citas' });

describe('Mis citas: who gets the actions', () => {
  it('offers Reprogramar and Cancelar cita on an upcoming appointment, each named with the day and the hour', async () => {
    renderPage({ lists: [page(APPOINTMENT_BOOKED)] });

    expect(await screen.findByRole('button', { name: RESCHEDULE })).toBeDefined();
    expect(screen.getByRole('button', { name: CANCEL })).toBeDefined();
  });

  it('offers neither on the history, and neither on an appointment that has started', async () => {
    renderPage({ lists: [page(APPOINTMENT_CANCELLED_BY_DONOR, APPOINTMENT_COMPLETED)] });
    await screen.findAllByRole('article');
    expect(screen.queryByRole('button', { name: /Reprogramar|Cancelar cita/ })).toBeNull();
    cleanup();

    vi.setSystemTime(new Date('2026-12-14T13:00:01Z'));
    renderPage({ lists: [page(APPOINTMENT_BOOKED)] });
    await screen.findAllByRole('article');
    expect(screen.queryByRole('button', { name: /Reprogramar|Cancelar cita/ })).toBeNull();
  });

  it('lets the donor only cancel an appointment whose list item has no ETag', async () => {
    renderPage({ lists: [page({ ...APPOINTMENT_BOOKED, etag: undefined })] });

    expect(await screen.findByRole('button', { name: CANCEL })).toBeDefined();
    expect(screen.queryByRole('button', { name: /Reprogramar/ })).toBeNull();
  });
});

describe('Mis citas: cancel', () => {
  it('asks first, cancels, announces it, reads the list again and puts the focus on the title', async () => {
    const { calls, listReads } = renderPage({ lists: [page(APPOINTMENT_BOOKED), page({ ...APPOINTMENT_BOOKED, status: 'CANCELLED', cancelReason: 'DONOR' })] });
    fireEvent.click(await screen.findByRole('button', { name: CANCEL }));

    fireEvent.click(await screen.findByRole('button', { name: 'Sí, cancelar cita' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const notice = await screen.findByText(
      'Cancelaste tu cita en Cruz Roja Quito el lunes 14 de diciembre a las 08:00 (hora de Ecuador). El cupo quedó libre.',
    );
    expect(notice.closest('[role="status"]')).not.toBeNull();
    expect(calls.filter((call) => call.method === 'DELETE').map((call) => call.path)).toEqual([`/api/v1/appointments/${APPOINTMENT_BOOKED.id}`]);
    await waitFor(() => expect(listReads()).toHaveLength(2));
    await waitFor(() => expect(screen.getByText('No tienes citas próximas.')).toBeDefined());
    await waitFor(() => expect(document.activeElement).toBe(heading()));
    expect(screen.queryByRole('button', { name: CANCEL })).toBeNull();
  });

  it('keeps everything when the donor changes her mind, and returns the focus to the button that opened the dialog', async () => {
    const { calls } = renderPage({ lists: [page(APPOINTMENT_BOOKED)] });
    const opener = await screen.findByRole('button', { name: CANCEL });
    opener.focus();
    fireEvent.click(opener);

    fireEvent.click(await screen.findByRole('button', { name: 'No, mantener cita' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
    expect(within(screen.getByRole('status')).queryByRole('paragraph')).toBeNull();
  });

  it('on 409 not-bookable-state says so, reads the list again and warns in the status region', async () => {
    const { listReads } = renderPage({
      lists: [page(APPOINTMENT_BOOKED), page({ ...APPOINTMENT_BOOKED, status: 'COMPLETED' })],
      delete: () => problem(409, PROBLEM_NOT_BOOKABLE_STATE),
    });
    fireEvent.click(await screen.findByRole('button', { name: CANCEL }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sí, cancelar cita' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cerrar' }));

    const notice = await screen.findByText(/ya no está reservada\. Actualizamos tu lista\. Actualizamos tu lista de citas\./);

    expect(notice.closest('[role="status"]')).not.toBeNull();
    await waitFor(() => expect(listReads()).toHaveLength(2));
    await waitFor(() => expect(document.activeElement).toBe(heading()));
  });
});

describe('Mis citas: reschedule', () => {
  it('chooses a slot, confirms with the ETag in If-Match, announces the new day and hour and reads the list again', async () => {
    const { calls, listReads } = renderPage({ lists: [page(APPOINTMENT_BOOKED), page(APPOINTMENT_MOVED)] });
    fireEvent.click(await screen.findByRole('button', { name: RESCHEDULE }));

    fireEvent.click(await screen.findByRole('button', { name: 'Reprogramar para el lunes 14 de diciembre a las 08:30, 1 cupo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar reprogramación' }));
    await screen.findByRole('dialog', { name: 'Tu cita se reprogramó' });
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const notice = await screen.findByText('Tu cita se reprogramó para Cruz Roja Quito el lunes 14 de diciembre a las 08:30 (hora de Ecuador).');
    // The dialog already announced this sentence: the page shows it in no live region of its own.
    expect(notice.closest('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    expect(calls.filter((call) => call.method === 'PUT').map((call) => call.ifMatch)).toEqual(['"0"']);
    await waitFor(() => expect(listReads()).toHaveLength(2));
    await waitFor(() => expect(screen.getByText('Lunes 14 de diciembre de 2026 a las 08:30')).toBeDefined());
    await waitFor(() => expect(document.activeElement).toBe(heading()));
  });

  it('returns the focus to the button that opened the dialog when the donor closes it with no change', async () => {
    renderPage({ lists: [page(APPOINTMENT_BOOKED)] });
    const opener = await screen.findByRole('button', { name: RESCHEDULE });
    opener.focus();
    fireEvent.click(opener);
    await screen.findByRole('dialog', { name: 'Reprograma tu cita' });

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar diálogo' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});
