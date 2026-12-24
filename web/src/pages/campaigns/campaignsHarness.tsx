import type { Role } from '@yawar/shared';
import { POINT_FIXED, POINT_SECOND_PAGE } from '@yawar/shared/testing';
import { createCampaignsBackend, type ServeCampaigns } from '@yawar/shared/testing/campaignsBackend';
import { gateway } from '@yawar/shared/testing/inventoryBackend';
import type { ReactNode } from 'react';
import { renderScreens } from '../inventory/inventoryHarness';

/**
 * Test harness of the campaign screens: the simulated ms-campaigns as the `fetch` of the real client, with the catalog of
 * donation points of ms-appointments behind it (two points; a third one of the fixtures is not listed any more). Imported by
 * *.test.tsx files only.
 */
export interface ServeScreens extends Partial<ServeCampaigns> {
  /** The catalog of points does not answer. */
  pointsDown?: boolean;
}

export function openCampaigns(routes: ReadonlyArray<{ path: string; element: ReactNode }>, entry: string, role: Role, { pointsDown = false, ...serve }: ServeScreens = {}) {
  /** The reads of the catalog of points, as «/path?query». */
  const pointReads: string[] = [];
  const backend = createCampaignsBackend({
    roles: [role],
    next: async (input) => {
      const url = new URL(String(input));
      if (url.pathname !== '/api/v1/donation-points') return new Response(null, { status: 404 });
      pointReads.push(url.pathname + url.search);
      return pointsDown ? gateway(503) : Response.json({ page: 0, size: 50, hasNext: false, items: [POINT_FIXED, POINT_SECOND_PAGE] });
    },
    ...serve,
  });
  return { ...backend, pointReads, ...renderScreens(routes, entry, backend.fetch, [role]) };
}
