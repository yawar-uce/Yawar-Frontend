import type { Role } from '@yawar/shared';
import { BANK_QUITO, BANK_UNNAMED, INVENTORY_NOW, PROBLEM_INVALID_THRESHOLDS, THRESHOLDS_EMPTY } from '@yawar/shared/testing/inventory';
import { createInventoryBackend, gateway, problem, type Sent, type Serve } from '@yawar/shared/testing/inventoryBackend';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreens } from './inventory/inventoryHarness';
import { StaffThresholds } from './StaffThresholds';

const PATH = '/staff/inventory/thresholds';

function open(serve: Serve = {}, roles: readonly Role[] = ['logistics']) {
  const backend = createInventoryBackend(serve);
  return { ...backend, ...renderScreens([{ path: PATH, element: <StaffThresholds /> }], PATH, backend.fetch, roles) };
}

/** The value next to a label of the data list. */
const value = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling as HTMLElement;
const ready = () => screen.findByText('Mínimo general', { selector: 'dt' });
const rules = () => within(screen.getByRole('region', { name: 'Reglas por banco y tipo de sangre' })).getByRole('table');
const thresholdReads = (requests: () => string[]) => requests().filter((line) => line === 'GET /thresholds').length;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(INVENTORY_NOW));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('StaffThresholds: reading the thresholds', () => {
  it('titles the screen «Umbrales de existencias», focuses the title and links back to the summary', async () => {
    open();

    const heading = screen.getByRole('heading', { level: 1, name: 'Umbrales de existencias' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByRole('link', { name: 'Volver al resumen de inventario' }).getAttribute('href')).toBe('/staff/inventory');
    expect(screen.getByText('Cargando los umbrales…')).toBeDefined();
    await ready();
  });

  it('explains what a minimum means and shows the general minimum', async () => {
    open();
    await ready();

    expect(screen.getByText('Una existencia es crítica cuando sus unidades disponibles son menos que su mínimo.')).toBeDefined();
    expect(value('Mínimo general').textContent).toBe('5');
    expect(screen.getByText('Mínimo general 5, 2 reglas.')).toBeDefined();
  });

  it('lists the rules in the order of the service: the bank by its name, or «Todos los bancos», the blood type and the minimum', async () => {
    open();
    await ready();
    await within(rules()).findByRole('rowheader', { name: 'Cruz Roja Quito' });

    const rows = within(rules())
      .getAllByRole('row')
      .slice(1)
      .map((row) => [within(row).getByRole('rowheader'), ...within(row).getAllByRole('cell')].map((cell) => cell.textContent));
    expect(rows).toEqual([
      ['Todos los bancos', 'O-', '10'],
      ['Cruz Roja Quito', 'O-', '15'],
    ]);
    expect(within(rules()).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Banco', 'Tipo de sangre', 'Mínimo']);
  });

  it('says there are no rules when the configuration has none', async () => {
    open({ thresholds: THRESHOLDS_EMPTY });
    await ready();

    expect(value('Mínimo general').textContent).toBe('0');
    expect(screen.getByText('No hay reglas: todas las existencias usan el mínimo general.')).toBeDefined();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it.each([['logistics'], ['auditor']] as const)('is read only for %s: it says so and offers nothing to edit', async (role) => {
    const { writes } = open({}, [role]);
    await ready();

    expect(screen.getByText('Tu rol solo permite consultar los umbrales: los cambia la administración.')).toBeDefined();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Actualizar']);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(writes()).toEqual([]);
  });

  it('reads the thresholds again with «Actualizar»', async () => {
    const { requests } = open();
    await ready();

    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));

    await waitFor(() => expect(thresholdReads(requests)).toBe(2));
  });

  it('shows an error with «Reintentar» when the thresholds cannot be read, and reads them on retry', async () => {
    let fail = true;
    const { requests } = open({ intercept: (sent) => (fail && sent.path === '/api/v1/thresholds' ? gateway(503) : undefined) });

    const alert = await screen.findByRole('alert', {}, { timeout: 4000 });
    expect(within(alert).getByText('No pudimos cargar los umbrales')).toBeDefined();
    expect(screen.queryByText('Mínimo general')).toBeNull();
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));

    await ready();
    expect(thresholdReads(requests)).toBeGreaterThan(1);
  });

  it('says there is no permission on a 403, with nothing to retry', async () => {
    open({ intercept: (sent) => (sent.path === '/api/v1/thresholds' ? gateway(403) : undefined) });

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/Sin permiso/)).toBeDefined();
    expect(within(alert).queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });
});

