import { createDistributionBackend, type ServeDistribution } from '@yawar/shared/testing/distributionBackend';
import { HOSPITAL_QUITO, REQUEST_ABANDONED, REQUEST_EXPIRING, REQUEST_PENDING, REQUEST_RESERVED } from '@yawar/shared/testing/distribution';
import { gateway } from '@yawar/shared/testing/inventoryBackend';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffRequests } from './StaffRequests';

const PATH = '/staff/requests';

function open(role: 'hospital' | 'logistics' | 'administrator' | 'auditor', entry = PATH, serve: Partial<ServeDistribution> = {}) {
  const backend = createDistributionBackend({ caller: { roles: [role], site: HOSPITAL_QUITO }, ...serve });
  return { ...backend, ...renderScreens([{ path: PATH, element: <StaffRequests /> }], entry, backend.fetch, [role]) };
}
const names = () => screen.getAllByRole('link', { name: /^Solicitud / }).map((link) => link.textContent);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('StaffRequests for a hospital', () => {
  it('lists «Mis solicitudes», the newest first, with blood, quantity, priority and status', async () => {
    const { log } = open('hospital');

    const table = await screen.findByRole('table', { name: 'Solicitudes de sangre' });
    expect(screen.getByRole('heading', { level: 1, name: 'Mis solicitudes' })).toBeDefined();
    expect(names().slice(0, 2)).toEqual(['Solicitud a1000001', 'Solicitud a1000002']);
    const row = within(table).getByRole('link', { name: 'Solicitud a1000001' }).closest('tr')!;
    for (const text of ['O-', 'Glóbulos rojos', '2 unidades', 'Urgente', 'Pendiente']) expect(row.textContent).toContain(text);
    expect(within(row).getByRole('link').getAttribute('href')).toBe(`${PATH}/${REQUEST_PENDING.id}`);
    expect(screen.getByText('Mostrando 1–7 de 7 solicitudes')).toBeDefined();
    expect(log()).toEqual(['GET /requests?page=0&size=20']);
  });

  it('filters by status through the server and keeps the filter in the address', async () => {
    const { log } = open('hospital');
    await screen.findByRole('table');

    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'FAILED' } });

    await screen.findByText('Mostrando 1–1 de 1 solicitud');
    expect(names()).toEqual([`Solicitud ${REQUEST_ABANDONED.id.slice(0, 8)}`]);
    expect(screen.getByText(`Dirección: ${PATH}?estado=FAILED`)).toBeDefined();
    expect(log().at(-1)).toBe('GET /requests?status=FAILED&page=0&size=20');
  });

  it('turns the pages', async () => {
    const requests = Array.from({ length: 21 }, (_, index) => ({ ...REQUEST_PENDING, id: `d10000${String(index).padStart(2, '0')}-0000-4000-8000-000000000001` }));
    open('hospital', PATH, { requests });
    await screen.findByText('Mostrando 1–20 de 21 solicitudes');

    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));

    await screen.findByText('Mostrando 21–21 de 21 solicitudes');
    expect(screen.getByText(`Dirección: ${PATH}?pagina=2`)).toBeDefined();
  });

  it('is a list of cards on a narrow screen', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    open('hospital');

    const list = await screen.findByRole('list', { name: 'Solicitudes de sangre' });
    expect(screen.queryByRole('table')).toBeNull();
    expect(within(list).getAllByRole('listitem')).toHaveLength(7);
  });

  it('offers a new request, says when there is none, and explains a failed read', async () => {
    open('hospital', PATH, { requests: [] });
    await screen.findByText('No hay solicitudes');
    expect(screen.getByRole('link', { name: 'Nueva solicitud de sangre' }).getAttribute('href')).toBe('/staff/requests/new');
    cleanup();

    open('hospital', PATH, { intercept: () => gateway(403) });
    await screen.findByText('No pudimos cargar las solicitudes');
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    cleanup();

    // The 403 of the service carries a code and says what to do; the one of the gateway does not.
    open('hospital', PATH, { caller: { roles: ['hospital'], site: '' } });
    expect(await screen.findByText(/Pide al administrador que registre tu sede/)).toBeDefined();
  });

  it('never shows the hospital: they are all its own', async () => {
    open('hospital');
    await screen.findByRole('table');

    expect(screen.queryByRole('columnheader', { name: 'Hospital' })).toBeNull();
    expect(names()).not.toContain(`Solicitud ${REQUEST_EXPIRING.id.slice(0, 8)}`);
    expect(names()).toContain(`Solicitud ${REQUEST_RESERVED.id.slice(0, 8)}`);
  });
});
