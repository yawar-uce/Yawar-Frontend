import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient } from '@yawar/shared';
import { pointLabel } from '@yawar/shared/preferredPoint';
import { POINT_FIXED, POINT_NO_SLOTS, POINT_TEMPORARY } from '@yawar/shared/testing';
import {
  DONOR_NO_POINT,
  DONOR_WITH_GONE_POINT,
  DONOR_WITH_POINT,
  POINT_GONE_ID,
  PROBLEM_DONOR_INVALID_OTHER,
  PROBLEM_DONOR_INVALID_POINT,
  PROBLEM_DONOR_STALE,
  UPDATE_CHOOSE_DRIVE,
  UPDATE_CHOOSE_POINT,
  UPDATE_CLEAR_POINT,
} from '@yawar/shared/testing/donors';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { DonorProfileEdit } from './DonorProfileEdit';

// The preferred donation point in the edit form (RF-09, HU-04, YAW-248): a native select fed by every page of the open points,
// whose states never block saving the rest of the profile (RN-11).

const LABEL = 'Punto de donación preferido';
const problem = (body: unknown, status: number) => Response.json(body, { status, headers: { 'Content-Type': 'application/problem+json' } });
const page = (items: unknown[], index = 0, hasNext = false) => Response.json({ page: index, size: 50, hasNext, items });

interface Handlers {
  profile?: (call: number) => Response;
  put?: () => Response;
  points?: (page: number) => Response | Promise<Response>;
}

function renderEdit({ profile, put, points }: Handlers = {}) {
  let reads = 0;
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (url.includes('/api/v1/donation-points')) return (points ?? (() => page([POINT_FIXED, POINT_TEMPORARY])))(Number(new URL(url).searchParams.get('page')));
    if (init?.method === 'PUT') return (put ?? (() => new Response(null, { status: 500 })))();
    reads += 1;
    return (profile ?? (() => Response.json(DONOR_NO_POINT, { headers: { ETag: '"3"' } })))(reads);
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
  function Saved() {
    return <p>Vista del perfil, guardado: {String((useLocation().state as { saved?: boolean } | null)?.saved === true)}</p>;
  }
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth}>
        <ApiContext.Provider value={api}>
          <MemoryRouter initialEntries={['/donor/profile/edit']}>
            <Routes>
              <Route path="/donor/profile/edit" element={<DonorProfileEdit />} />
              <Route path="/donor/profile" element={<Saved />} />
            </Routes>
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { fetchMock, client };
}

