import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from './api';
import { CATALOG_MAX_PAGES, CATALOG_PAGE_SIZE, listAllDonationPoints, pointLabel, preferredPointChoices, withPreferredFirst } from './preferredPoint';
import type { PointPageResponse, PointResponse } from './points';
import { POINT_FIXED, POINT_NO_SLOTS, POINT_TEMPORARY } from './testing/appointmentsFixtures';

function pagesApi(pages: Array<Response | Error>) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const page of pages) {
    if (page instanceof Error) fetchMock.mockRejectedValueOnce(page);
    else fetchMock.mockResolvedValueOnce(page);
  }
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
  return { api, fetchMock };
}

const page = (index: number, items: PointResponse[], hasNext: boolean, headers: Record<string, string> = {}) =>
  Response.json({ page: index, size: CATALOG_PAGE_SIZE, hasNext, items } satisfies PointPageResponse, { headers });

describe('listAllDonationPoints', () => {
  it('reads the pages of 50 until the last one and returns the points in order', async () => {
    const { api, fetchMock } = pagesApi([page(0, [POINT_FIXED], true), page(1, [POINT_TEMPORARY], true), page(2, [POINT_NO_SLOTS], false)]);

    const catalog = await listAllDonationPoints(api);

    expect(catalog.points.map((point) => point.id)).toEqual([POINT_FIXED.id, POINT_TEMPORARY.id, POINT_NO_SLOTS.id]);
    expect(catalog.complete).toBe(true);
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      'http://gateway/api/v1/donation-points?page=0&size=50',
      'http://gateway/api/v1/donation-points?page=1&size=50',
      'http://gateway/api/v1/donation-points?page=2&size=50',
    ]);
  });

  it('lists a point that moved between pages once', async () => {
    const { api } = pagesApi([page(0, [POINT_FIXED], true), page(1, [POINT_FIXED, POINT_TEMPORARY], false)]);

    expect((await listAllDonationPoints(api)).points.map((point) => point.id)).toEqual([POINT_FIXED.id, POINT_TEMPORARY.id]);
  });

  it('gives an empty, complete catalog when there are no open points', async () => {
    const { api } = pagesApi([page(0, [], false)]);

    expect(await listAllDonationPoints(api)).toEqual({ points: [], complete: true });
  });

  it('keeps the oldest X-Data-Age of the pages', async () => {
    const { api } = pagesApi([page(0, [POINT_FIXED], true, { 'X-Data-Age': '4' }), page(1, [POINT_TEMPORARY], false, { 'X-Data-Age': '9' })]);

    expect((await listAllDonationPoints(api)).dataAgeSeconds).toBe(9);
  });

  it('fails as a whole when a later page fails, never returning half a list', async () => {
    const { api } = pagesApi([page(0, [POINT_FIXED], true), Response.json({ type: 'https://yawar.ec/problems/busy-try-again' }, { status: 503 })]);

    await expect(listAllDonationPoints(api)).rejects.toBeInstanceOf(ApiError);
  });

  it('stops at the guard when the service never ends, and says the catalog is not complete', async () => {
    const endless = Array.from({ length: CATALOG_MAX_PAGES + 3 }, (_, index) => page(index, [{ ...POINT_FIXED, id: `a0000000-0000-4000-8000-${String(index).padStart(12, '0')}` }], true));
    const { api, fetchMock } = pagesApi(endless);

    const catalog = await listAllDonationPoints(api);

    expect(fetchMock).toHaveBeenCalledTimes(CATALOG_MAX_PAGES);
    expect(catalog.points).toHaveLength(CATALOG_MAX_PAGES);
    expect(catalog.complete).toBe(false);
  });

  it('passes the abort signal to every request', async () => {
    const { api, fetchMock } = pagesApi([page(0, [POINT_FIXED], true), page(1, [], false)]);
    const controller = new AbortController();

    await listAllDonationPoints(api, controller.signal);

    for (const call of fetchMock.mock.calls) expect(call[1]?.signal).toBeInstanceOf(AbortSignal);
  });
});

describe('pointLabel', () => {
  it('joins the name and the address', () => {
    expect(pointLabel({ name: 'Cruz Roja Quito', address: 'Av. Colón y 10 de Agosto' })).toBe('Cruz Roja Quito · Av. Colón y 10 de Agosto');
  });

  it('is the name alone when there is no address, and trims both', () => {
    expect(pointLabel({ name: ' Cruz Roja ', address: '  ' })).toBe('Cruz Roja');
  });
});

describe('preferredPointChoices', () => {
  const catalog = { points: [POINT_FIXED, POINT_TEMPORARY], complete: true };

  it('offers every open point and says nothing is saved', () => {
    const choices = preferredPointChoices(catalog, null);

    expect(choices.options).toEqual([
      { id: POINT_FIXED.id, label: pointLabel(POINT_FIXED) },
      { id: POINT_TEMPORARY.id, label: pointLabel(POINT_TEMPORARY) },
    ]);
    expect(choices.saved).toBe('none');
    expect(choices.point).toBeUndefined();
  });

  it('finds the saved point among the open ones', () => {
    expect(preferredPointChoices(catalog, POINT_TEMPORARY.id)).toMatchObject({ saved: 'listed', point: POINT_TEMPORARY });
  });

  it('says a saved point is unavailable only when the whole list was read', () => {
    expect(preferredPointChoices(catalog, 'f0000000-0000-4000-8000-0000000000f1')).toMatchObject({ saved: 'unavailable', point: undefined });
    expect(preferredPointChoices({ ...catalog, complete: false }, 'f0000000-0000-4000-8000-0000000000f1').saved).toBe('unknown');
  });

  it('still finds a saved point in a list that is not complete', () => {
    expect(preferredPointChoices({ ...catalog, complete: false }, POINT_FIXED.id).saved).toBe('listed');
  });

  it('has no options for an empty catalog', () => {
    expect(preferredPointChoices({ points: [], complete: true }, null).options).toEqual([]);
  });
});

describe('withPreferredFirst', () => {
  it('moves the preferred point to the front, once', () => {
    expect(withPreferredFirst([POINT_FIXED, POINT_TEMPORARY, POINT_NO_SLOTS], POINT_TEMPORARY).map((point) => point.id)).toEqual([
      POINT_TEMPORARY.id,
      POINT_FIXED.id,
      POINT_NO_SLOTS.id,
    ]);
  });

  it('puts a preferred point the list did not have in front of the rest', () => {
    expect(withPreferredFirst([POINT_FIXED], POINT_TEMPORARY).map((point) => point.id)).toEqual([POINT_TEMPORARY.id, POINT_FIXED.id]);
  });

  it('returns a copy of the list as it is without a preferred point', () => {
    const points = [POINT_FIXED, POINT_TEMPORARY];
    const result = withPreferredFirst(points, undefined);

    expect(result).toEqual(points);
    expect(result).not.toBe(points);
  });
});
