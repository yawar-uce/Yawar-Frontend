import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createApiClient, type Role } from '@yawar/shared';
import { POINT_FIXED, POINT_NO_SLOTS, POINT_SECOND_PAGE, POINT_TEMPORARY, POINTS_PAGE_FIRST, POINTS_PAGE_LAST, POINTS_PAGE_ONLY } from '@yawar/shared/testing';
import { DONOR_NO_POINT, POINT_GONE_ID } from '@yawar/shared/testing/donors';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context';
import { AuthContext, type AuthContextValue } from '../auth/context';
import { DonorPoints } from './DonorPoints';

// The preferred donation point first in «Puntos de donación» (YAW-248): marked with text and an icon, found by its id when it is
// not on the pages loaded, and never a reason for the list to fail.

const MARK = 'Tu punto preferido';
const withPreferred = (id: string | null) => ({ ...DONOR_NO_POINT, preferredPointId: id });

interface Gateway {
  pages?: (page: number) => Response;
  profile?: () => Response;
  /** GET /donation-points/{id}. */
  one?: (id: string) => Response;
  roles?: Role[];
}

function renderPoints({ pages, profile, one, roles = ['donor'] }: Gateway = {}) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/v1/donors/me') return (profile ?? (() => Response.json(withPreferred(null))))();
    const id = /^\/api\/v1\/donation-points\/([^/]+)$/.exec(url.pathname)?.[1];
    if (id !== undefined) return (one ?? (() => new Response(null, { status: 404 })))(decodeURIComponent(id));
    return (pages ?? (() => Response.json(POINTS_PAGE_ONLY)))(Number(url.searchParams.get('page')));
  });
  const api = createApiClient({ baseUrl: 'http://gateway', getToken: async () => 'jwt', fetch: fetchMock });
  const auth: AuthContextValue = {
    state: { status: 'authenticated', session: { name: 'Ana Torres', roles } },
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
          <MemoryRouter>
            <DonorPoints />
          </MemoryRouter>
        </ApiContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { fetchMock };
}

const names = () => screen.getAllByRole('article').map((article) => within(article).getByRole('heading', { level: 2 }).textContent);
const urls = (fetchMock: ReturnType<typeof renderPoints>['fetchMock']) => fetchMock.mock.calls.map(([input]) => new URL(String(input)).pathname + new URL(String(input)).search);

afterEach(cleanup);