const selector = async () => (await screen.findByLabelText(LABEL)) as HTMLSelectElement;
const optionTexts = (select: HTMLSelectElement) => Array.from(select.options).map((option) => option.text);
const choose = (select: HTMLSelectElement, value: string) => fireEvent.change(select, { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
/** The last PUT sent (a test may send one that fails and then another). */
const putOf = (fetchMock: ReturnType<typeof renderEdit>['fetchMock']) => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT').at(-1)!;
/** The read of the points retries once after a second before it gives up, so its failure takes a moment to show. */
const FAILED = { timeout: 4000 };
const bodyOf = (fetchMock: ReturnType<typeof renderEdit>['fetchMock']) => JSON.parse(String(putOf(fetchMock)[1]?.body)) as Record<string, unknown>;
const savedStub = () => put(DONOR_NO_POINT);
const put = (body: unknown) => Response.json(body, { headers: { ETag: '"4"' } });

afterEach(cleanup);

describe('the selector of the preferred donation point', () => {
  it('is a native select with its label, «Sin preferencia» first, and each open point by name and address', async () => {
    renderEdit();

    const select = await selector();
    await waitFor(() => expect(optionTexts(select)).toHaveLength(3));

    expect(select.tagName).toBe('SELECT');
    expect(optionTexts(select)).toEqual(['Sin preferencia', pointLabel(POINT_FIXED), pointLabel(POINT_TEMPORARY)]);
    expect(select.value).toBe('');
    expect(select.required).toBe(false);
  });

  it('reads every page of the points, 50 at a time', async () => {
    const { fetchMock } = renderEdit({
      points: (index) => (index === 0 ? page([POINT_FIXED], 0, true) : page([POINT_TEMPORARY, POINT_NO_SLOTS], 1, false)),
    });

    const select = await selector();
    await waitFor(() => expect(optionTexts(select)).toHaveLength(4));

    expect(optionTexts(select).slice(1)).toEqual([pointLabel(POINT_FIXED), pointLabel(POINT_TEMPORARY), pointLabel(POINT_NO_SLOTS)]);
    const urls = fetchMock.mock.calls.map(([input]) => String(input)).filter((url) => url.includes('donation-points'));
    expect(urls).toEqual(['http://gateway/api/v1/donation-points?page=0&size=50', 'http://gateway/api/v1/donation-points?page=1&size=50']);
  });

  it('chooses a point and saves its id with the ETag of the read', async () => {
    const { fetchMock } = renderEdit({ put: savedStub });
    const select = await selector();
    await waitFor(() => expect(optionTexts(select)).toHaveLength(3));

    choose(select, POINT_FIXED.id);
    save();

    expect(await screen.findByText('Vista del perfil, guardado: true')).toBeDefined();
    expect(bodyOf(fetchMock)).toEqual(UPDATE_CHOOSE_POINT);
    expect(new Headers(putOf(fetchMock)[1]?.headers).get('If-Match')).toBe('"3"');
  });

  it('shows the saved point selected and changes it for another', async () => {
    const { fetchMock } = renderEdit({
      profile: () => Response.json(DONOR_WITH_POINT, { headers: { ETag: '"3"' } }),
      put: savedStub,
    });
    const select = await selector();
    await waitFor(() => expect(select.value).toBe(POINT_FIXED.id));
    expect(select.selectedOptions[0]?.text).toBe(pointLabel(POINT_FIXED));

    choose(select, POINT_TEMPORARY.id);
    save();

    await screen.findByText(/Vista del perfil/);
    expect(bodyOf(fetchMock)).toEqual(UPDATE_CHOOSE_DRIVE);
  });

  it('clears the preference with «Sin preferencia»: the body carries null, not a missing member', async () => {
    const { fetchMock } = renderEdit({
      profile: () => Response.json(DONOR_WITH_POINT, { headers: { ETag: '"3"' } }),
      put: savedStub,
    });
    const select = await selector();
    await waitFor(() => expect(select.value).toBe(POINT_FIXED.id));

    choose(select, '');
    save();

    await screen.findByText(/Vista del perfil/);
    expect(bodyOf(fetchMock)).toEqual(UPDATE_CLEAR_POINT);
    expect(bodyOf(fetchMock)).toHaveProperty('preferredPointId', null);
  });

  it('sends the point it loaded when nothing was touched, so saving the rest never erases it', async () => {
    const { fetchMock } = renderEdit({
      profile: () => Response.json(DONOR_WITH_POINT, { headers: { ETag: '"3"' } }),
      put: savedStub,
    });
    await selector();

    save();

    await screen.findByText(/Vista del perfil/);
    expect(bodyOf(fetchMock).preferredPointId).toBe(POINT_FIXED.id);
  });
});

describe('a saved point that is no longer listed', () => {
  const gone = () => Response.json(DONOR_WITH_GONE_POINT, { headers: { ETag: '"3"' } });

  it('stays selected as «Punto guardado (ya no disponible)», with its note, and no name is made up', async () => {
    renderEdit({ profile: gone });

    const select = await selector();
    await waitFor(() => expect(optionTexts(select)).toContain('Punto guardado (ya no disponible)'));

    expect(select.value).toBe(POINT_GONE_ID);
    expect(select.selectedOptions[0]?.text).toBe('Punto guardado (ya no disponible)');
    expect(optionTexts(select)).toEqual(['Sin preferencia', 'Punto guardado (ya no disponible)', pointLabel(POINT_FIXED), pointLabel(POINT_TEMPORARY)]);
    expect(screen.getByText(/El punto que guardaste ya no está disponible/)).toBeDefined();
    expect(select.getAttribute('aria-describedby')).toContain('preferredPointId-hint');
  });

  it('is sent back unchanged when only another field is edited', async () => {
    const { fetchMock } = renderEdit({ profile: gone, put: savedStub });
    const select = await selector();
    await waitFor(() => expect(select.value).toBe(POINT_GONE_ID));

    fireEvent.change(screen.getByLabelText('Teléfono (opcional)'), { target: { value: '+593991111111' } });
    save();

    await screen.findByText(/Vista del perfil/);
    expect(bodyOf(fetchMock)).toMatchObject({ preferredPointId: POINT_GONE_ID, phone: '+593991111111' });
  });

  it('can be replaced, and the old one can be chosen again before saving', async () => {
    renderEdit({ profile: gone });
    const select = await selector();
    await waitFor(() => expect(select.value).toBe(POINT_GONE_ID));

    choose(select, POINT_FIXED.id);
    expect(select.value).toBe(POINT_FIXED.id);
    choose(select, POINT_GONE_ID);

    expect(select.value).toBe(POINT_GONE_ID);
  });
});

describe('the selector never blocks the rest of the profile', () => {
  it('while the points load: the saved point is kept as «Punto guardado», a note says so, and saving works', async () => {
    const { fetchMock } = renderEdit({
      profile: () => Response.json(DONOR_WITH_POINT, { headers: { ETag: '"3"' } }),
      points: () => new Promise<Response>(() => {}),
      put: savedStub,
    });

    const select = await selector();

    expect(optionTexts(select)).toEqual(['Sin preferencia', 'Punto guardado']);
    expect(select.value).toBe(POINT_FIXED.id);
    expect(screen.getByText('Cargando los puntos de donación…')).toBeDefined();
    expect(select.disabled).toBe(false);
    save();
    await screen.findByText(/Vista del perfil/);
    expect(bodyOf(fetchMock).preferredPointId).toBe(POINT_FIXED.id);
  });

  it('when the read fails: a warning with a retry, the profile still saves, and the point it holds does not change', async () => {
    const { fetchMock } = renderEdit({
      profile: () => Response.json(DONOR_WITH_POINT, { headers: { ETag: '"3"' } }),
      points: () => new Response(null, { status: 503 }),
      put: savedStub,
    });

    const select = await selector();
    expect(await screen.findByText(/No pudimos cargar los puntos de donación/, undefined, FAILED)).toBeDefined();

    expect(optionTexts(select)).toEqual(['Sin preferencia', 'Punto guardado']);
    expect(screen.getByRole('button', { name: 'Reintentar cargar los puntos' })).toBeDefined();
    save();
    await screen.findByText(/Vista del perfil/);
    expect(bodyOf(fetchMock).preferredPointId).toBe(POINT_FIXED.id);
  });

  it('a failure of the points is not announced as a second live region, and a retry fills the selector', async () => {
    let healthy = false;
    renderEdit({ points: () => (healthy ? page([POINT_FIXED]) : new Response(null, { status: 503 })) });
    const select = await selector();
    const warning = (await screen.findByText(/No pudimos cargar los puntos de donación/, undefined, FAILED)).closest('.ui-alert') as HTMLElement;

    expect(warning.hasAttribute('role')).toBe(false);
    expect(screen.queryAllByRole('status')).toHaveLength(0);
    healthy = true;
    fireEvent.click(within(warning).getByRole('button', { name: 'Reintentar cargar los puntos' }));

    await waitFor(() => expect(optionTexts(select)).toEqual(['Sin preferencia', pointLabel(POINT_FIXED)]));
    expect(screen.queryByText(/No pudimos cargar los puntos de donación/)).toBeNull();
  });

  it('with no open point: a note says so, «Sin preferencia» is the only choice and saving works', async () => {
    const { fetchMock } = renderEdit({ points: () => page([]), put: savedStub });
    const select = await selector();

    expect(await screen.findByText('Ahora no hay puntos de donación abiertos. Puedes elegir uno más adelante.')).toBeDefined();
    expect(optionTexts(select)).toEqual(['Sin preferencia']);
    save();
    await screen.findByText(/Vista del perfil/);
    expect(bodyOf(fetchMock).preferredPointId).toBeNull();
  });

  it('does not ask for a point to save: a Google donor with nothing else filled still sees it as optional', async () => {
    renderEdit();
    const select = await selector();

    expect(select.required).toBe(false);
    expect(screen.queryByText(/Punto de donación preferido \*/)).toBeNull();
  });
});

describe('what the service says about the point on save', () => {
  it('maps a 400 that names preferredPointId to the field, and puts the focus there', async () => {
    renderEdit({ put: () => problem(PROBLEM_DONOR_INVALID_POINT, 400), profile: () => Response.json({ ...DONOR_WITH_POINT, birthDate: '1995-03-07' }, { headers: { ETag: '"3"' } }) });
    const select = await selector();

    save();

    await waitFor(() => expect(select.getAttribute('aria-invalid')).toBe('true'));
    expect(document.getElementById('preferredPointId-error')?.textContent).toBe('Ese punto no es válido o ya no está disponible. Elige otro o deja «Sin preferencia».');
    expect(select.getAttribute('aria-describedby')).toContain('preferredPointId-error');
    await waitFor(() => expect(document.activeElement).toBe(select));
    expect(screen.queryByText(/No pudimos guardar/)).toBeNull();
  });

  it('clears the error when the donor chooses another point, and saves it', async () => {
    let calls = 0;
    const { fetchMock } = renderEdit({
      put: () => (calls++ === 0 ? problem(PROBLEM_DONOR_INVALID_POINT, 400) : savedStub()),
      profile: () => Response.json({ ...DONOR_WITH_POINT, birthDate: '1995-03-07' }, { headers: { ETag: '"3"' } }),
    });
    const select = await selector();
    await waitFor(() => expect(optionTexts(select)).toHaveLength(3));
    save();
    await waitFor(() => expect(select.getAttribute('aria-invalid')).toBe('true'));

    choose(select, POINT_TEMPORARY.id);
    expect(select.getAttribute('aria-invalid')).toBeNull();
    save();

    await screen.findByText(/Vista del perfil/);
    expect(bodyOf(fetchMock)).toMatchObject({ preferredPointId: POINT_TEMPORARY.id });
  });

  it('keeps the generic message for a 400 about another field', async () => {
    renderEdit({ put: () => problem(PROBLEM_DONOR_INVALID_OTHER, 400), profile: () => Response.json({ ...DONOR_WITH_POINT, birthDate: '1995-03-07' }, { headers: { ETag: '"3"' } }) });
    const select = await selector();

    save();

    expect((await screen.findByRole('alert')).textContent).toContain('No pudimos guardar: revisa que los datos sean válidos.');
    expect(select.getAttribute('aria-invalid')).toBeNull();
  });

  it('on a 412 warns, reads the profile again and keeps what the donor chose: the point and the typed text', async () => {
    renderEdit({
      profile: (call) =>
        Response.json(
          call === 1
            ? { ...DONOR_NO_POINT, birthDate: '1995-03-07' }
            : { ...DONOR_WITH_POINT, birthDate: '1995-03-07', telegramUsername: 'changed_elsewhere' },
          { headers: { ETag: `"${call + 2}"` } },
        ),
      put: () => problem(PROBLEM_DONOR_STALE, 412),
    });
    const select = await selector();
    await waitFor(() => expect(optionTexts(select)).toHaveLength(3));
    choose(select, POINT_TEMPORARY.id);
    fireEvent.change(screen.getByLabelText('Teléfono (opcional)'), { target: { value: '+593991111111' } });

    save();

    const warning = (await screen.findByRole('alert')).textContent;
    expect(warning).toContain('cambiaron en otro lugar');
    expect(warning).toContain('Mantuvimos los cambios que habías hecho');
    // The reloaded form: what the donor edited stays, what the donor did not touch is the fresh version.
    await waitFor(() => expect((screen.getByLabelText('Usuario de Telegram (opcional)') as HTMLInputElement).value).toBe('changed_elsewhere'));
    expect((screen.getByLabelText(LABEL) as HTMLSelectElement).value).toBe(POINT_TEMPORARY.id);
    expect((screen.getByLabelText('Teléfono (opcional)') as HTMLInputElement).value).toBe('+593991111111');
  });

  it('on a 412 with nothing edited shows the point of the new version and does not say anything was kept', async () => {
    renderEdit({
      profile: (call) =>
        Response.json(call === 1 ? { ...DONOR_NO_POINT, birthDate: '1995-03-07' } : { ...DONOR_WITH_POINT, birthDate: '1995-03-07' }, {
          headers: { ETag: `"${call + 2}"` },
        }),
      put: () => problem(PROBLEM_DONOR_STALE, 412),
    });
    await selector();

    save();

    expect((await screen.findByRole('alert')).textContent).not.toContain('Mantuvimos');
    await waitFor(() => expect((screen.getByLabelText(LABEL) as HTMLSelectElement).value).toBe(POINT_FIXED.id));
  });

  it('sends the point the donor kept after a 412, with the ETag of the new version', async () => {
    let refused = false;
    const { fetchMock } = renderEdit({
      profile: (call) => Response.json({ ...DONOR_NO_POINT, birthDate: '1995-03-07' }, { headers: { ETag: `"${call + 2}"` } }),
      put: () => {
        if (refused) return savedStub();
        refused = true;
        return problem(PROBLEM_DONOR_STALE, 412);
      },
    });
    const select = await selector();
    await waitFor(() => expect(optionTexts(select)).toHaveLength(3));
    choose(select, POINT_TEMPORARY.id);
    save();
    await screen.findByText(/Mantuvimos/);
    await waitFor(() => expect((screen.getByLabelText(LABEL) as HTMLSelectElement).value).toBe(POINT_TEMPORARY.id));

    save();

    await screen.findByText(/Vista del perfil/);
    expect(bodyOf(fetchMock).preferredPointId).toBe(POINT_TEMPORARY.id);
    expect(new Headers(putOf(fetchMock)[1]?.headers).get('If-Match')).toBe('"4"');
  });
});

describe('a point chosen in the form that a later read no longer lists', () => {
  it('stays in the selector under its name, with a note, and is the one that is saved (never «Sin preferencia»)', async () => {
    let open = [POINT_FIXED, POINT_TEMPORARY];
    const { fetchMock, client } = renderEdit({ points: () => page(open), put: savedStub });
    const select = await selector();
    await waitFor(() => expect(optionTexts(select)).toHaveLength(3));
    choose(select, POINT_TEMPORARY.id);

    // The drive ended meanwhile: the next read of the points does not list it.
    open = [POINT_FIXED];
    await client.refetchQueries({ queryKey: ['donation-points', 'catalog'] });

    await waitFor(() => expect(optionTexts(select)).toEqual(['Sin preferencia', `${pointLabel(POINT_TEMPORARY)} (ya no disponible)`, pointLabel(POINT_FIXED)]));
    expect(select.value).toBe(POINT_TEMPORARY.id);
    expect(select.selectedOptions[0]?.text).toBe(`${pointLabel(POINT_TEMPORARY)} (ya no disponible)`);
    expect(screen.getByText(/El punto que elegiste ya no está disponible/)).toBeDefined();

    save();
    await screen.findByText(/Vista del perfil/);
    expect(bodyOf(fetchMock).preferredPointId).toBe(POINT_TEMPORARY.id);
  });
});

describe('keyboard', () => {
  it('is reached after the preferred channel in the tab order and has no keyboard trap', async () => {
    renderEdit();
    const select = await selector();
    const channel = screen.getByLabelText('Canal preferido para que te contactemos');
    const controls = Array.from(document.querySelectorAll<HTMLElement>('input, select, button, a[href]'));

    expect(controls.indexOf(select)).toBe(controls.indexOf(channel) + 1);
    select.focus();
    expect(document.activeElement).toBe(select);
  });
});
