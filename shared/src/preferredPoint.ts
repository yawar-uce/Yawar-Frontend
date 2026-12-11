import type { ApiClient } from './api';
import { listDonationPoints, type PointResponse } from './points';

/**
 * The preferred donation point of a donor (RF-09, HU-04, YAW-248). The profile holds only the id (`preferredPointId`), and the
 * API lists open points only, so the choices come from reading every page of `GET /donation-points` and the name of a point
 * that is not there any more cannot be known. A subpath of its own (`@yawar/shared/preferredPoint`) keeps it out of the entry
 * chunk of the web app.
 */

/** The largest page the API serves. */
export const CATALOG_PAGE_SIZE = 50;
/** A guard against a service that never says "no more pages": 20 pages of 50 are 1000 points. */
export const CATALOG_MAX_PAGES = 20;

/** Every open point, in the order of the API (by name). */
export interface PointCatalog {
  points: PointResponse[];
  /** False when the guard stopped the reading before the last page: a point missing from `points` may still exist. */
  complete: boolean;
  /** The oldest `X-Data-Age` of the pages, when any of them came from the gateway's cache. */
  dataAgeSeconds?: number;
}

/** Reads every page of the open points. A failed page fails the whole read: half a list would hide points without saying so. */
export async function listAllDonationPoints(api: ApiClient, signal?: AbortSignal): Promise<PointCatalog> {
  const seen = new Set<string>();
  const points: PointResponse[] = [];
  let age: number | undefined;
  let complete = false;

  for (let page = 0; page < CATALOG_MAX_PAGES; page += 1) {
    const response = await listDonationPoints(api, { page, size: CATALOG_PAGE_SIZE }, signal);
    for (const point of response.data.items) {
      if (seen.has(point.id)) continue;
      seen.add(point.id);
      points.push(point);
    }
    if (response.dataAgeSeconds !== undefined && Number.isFinite(response.dataAgeSeconds)) age = Math.max(age ?? 0, response.dataAgeSeconds);
    if (!response.data.hasNext) {
      complete = true;
      break;
    }
  }
  return age === undefined ? { points, complete } : { points, complete, dataAgeSeconds: age };
}

/** What a point is called where there is room for one line: the name, and the address that tells two of the same name apart. */
export function pointLabel(point: Pick<PointResponse, 'name' | 'address'>): string {
  const name = point.name.trim();
  const address = point.address.trim();
  return address === '' ? name : `${name} · ${address}`;
}

/**
 * Where the saved preference stands against the open points:
 * - `none`: nothing saved;
 * - `listed`: the saved point is open;
 * - `unavailable`: the list was read to the end and the saved point is not in it (closed, or a drive that ended);
 * - `unknown`: it is not in what was read, but the reading stopped early, so nothing can be said.
 */
export type SavedPointState = 'none' | 'listed' | 'unavailable' | 'unknown';

export interface PointChoices {
  /** The open points as choices, in the order given. */
  options: { id: string; label: string }[];
  saved: SavedPointState;
  /** The saved point when it is open. */
  point: PointResponse | undefined;
}

/** The options of the selector and the state of the saved id. */
export function preferredPointChoices(catalog: PointCatalog, savedId: string | null): PointChoices {
  const options = catalog.points.map((point) => ({ id: point.id, label: pointLabel(point) }));
  if (savedId === null) return { options, saved: 'none', point: undefined };
  const point = catalog.points.find((candidate) => candidate.id === savedId);
  if (point) return { options, saved: 'listed', point };
  return { options, saved: catalog.complete ? 'unavailable' : 'unknown', point: undefined };
}

/** The points with the preferred one first (and only once); the others keep their order. */
export function withPreferredFirst(points: readonly PointResponse[], preferred: PointResponse | undefined): PointResponse[] {
  if (preferred === undefined) return [...points];
  return [preferred, ...points.filter((point) => point.id !== preferred.id)];
}
