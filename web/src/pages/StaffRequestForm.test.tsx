import { createDistributionBackend, type ServeDistribution } from '@yawar/shared/testing/distributionBackend';
import { gateway } from '@yawar/shared/testing/inventoryBackend';
import { HOSPITAL_QUITO } from '@yawar/shared/testing/distribution';
import { INVENTORY_NOW } from '@yawar/shared/testing/inventory';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffRequestForm } from './StaffRequestForm';

const PATH = '/staff/requests/new';

function open(role: 'hospital' | 'logistics' = 'hospital', serve: Partial<ServeDistribution> = {}) {
  const backend = createDistributionBackend({ caller: { roles: [role], site: HOSPITAL_QUITO }, ...serve });
  return { ...backend, ...renderScreens([{ path: PATH, element: <StaffRequestForm /> }], PATH, backend.fetch, [role]) };
}

const choose = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
function fill({ priority = 'URGENT', quantity = '2' } = {}) {
  choose(/^Tipo de sangre/, 'O_NEG');
  choose(/^Componente/, 'RBC');
  choose(/^Cantidad/, quantity);
  choose(/^Prioridad/, priority);
}
const submit = () => fireEvent.click(screen.getByRole('button', { name: /^(Enviar solicitud|Reintentar en)/ }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(INVENTORY_NOW));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('StaffRequestForm for a hospital', () => {
  it('titles the screen «Nueva solicitud de sangre» and never asks for the hospital', () => {
    open();

    expect(screen.getByRole('heading', { level: 1, name: 'Nueva solicitud de sangre' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Volver a mis solicitudes' }).getAttribute('href')).toBe('/staff/requests');
    expect(screen.queryByLabelText(/^Hospital/)).toBeNull();
  });

  it('marks every missing field and sends nothing', () => {
    const { writes } = open();

    submit();

    for (const text of ['Elige el tipo de sangre.', 'Elige el componente.', 'Escribe un número entero de 1 a 50.', 'Elige la prioridad.']) expect(screen.getByText(text)).toBeDefined();
    expect(writes()).toEqual([]);
  });

  it('sends the request with an Idempotency-Key and without a hospital, and opens its detail', async () => {
    const { writes } = open();
    fill();

    submit();

    await screen.findByText('Dirección: /staff/requests/b1000001-0000-4000-8000-000000000001');
    expect(writes()).toHaveLength(1);
    expect(writes()[0].body).toEqual({ bloodType: 'O_NEG', component: 'RBC', quantity: 2, priority: 'URGENT' });
    expect(writes()[0].idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('shows the stock of the chosen blood as a reference: the units, «Stock crítico» and «Agotado»', async () => {
    open();
    choose(/^Tipo de sangre/, 'O_NEG');
    expect(screen.queryByText(/Disponible en la red/)).toBeNull();
    choose(/^Componente/, 'RBC');

    const reference = await screen.findByText('Disponible en la red: 1 unidad');
    expect(within(reference.parentElement!).getByText('Stock crítico')).toBeDefined();
    choose(/^Tipo de sangre/, 'B_NEG');
    expect(screen.getByText('Disponible en la red: Agotado')).toBeDefined();
  });

  it('lets the hospital ask when the stock cannot be read', async () => {
    const { writes } = open('hospital', { intercept: ({ path }) => (path === '/api/v1/stock' ? gateway(403) : undefined) });
    fill();

    expect(await screen.findByText('No pudimos leer las existencias. Puedes enviar la solicitud igual.')).toBeDefined();
    submit();
    await waitFor(() => expect(writes()).toHaveLength(1));
  });

  it('asks for an extra confirmation of an EMERGENCY, and sends nothing when it is dismissed', async () => {
    const { writes } = open();
    fill({ priority: 'EMERGENCY' });

    submit();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Se atenderá antes que las demás solicitudes. Confírmala solo si es una emergencia.')).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Volver' }));
    expect(writes()).toEqual([]);

    submit();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirmar emergencia' }));
    await screen.findByText(/Dirección: \/staff\/requests\/b1000001/);
    expect(writes()[0].body).toMatchObject({ priority: 'EMERGENCY' });
  });

  /** The service stores the first request, but the gateway cuts its answer (504). */
  function openLosingTheFirstAnswer() {
    let lost = true;
    const backend = createDistributionBackend({ caller: { roles: ['hospital'], site: HOSPITAL_QUITO } });
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const response = await backend.fetch(input as string, init);
      if (init?.method !== 'POST' || !lost) return response;
      lost = false;
      return gateway(504);
    };
    renderScreens([{ path: PATH, element: <StaffRequestForm /> }], PATH, fetch, ['hospital']);
    return { ...backend, before: backend.all().length };
  }

  it('reuses the key to repeat the same content after a lost answer, so it does not ask twice', async () => {
    const { writes, all, before } = openLosingTheFirstAnswer();
    fill();

    submit();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('No sabemos si la solicitud se registró.');
    expect(alert.textContent).toContain('Si la envías de nuevo sin cambios, no se duplicará. Si cambias algún dato, será otra solicitud.');
    submit();

    await screen.findByText(/Dirección: \/staff\/requests\/b1000001/);
    const keys = writes().map((write) => write.idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
    expect(all()).toHaveLength(before + 1);
  });

  it('sends a new key when the content changed after a lost answer, and does not say it was already sent', async () => {
    const { writes } = openLosingTheFirstAnswer();
    fill();
    submit();
    await screen.findByRole('alert');

    choose(/^Cantidad/, '3');
    submit();

    await waitFor(() => expect(writes()).toHaveLength(2));
    const [first, second] = writes();
    expect(second.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(second.idempotencyKey).not.toBe(first.idempotencyKey);
    expect(second.body).toMatchObject({ quantity: 3 });
    // It opens the second request: the service had stored the first one too.
    await screen.findByText(/Dirección: \/staff\/requests\/b1000002/);
    expect(screen.queryByText('Esta solicitud ya fue enviada.')).toBeNull();
  });

  it('goes back to the first key when the content is the first one again', async () => {
    const { writes } = open('hospital', { intercept: ({ method }) => (method === 'POST' ? gateway(503) : undefined) });
    fill();
    for (const [index, quantity] of ['2', '3', '2'].entries()) {
      choose(/^Cantidad/, quantity);
      submit();
      await waitFor(() => expect(writes()).toHaveLength(index + 1));
      await screen.findByRole('alert');
    }

    const [first, second, third] = writes().map((write) => write.idempotencyKey);
    expect(second).not.toBe(first);
    expect(third).toBe(first);
  });

  it('takes a 422 idempotency-key-reused as already sent: it leads to the list and offers no new send', async () => {
    const problem = { type: 'https://yawar.ec/problems/idempotency-key-reused', title: 'Clave ya usada', status: 422, detail: 'La clave pertenece a otra solicitud.' };
    open('hospital', { intercept: ({ method }) => (method === 'POST' ? new Response(JSON.stringify(problem), { status: 422, headers: { 'Content-Type': 'application/problem+json' } }) : undefined) });
    fill();
    submit();

    const alert = await screen.findByText('Esta solicitud ya fue enviada.');
    expect(within(alert.closest('[role="alert"]') as HTMLElement).getByRole('link', { name: 'Ver las solicitudes' }).getAttribute('href')).toBe('/staff/requests');
    expect(screen.queryByRole('button', { name: 'Enviar solicitud' })).toBeNull();
  });

  it('shows what the service says about the hospital of the account (403 with a code)', async () => {
    open('hospital', { caller: { roles: ['hospital'], site: '' } });
    fill();

    submit();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Cuenta sin hospital asignado');
    expect(alert.textContent).toContain('Pide al administrador que registre tu sede.');
  });

  it('waits the Retry-After of a 429 and offers to sign in again after a 401', async () => {
    let status = 429;
    const { auth } = open('hospital', { intercept: ({ method }) => (method === 'POST' ? gateway(status, status === 429 ? { 'Retry-After': '30' } : {}) : undefined) });
    fill();

    submit();
    expect(((await screen.findByRole('button', { name: 'Reintentar en 30 s' })) as HTMLButtonElement).disabled).toBe(true);
    cleanup();

    status = 401;
    const second = open('hospital', { intercept: ({ method }) => (method === 'POST' ? gateway(status) : undefined) });
    fill();
    submit();
    fireEvent.click(await screen.findByRole('button', { name: 'Ingresar de nuevo' }));
    expect(second.auth.login).toHaveBeenCalledWith(PATH);
    expect(auth.login).not.toHaveBeenCalled();
  });
});

describe('StaffRequestForm for logistics', () => {
  it('asks for the hospital, out of the list, and sends it', async () => {
    const { writes } = open('logistics');
    expect(screen.getByRole('heading', { level: 1, name: 'Registrar solicitud para un hospital' })).toBeDefined();
    const select = screen.getByLabelText(/^Hospital/);
    expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Elige una opción',
      'Hospital Carlos Andrade Marín (Quito)',
      'Hospital Teodoro Maldonado Carbo (Guayaquil)',
    ]);
    fill();
    submit();
    expect(screen.getByText('Elige el hospital.')).toBeDefined();
    expect(writes()).toEqual([]);

    choose(/^Hospital/, 'guayaquil-htmc');
    submit();
    await screen.findByText(/Dirección: \/staff\/requests\/b1000001/);
    expect(writes()[0].body).toEqual({ hospitalCode: 'guayaquil-htmc', bloodType: 'O_NEG', component: 'RBC', quantity: 2, priority: 'URGENT' });
  });

  it('marks the hospital the service does not know', async () => {
    const problem = { type: 'https://yawar.ec/problems/invalid-request', title: 'Datos no válidos', status: 400, detail: 'Ese hospital no está registrado.', fields: ['hospitalCode'], code: 'unknown-hospital' };
    open('logistics', { intercept: ({ method }) => (method === 'POST' ? new Response(JSON.stringify(problem), { status: 400, headers: { 'Content-Type': 'application/problem+json' } }) : undefined) });
    fill();
    choose(/^Hospital/, 'guayaquil-htmc');

    submit();

    await waitFor(() => expect(screen.getByLabelText(/^Hospital/).getAttribute('aria-invalid')).toBe('true'));
  });
});