describe('the preferred point in the list of points', () => {
  it('lists the preferred point first, marked with text and an icon, and the others in their order', async () => {
    renderPoints({ profile: () => Response.json(withPreferred(POINT_TEMPORARY.id)) });

    await screen.findByText(MARK);

    expect(names()).toEqual([POINT_TEMPORARY.name, POINT_FIXED.name, POINT_NO_SLOTS.name]);
    const marked = screen.getByRole('article', { name: POINT_TEMPORARY.name });
    expect(within(marked).getByText(MARK)).toBeDefined();
    expect(marked.querySelector('.point__preferred svg[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getAllByText(MARK)).toHaveLength(1);
  });

  it('keeps the order when the preferred point is already first, and marks only it', async () => {
    renderPoints({ profile: () => Response.json(withPreferred(POINT_FIXED.id)) });

    await screen.findByText(MARK);

    expect(names()).toEqual([POINT_FIXED.name, POINT_TEMPORARY.name, POINT_NO_SLOTS.name]);
    expect(within(screen.getByRole('article', { name: POINT_TEMPORARY.name })).queryByText(MARK)).toBeNull();
  });

  it('does not read the point by its id when it is on the loaded pages', async () => {
    const { fetchMock } = renderPoints({ profile: () => Response.json(withPreferred(POINT_NO_SLOTS.id)) });
    await screen.findByText(MARK);

    expect(urls(fetchMock).filter((url) => url.includes(`/donation-points/${POINT_NO_SLOTS.id}`))).toEqual([]);
  });

  it('reads a point that is not on the loaded pages by its id and shows it first, once, also after «Cargar más»', async () => {
    const { fetchMock } = renderPoints({
      pages: (page) => Response.json(page === 0 ? POINTS_PAGE_FIRST : POINTS_PAGE_LAST),
      profile: () => Response.json(withPreferred(POINT_SECOND_PAGE.id)),
      one: (id) => (id === POINT_SECOND_PAGE.id ? Response.json(POINT_SECOND_PAGE, { headers: { ETag: '"0"' } }) : new Response(null, { status: 404 })),
    });

    await screen.findByText(MARK);
    expect(names()).toEqual([POINT_SECOND_PAGE.name, POINT_FIXED.name, POINT_TEMPORARY.name, POINT_NO_SLOTS.name]);

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull());
    expect(names()).toEqual([POINT_SECOND_PAGE.name, POINT_FIXED.name, POINT_TEMPORARY.name, POINT_NO_SLOTS.name]);
    expect(screen.getAllByText(MARK)).toHaveLength(1);
    // Nothing new was on screen: the focus goes to the message, not to the point that was already first.
    expect(urls(fetchMock).filter((url) => url.includes(`/donation-points/${POINT_SECOND_PAGE.id}`))).toHaveLength(1);
  });

  it('moves the focus to the first point that was not on screen after «Cargar más», the preferred one aside', async () => {
    renderPoints({
      pages: (page) => Response.json(page === 0 ? POINTS_PAGE_FIRST : POINTS_PAGE_LAST),
      profile: () => Response.json(withPreferred(POINT_FIXED.id)),
    });
    await screen.findByText(MARK);

    fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }));

    await waitFor(() => expect(document.activeElement).toBe(within(screen.getByRole('article', { name: POINT_SECOND_PAGE.name })).getByRole('heading', { level: 2 })));
  });

  it('shows no mark and no error for a point that is closed (404 on its id) or not listed', async () => {
    renderPoints({ profile: () => Response.json(withPreferred(POINT_GONE_ID)) });

    await screen.findByRole('article', { name: POINT_FIXED.name });
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(3));

    expect(screen.queryByText(MARK)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(names()).toEqual([POINT_FIXED.name, POINT_TEMPORARY.name, POINT_NO_SLOTS.name]);
  });

  it.each([
    ['the profile fails', { profile: () => new Response(null, { status: 503 }) }],
    ['the profile answers 410', { profile: () => new Response(null, { status: 410 }) }],
    ['the read of the preferred point fails', { profile: () => Response.json(withPreferred(POINT_SECOND_PAGE.id)), one: () => new Response(null, { status: 500 }) }],
  ] satisfies Array<[string, Gateway]>)('lists the points as usual, with no mark and no alert, when %s', async (_label, gateway) => {
    renderPoints({ ...gateway, pages: (page) => Response.json(page === 0 ? POINTS_PAGE_FIRST : POINTS_PAGE_LAST) });

    await screen.findByRole('article', { name: POINT_FIXED.name });

    await waitFor(() => expect(screen.queryByText(MARK)).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(names()).toEqual([POINT_FIXED.name, POINT_TEMPORARY.name, POINT_NO_SLOTS.name]);
  });

  it('has no mark and asks for nothing more when the donor has no preference', async () => {
    const { fetchMock } = renderPoints();

    await screen.findByRole('article', { name: POINT_FIXED.name });

    expect(screen.queryByText(MARK)).toBeNull();
    expect(urls(fetchMock).filter((url) => /donation-points\/[^?]/.test(url))).toEqual([]);
  });

  it('does not read the profile for staff: a recruiter has none, and sees no mark', async () => {
    const { fetchMock } = renderPoints({ roles: ['recruitment'] });

    await screen.findByRole('article', { name: POINT_FIXED.name });

    expect(urls(fetchMock).some((url) => url.includes('/donors/me'))).toBe(false);
    expect(screen.queryByText(MARK)).toBeNull();
  });

  it('puts the mark inside the card and adds no live region', async () => {
    renderPoints({ profile: () => Response.json(withPreferred(POINT_FIXED.id)) });
    await screen.findByText(MARK);

    const marked = screen.getByRole('article', { name: POINT_FIXED.name });
    expect(marked.querySelector('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    // The page still has the one empty status region of its notices, and the mark is not in it.
    expect(screen.getByText(MARK).closest('[role="status"]')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