const edit = async (serve: Serve = {}) => {
  const backend = open(serve, ['administrator']);
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Editar umbrales' }));
  await screen.findByLabelText(/^Mínimo general/);
  return backend;
};
const rule = (number: number) => within(screen.getByRole('group', { name: `Regla ${number}` }));
const type = (field: HTMLElement, text: string) => fireEvent.change(field, { target: { value: text } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar umbrales' }));
const confirm = async () => {
  const box = await screen.findByRole('dialog');
  fireEvent.click(within(box).getByRole('button', { name: 'Reemplazar umbrales' }));
};
const field = (element: HTMLElement) => element as HTMLInputElement | HTMLSelectElement;

describe('StaffThresholds: an administrator replaces the thresholds', () => {
  it('offers «Editar umbrales» to an administrator only, and sends nothing by opening the form', async () => {
    const { writes } = open({}, ['administrator']);
    await ready();

    expect(screen.queryByText('Tu rol solo permite consultar los umbrales: los cambia la administración.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Editar umbrales' }));

    expect(await screen.findByLabelText(/^Mínimo general/)).toBeDefined();
    expect(writes()).toEqual([]);
  });

  it('opens the form with the stored configuration', async () => {
    await edit();
    await rule(2).findByRole('option', { name: 'Cruz Roja Quito' });

    expect(field(screen.getByLabelText(/^Mínimo general/)).value).toBe('5');
    expect(field(rule(1).getByLabelText('Banco')).value).toBe('');
    expect(field(rule(1).getByLabelText(/^Tipo de sangre/)).value).toBe('O_NEG');
    expect(field(rule(1).getByLabelText(/^Mínimo/)).value).toBe('10');
    expect(field(rule(2).getByLabelText('Banco')).value).toBe(BANK_QUITO);
    expect(field(rule(2).getByLabelText(/^Mínimo/)).value).toBe('15');
    expect(screen.queryByRole('group', { name: 'Regla 3' })).toBeNull();
  });

  it('asks for confirmation, then sends the WHOLE configuration with If-Match and shows what the service stored', async () => {
    const { writes, requests } = await edit();
    type(screen.getByLabelText(/^Mínimo general/), '8');
    type(rule(2).getByLabelText(/^Mínimo/), '20');
    fireEvent.click(screen.getByRole('button', { name: 'Agregar regla' }));
    type(rule(3).getByLabelText(/^Tipo de sangre/), 'A_POS');
    type(rule(3).getByLabelText(/^Mínimo/), '4');

    save();

    const box = await screen.findByRole('dialog');
    expect(within(box).getByText('Se reemplazará toda la configuración: mínimo general 8 y 3 reglas.')).toBeDefined();
    expect(writes()).toEqual([]);
    await confirm();

    expect(await screen.findByText('Umbrales guardados.')).toBeDefined();
    expect(writes()).toEqual([
      expect.objectContaining({
        method: 'PUT',
        path: '/api/v1/thresholds',
        ifMatch: '"2"',
        body: {
          defaultMinimum: 8,
          rules: [
            { bloodType: 'O_NEG', minimum: 10 },
            { bankId: BANK_QUITO, bloodType: 'O_NEG', minimum: 20 },
            { bloodType: 'A_POS', minimum: 4 },
          ],
        },
      }),
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(value('Mínimo general').textContent).toBe('8');
    expect(within(rules()).getAllByRole('row')).toHaveLength(4);
    // The answer of the PUT is the new configuration: it is not read again.
    expect(thresholdReads(requests)).toBe(1);
  });

  it('removes a rule: the request carries only the ones left', async () => {
    const { writes } = await edit();

    fireEvent.click(screen.getByRole('button', { name: 'Quitar regla 1' }));
    save();
    await confirm();

    await screen.findByText('Umbrales guardados.');
    expect(writes()[0].body).toEqual({ defaultMinimum: 5, rules: [{ bankId: BANK_QUITO, bloodType: 'O_NEG', minimum: 15 }] });
  });

  it('keeps the rule of a bank the catalogue does not list: replacing everything must not drop it', async () => {
    const { writes } = await edit({ thresholds: { defaultMinimum: 3, rules: [{ bankId: BANK_UNNAMED, bloodType: 'B_POS', minimum: 2 }], version: 7 } });

    expect(field(rule(1).getByLabelText('Banco')).value).toBe(BANK_UNNAMED);
    type(screen.getByLabelText(/^Mínimo general/), '4');
    save();
    await confirm();

    await screen.findByText('Umbrales guardados.');
    expect(writes()[0]).toMatchObject({ ifMatch: '"7"', body: { defaultMinimum: 4, rules: [{ bankId: BANK_UNNAMED, bloodType: 'B_POS', minimum: 2 }] } });
  });

  it.each([[''], ['-1'], ['2.5'], ['10001'], ['diez']])('refuses the minimum «%s» without asking to confirm or sending', async (text) => {
    const { writes } = await edit();
    type(screen.getByLabelText(/^Mínimo general/), text);

    save();

    expect(await screen.findByText('Escribe un número entero de 0 a 10000.')).toBeDefined();
    expect(screen.getByLabelText(/^Mínimo general/).getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes()).toEqual([]);
  });

  it('refuses two rules for the same bank and blood type, and a rule without blood type', async () => {
    const { writes } = await edit();
    fireEvent.click(screen.getByRole('button', { name: 'Agregar regla' }));
    type(rule(3).getByLabelText(/^Tipo de sangre/), 'O_NEG');
    type(rule(3).getByLabelText(/^Mínimo/), '1');
    fireEvent.click(screen.getByRole('button', { name: 'Agregar regla' }));
    type(rule(4).getByLabelText(/^Mínimo/), '1');

    save();

    expect(await rule(1).findByText('Ya hay otra regla para este banco y tipo de sangre.')).toBeDefined();
    expect(rule(3).getByText('Ya hay otra regla para este banco y tipo de sangre.')).toBeDefined();
    expect(rule(2).queryByText('Ya hay otra regla para este banco y tipo de sangre.')).toBeNull();
    expect(rule(4).getByText('Elige el tipo de sangre.')).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes()).toEqual([]);
  });

  it('sends nothing when the confirmation is cancelled, and keeps what was typed', async () => {
    const { writes } = await edit();
    type(screen.getByLabelText(/^Mínimo general/), '9');
    save();

    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(field(screen.getByLabelText(/^Mínimo general/)).value).toBe('9');
    expect(writes()).toEqual([]);
  });

  it('discards the edits with «Cancelar» and shows the stored configuration again', async () => {
    const { writes } = await edit();
    type(screen.getByLabelText(/^Mínimo general/), '9');

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(value('Mínimo general').textContent).toBe('5');
    fireEvent.click(screen.getByRole('button', { name: 'Editar umbrales' }));
    expect(field(await screen.findByLabelText(/^Mínimo general/)).value).toBe('5');
    expect(writes()).toEqual([]);
  });

  it('ignores a second press while the request is out, and cannot be dismissed meanwhile', async () => {
    let answer: (() => void) | undefined;
    const held = new Promise<undefined>((resolve) => {
      answer = () => resolve(undefined);
    });
    const { writes } = await edit({ intercept: (sent: Sent) => (sent.method === 'PUT' ? held : undefined) });
    save();
    const box = await screen.findByRole('dialog');

    fireEvent.click(within(box).getByRole('button', { name: 'Reemplazar umbrales' }));
    const busy = await within(box).findByRole('button', { name: 'Guardando…' });
    fireEvent.click(busy);

    expect((within(box).getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(box).getByRole('button', { name: 'Cerrar diálogo' }) as HTMLButtonElement).disabled).toBe(true);
    answer?.();
    await screen.findByText('Umbrales guardados.');
    expect(writes()).toHaveLength(1);
  });

  it('uses the NEW ETag of the last save on the next one', async () => {
    const { writes } = await edit();
    save();
    await confirm();
    await screen.findByText('Umbrales guardados.');

    fireEvent.click(screen.getByRole('button', { name: 'Editar umbrales' }));
    type(await screen.findByLabelText(/^Mínimo general/), '6');
    save();
    await confirm();

    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes().map((write) => write.ifMatch)).toEqual(['"2"', '"3"']);
  });

  it('shows a 422 invalid-thresholds with the text of the service and keeps the form', async () => {
    const { writes } = await edit({ intercept: (sent: Sent) => (sent.method === 'PUT' ? problem(PROBLEM_INVALID_THRESHOLDS) : undefined) });
    type(screen.getByLabelText(/^Mínimo general/), '6');
    save();
    await confirm();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Umbrales no válidos')).toBeDefined();
    expect(within(alert).getByText('Hay dos reglas para el mismo banco y tipo de sangre.')).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(field(screen.getByLabelText(/^Mínimo general/)).value).toBe('6');
    expect(writes()).toHaveLength(1);
  });
});

describe('StaffThresholds: the save is refused or lost', () => {
  /** Opens the form over an API whose FIRST PUT gets `response`; later ones reach the simulated API. */
  const failOnce = async (response: () => Response) => {
    let first = true;
    const backend = await edit({
      intercept: (sent: Sent) => {
        if (sent.method !== 'PUT' || !first) return undefined;
        first = false;
        return response();
      },
    });
    type(screen.getByLabelText(/^Mínimo general/), '6');
    save();
    await confirm();
    return backend;
  };

  it('after a 412 says «Los umbrales cambiaron, se recargaron los datos.», shows the stored configuration in the form and saves with the new ETag', async () => {
    const backend = await edit();
    type(screen.getByLabelText(/^Mínimo general/), '6');
    // Another administrator saved meanwhile: the version is 3 now, the form still holds "2".
    backend.replaceThresholds({ defaultMinimum: 7, rules: [{ bankId: null, bloodType: 'AB_NEG', minimum: 1 }] });

    save();
    await confirm();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Los umbrales cambiaron, se recargaron los datos.')).toBeDefined();
    expect(within(alert).getByText(/Tus cambios no se guardaron/)).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(thresholdReads(backend.requests)).toBe(2);
    // The PUT replaces everything, so the form restarts from what is stored now: nothing of the other person is overwritten.
    await waitFor(() => expect(field(screen.getByLabelText(/^Mínimo general/)).value).toBe('7'));
    expect(field(rule(1).getByLabelText(/^Tipo de sangre/)).value).toBe('AB_NEG');
    expect(screen.queryByRole('group', { name: 'Regla 2' })).toBeNull();

    type(screen.getByLabelText(/^Mínimo general/), '6');
    save();
    await confirm();

    await screen.findByText('Umbrales guardados.');
    expect(backend.writes().map((write) => write.ifMatch)).toEqual(['"2"', '"3"']);
    expect(backend.writes()[1].body).toEqual({ defaultMinimum: 6, rules: [{ bloodType: 'AB_NEG', minimum: 1 }] });
  });

  it('401: offers to sign in again, coming back to this screen', async () => {
    const { auth } = await failOnce(() => gateway(401));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Tu sesión expiró.')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Ingresar de nuevo' }));

    expect(auth.login).toHaveBeenCalledWith(PATH);
  });

  it('403: says there is no permission', async () => {
    await failOnce(() => gateway(403));

    expect(within(await screen.findByRole('alert')).getByText('Sin permiso')).toBeDefined();
  });

  it('429: respects Retry-After before letting the save be repeated', async () => {
    const { writes } = await failOnce(() => gateway(429, { 'Retry-After': '2' }));

    expect(within(await screen.findByRole('alert')).getByText('Demasiadas solicitudes en poco tiempo.')).toBeDefined();
    const waiting = screen.getByRole('button', { name: 'Reintentar en 2 s' }) as HTMLButtonElement;
    expect(waiting.disabled).toBe(true);

    fireEvent.click(await screen.findByRole('button', { name: 'Guardar umbrales' }, { timeout: 4000 }));
    await confirm();
    await screen.findByText('Umbrales guardados.');
    expect(writes()).toHaveLength(2);
  });

  it('503: says nothing changed, keeps what was typed and the save can be repeated', async () => {
    const { writes } = await failOnce(() => gateway(503));

    expect(within(await screen.findByRole('alert')).getByText('El servicio no está disponible.')).toBeDefined();
    expect(field(screen.getByLabelText(/^Mínimo general/)).value).toBe('6');
    save();
    await confirm();

    await screen.findByText('Umbrales guardados.');
    expect(writes().map((write) => write.ifMatch)).toEqual(['"2"', '"2"']);
  });

  it('504: reads the thresholds again before letting the save be repeated', async () => {
    const { requests } = await failOnce(() => gateway(504));

    expect(within(await screen.findByRole('alert')).getByText('No sabemos si el cambio se guardó.')).toBeDefined();
    await waitFor(() => expect(thresholdReads(requests)).toBe(2));
    expect(field(screen.getByLabelText(/^Mínimo general/)).value).toBe('5');
  });

  it('428: is logged as a bug of the client', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const missing = { type: 'https://yawar.ec/problems/if-match-required', title: 'Falta la versión', status: 428, detail: 'x' };
    await failOnce(() => problem(missing));

    expect(within(await screen.findByRole('alert')).getByText('No pudimos enviar la solicitud.')).toBeDefined();
    expect(log).toHaveBeenCalledWith('[inventory] client bug in PUT /thresholds: status 428, code if-match-required');
    log.mockRestore();
  });
});
