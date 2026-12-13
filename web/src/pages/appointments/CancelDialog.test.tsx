import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient } from '@yawar/shared';
import {
  APPOINTMENT_BOOKED,
  PROBLEM_APPOINTMENT_BUSY,
  PROBLEM_APPOINTMENT_NOT_FOUND,
  PROBLEM_NOT_BOOKABLE_STATE,
  PROBLEM_SLOT_IN_THE_PAST,
} from '@yawar/shared/testing/booking';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../../api/context';
import { AuthContext, type AuthContextValue } from '../../auth/context';
import { CancelDialog } from './CancelDialog';

type Reply = () => Response | Promise<Response>;
const problem = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/problem+json' } });
const noContent = () => new Response(null, { status: 204 });

function renderDialog(...replies: Reply[]) {
  const queue = [...replies];
  const fetchMock = vi.fn<typeof fetch>(async () => (queue.length > 1 ? queue.shift()! : queue[0] ?? noContent)());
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
            <CancelDialog appointment={APPOINTMENT_BOOKED} onClose={onClose} />
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { fetchMock, invalidate, onClose, auth };
}

afterEach(cleanup);

const yes = () => screen.getByRole('button', { name: 'Sí, cancelar cita' });

describe('CancelDialog', () => {
  it('asks first, says the place is freed, and sends nothing yet', () => {
    const { fetchMock } = renderDialog();

    const dialog = screen.getByRole('dialog', { name: '¿Cancelar tu cita?' });

    expect(dialog.textContent).toContain('el cupo vuelve a quedar libre');
    expect(dialog.textContent).toContain('Cruz Roja Quito');
    expect(dialog.textContent).toContain('Lunes 14 de diciembre');
    expect(dialog.textContent).toContain('08:00 (hora de Ecuador)');
    expect(screen.getByRole('button', { name: 'Cerrar diálogo' })).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('starts with the focus on «No, mantener cita», not on the destructive action, which is the danger button', () => {
    renderDialog();

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'No, mantener cita' }));
    expect(yes().className).toContain('ui-button--danger');
    expect(screen.getByRole('button', { name: 'No, mantener cita' }).className).toContain('ui-button--secondary');
  });

  it('moves the focus to «Reintentar» after a failure that can be repeated, as a plain button (nothing is destroyed yet)', async () => {
    renderDialog(() => problem(503, PROBLEM_APPOINTMENT_BUSY));

    fireEvent.click(yes());
    await screen.findByRole('alert');

    const retry = screen.getByRole('button', { name: 'Reintentar' });
    await waitFor(() => expect(document.activeElement).toBe(retry));
    expect(retry.className).not.toContain('ui-button--danger');
  });

  it('keeps the appointment from "No, mantener cita" and from the X, with no request', () => {
    const { onClose, fetchMock } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'No, mantener cita' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar diálogo' }));

    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledWith({ kind: 'dismissed' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends one DELETE of the appointment and, on 204, announces it and reads the lists again', async () => {
    const { fetchMock, onClose, invalidate } = renderDialog(noContent);

    fireEvent.click(yes());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(`http://gateway/api/v1/appointments/${APPOINTMENT_BOOKED.id}`);
    expect(init?.method).toBe('DELETE');
    expect(onClose).toHaveBeenCalledWith({
      kind: 'cancelled',
      text: 'Cancelaste tu cita en Cruz Roja Quito el lunes 14 de diciembre a las 08:00 (hora de Ecuador). El cupo quedó libre.',
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['appointments', 'me'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['donation-points'] });
  });

  it('ignores a second press while the request is out and cannot be closed meanwhile', async () => {
    let answer: (response: Response) => void = () => {};
    const { fetchMock, onClose } = renderDialog(() => new Promise<Response>((resolve) => (answer = resolve)));

    fireEvent.click(yes());
    fireEvent.click(yes());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    expect(screen.getByRole('status').textContent).toBe('Cancelando tu cita…');
    expect((screen.getByRole('button', { name: 'Cerrar diálogo' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'No, mantener cita' }) as HTMLButtonElement).disabled).toBe(true);
    answer(noContent());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['409 not-bookable-state', () => problem(409, PROBLEM_NOT_BOOKABLE_STATE), /ya no está reservada/],
    ['422 slot-in-the-past', () => problem(422, PROBLEM_SLOT_IN_THE_PAST), /^Esta cita ya empezó/],
    ['404', () => problem(404, PROBLEM_APPOINTMENT_NOT_FOUND), /No encontramos esta cita/],
  ])('says what %s means and closes asking the page to read the list again', async (_name, reply, text) => {
    const { onClose } = renderDialog(reply);

    fireEvent.click(yes());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(text);
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cerrar' })));
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(onClose).toHaveBeenCalledWith({ kind: 'refresh', text: alert.textContent });
  });

  it('offers to retry a 503, which changed nothing, and then cancels', async () => {
    const { fetchMock, onClose } = renderDialog(() => problem(503, PROBLEM_APPOINTMENT_BUSY), noContent);

    fireEvent.click(yes());
    expect((await screen.findByRole('alert')).textContent).toContain('tu cita no cambió');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => expect(onClose).toHaveBeenCalledWith(expect.objectContaining({ kind: 'cancelled' })));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('says it may have been applied after a lost answer, and a retry is allowed (DELETE is idempotent)', async () => {
    const { fetchMock } = renderDialog(() => Promise.reject(new TypeError('offline')), noContent);

    fireEvent.click(yes());

    expect((await screen.findByRole('alert')).textContent).toContain('no sabemos si ya se aplicó');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('sends a donor whose session expired to sign in again', async () => {
    const { auth } = renderDialog(() => new Response(null, { status: 401 }));

    fireEvent.click(yes());
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));

    expect(auth.login).toHaveBeenCalledWith('/donor/appointments');
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });
});
