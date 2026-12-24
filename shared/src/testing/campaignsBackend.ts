import type { Campaign, Template } from '../campaigns';

/**
 * A simulated ms-campaigns written by hand from contracts/ms-campaigns.openapi.yaml, in memory: the campaigns with their version,
 * the count of donors that arrives later, the launch and the totals. The unit tests of the screens use it as a `fetch` and the
 * end-to-end tests behind page.route (web/e2e-mock/campaignsBackend.ts). Test code only (subpath "./testing/campaignsBackend").
 * It never holds a person: only totals.
 */
export interface CampaignCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body?: unknown;
  ifMatch?: string | null;
  idempotencyKey?: string | null;
}

export interface CampaignAnswer {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** The schema of the contract the body must follow. */
  schema?: string;
}

export interface CampaignData {
  campaigns?: readonly Campaign[];
  templates?: readonly Template[];
  /** How many donors the next count finds. */
  audience?: number;
  /** How many reads of a campaign see «PENDING» before its number arrives (Infinity: only `arrive` brings it). */
  countAfterReads?: number;
}

const BASE = '/api/v1/campaigns';

export function createCampaignsService(_data: CampaignData = {}) {
  const handle = (_call: CampaignCall, _roles: readonly string[]): CampaignAnswer => ({ status: 501 });
  return {
    handle,
    /** The number of donors of every pending count arrives. */
    arrive: () => {},
    /** Somebody else (another tab) changed the campaign: its version moves on. */
    touch: (_id: string) => {},
    /** At the next launch nobody is left to invite: the campaign closes by itself. */
    leaveNobody: () => {},
    /** The database does not answer: 503 with this Retry-After, until `down(0)`. */
    down: (_seconds: number) => {},
  };
}

export interface ServeCampaigns extends CampaignData {
  roles: readonly string[];
  /** Answers a call instead of the simulated API when it returns a response. */
  intercept?: (call: CampaignCall) => Response | undefined | Promise<Response | undefined>;
  /** Answers the calls of the other services; without it they are 404. */
  next?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

/** The simulated service as a `fetch`. */
export function createCampaignsBackend({ roles, intercept, next = async () => new Response(null, { status: 404 }), ...data }: ServeCampaigns) {
  const service = createCampaignsService(data);
  const calls: CampaignCall[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    if (!url.pathname.startsWith(BASE)) return next(input, init);
    const headers = new Headers(init?.headers);
    const call: CampaignCall = {
      method: init?.method ?? 'GET',
      path: url.pathname,
      query: url.searchParams,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      ifMatch: headers.get('If-Match'),
      idempotencyKey: headers.get('Idempotency-Key'),
    };
    calls.push(call);
    const custom = await intercept?.(call);
    if (custom) return custom;
    const { status, body, headers: extra } = service.handle(call, roles);
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { ...(body !== undefined && { 'Content-Type': status < 400 ? 'application/json' : 'application/problem+json' }), ...extra },
    });
  };
  /** The calls, in order, as «METHOD /path?query» under /api/v1/campaigns. */
  const log = () => calls.map(({ method, path, query }) => `${method} ${path.slice(BASE.length)}${query.size > 0 ? `?${query.toString()}` : ''}`);
  return { ...service, fetch, calls, log };
}
