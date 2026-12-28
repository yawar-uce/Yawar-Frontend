import {
  CAMPAIGN_BLOOD_TYPES, CAMPAIGN_DAYS_DEFAULT, CAMPAIGN_DAYS_MAX, CAMPAIGN_DAYS_MIN, CAMPAIGN_PAGE_MAX, CAMPAIGN_PAGE_SIZE, CAMPAIGN_PAGE_SIZE_MAX, CAMPAIGN_STATUSES,
  type Campaign, type CampaignDraft, type CampaignStatus, type Template, type Total,
} from '../campaigns';
import { CAMPAIGN_READ_ROLES, CAMPAIGN_WRITE_ROLES } from '../campaignsAccess';
import { isIdempotencyKey } from '../idempotencyKey';
import { CAMPAIGN_ACTIVE, CAMPAIGN_CLOSED_EXPIRED, CAMPAIGN_CLOSED_MANUAL, CAMPAIGN_PROBLEMS as PROBLEMS, CAMPAIGN_RESULTS, CAMPAIGNS, CAMPAIGNS_NOW, TEMPLATES, type CampaignProblem } from './campaignsFixtures';
import { tracePageOf } from './traceabilityFixtures';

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
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const DAY = 86_400_000;
const OPEN: readonly CampaignStatus[] = ['DRAFT', 'READY', 'ACTIVE'];
const PENDING: Campaign['audience'] = { status: 'PENDING', total: null, masked: false, countedAt: null };
/** Who reads the donors in the ledger of ms-traceability: the service gives them no number of people between 1 and 4. */
const LEDGER_ROLES: readonly string[] = ['administrator', 'auditor'];
const small = (people: unknown): boolean => typeof people === 'number' && people >= 1 && people <= 4;
/** A campaign as that caller gets it: the stored one keeps its number. */
const shownTo = (exact: boolean, campaign: Campaign): Campaign =>
  !exact && small(campaign.audience.total) ? { ...campaign, audience: { ...campaign.audience, total: null, masked: true } } : campaign;

type Totals = Record<'recipients' | 'pending' | 'invited' | 'notSent' | 'appointments' | 'donations', number> & { updatedAt: string };
const totals = (recipients: number, pending: number, invited: number, notSent: number, appointments: number, donations: number, updatedAt: string): Totals => ({
  recipients, pending, invited, notSent, appointments, donations, updatedAt,
});
/** What the campaigns of the fixtures achieved, in exact numbers. */
const ACHIEVED: ReadonlyArray<[string, Totals]> = [
  [CAMPAIGN_ACTIVE.id, totals(86, 20, 64, 2, 12, 3, CAMPAIGN_RESULTS.updatedAt)],
  [CAMPAIGN_CLOSED_EXPIRED.id, totals(57, 0, 55, 2, 14, 9, '2026-12-17T15:00:05Z')],
  [CAMPAIGN_CLOSED_MANUAL.id, totals(31, 0, 28, 3, 9, 2, '2026-12-10T12:00:00Z')],
];

const refused = (body: CampaignProblem, headers?: Record<string, string>): CampaignAnswer => ({ status: body.status, body, schema: 'Problem', ...(headers && { headers }) });
const invalid = (...fields: string[]) => refused({ ...PROBLEMS.invalidRequest, fields });
const transition = (from: CampaignStatus, to: CampaignStatus, instance: string) =>
  refused({ ...PROBLEMS.transition, detail: `La campaña no puede pasar de ${from} a ${to}.`, instance, from, to });
const instant = (at: number) => new Date(at).toISOString().replace('.000', '');

export function createCampaignsService({ campaigns = CAMPAIGNS, templates = TEMPLATES, audience = 42, countAfterReads = 1 }: CampaignData = {}) {
  let list: Campaign[] = campaigns.map((campaign) => ({ ...campaign }));
  /** The reads of a campaign that already saw its count pending. */
  const waited = new Map<string, number>();
  const keys = new Map<string, { content: string; campaign: Campaign }>();
  const achieved = new Map(ACHIEVED);
  /** Launched when nobody was left: they close at the next read. */
  const empty = new Set<string>();
  let nobody = false;
  let retryAfter = 0;
  let created = 0;

  const find = (id: string) => list.find((campaign) => campaign.id === id);
  const save = (campaign: Campaign, change: Partial<Campaign>): Campaign => {
    const next = { ...campaign, ...change, version: campaign.version + 1 };
    list = list.map((each) => (each.id === next.id ? next : each));
    return next;
  };
  const one = (campaign: Campaign, status = 200): CampaignAnswer => ({ status, body: campaign, headers: { ETag: `"${campaign.version}"` }, schema: 'Campaign' });
  const counting = ({ status, audience: { status: count } }: Campaign) => status === 'DRAFT' && count === 'PENDING';
  const count = (campaign: Campaign) => {
    waited.delete(campaign.id);
    return save(campaign, { status: 'READY', audience: { status: 'COUNTED', total: audience, masked: false, countedAt: CAMPAIGNS_NOW } });
  };
  const ask = (campaign: Campaign, change: Partial<Campaign> = {}) => {
    waited.delete(campaign.id);
    return save(campaign, { ...change, status: 'DRAFT', audience: PENDING });
  };
  /** What time did to a campaign since the last read: its number arrived, or it closed by itself. */
  const settled = (campaign: Campaign): Campaign => {
    if (campaign.status === 'ACTIVE' && empty.delete(campaign.id)) {
      achieved.set(campaign.id, totals(0, 0, 0, 0, 0, 0, CAMPAIGNS_NOW));
      return save(campaign, { status: 'CLOSED', closeReason: 'NO_RECIPIENTS', closedAt: CAMPAIGNS_NOW });
    }
    if (!counting(campaign)) return campaign;
    const seen = waited.get(campaign.id) ?? 0;
    if (seen >= countAfterReads) return count(campaign);
    waited.set(campaign.id, seen + 1);
    return campaign;
  };

  /** The names of the members of a draft that are not of the contract. */
  const wrongFields = (body: unknown): string[] => {
    const { bloodType, pointId, templateId, durationDays } = (body ?? {}) as Record<string, unknown>;
    return [
      !CAMPAIGN_BLOOD_TYPES.includes(bloodType as never) && 'bloodType',
      pointId !== undefined && pointId !== null && !(typeof pointId === 'string' && UUID.test(pointId)) && 'pointId',
      !templates.some(({ id }) => id === templateId) && 'templateId',
      durationDays !== undefined && !(Number.isInteger(durationDays) && (durationDays as number) >= CAMPAIGN_DAYS_MIN && (durationDays as number) <= CAMPAIGN_DAYS_MAX) && 'durationDays',
    ].filter((field) => field !== false);
  };
  const draftOf = (body: unknown) => {
    const { bloodType, pointId, templateId, durationDays } = body as CampaignDraft;
    return { bloodType, pointId: pointId ?? null, templateId, templateVersion: templates.find(({ id }) => id === templateId)!.version, ...(durationDays !== undefined && { durationDays }) };
  };
  const openLike = ({ bloodType, pointId }: Pick<Campaign, 'bloodType' | 'pointId'>, but?: string) =>
    list.find((each) => each.id !== but && OPEN.includes(each.status) && each.bloodType === bloodType && (each.pointId ?? null) === pointId);
  const alreadyOpen = (campaignId: string) => refused({ ...PROBLEMS.alreadyOpen, campaignId });

  const create = ({ body, idempotencyKey }: CampaignCall): CampaignAnswer => {
    if (!idempotencyKey) return refused(PROBLEMS.keyRequired);
    if (!isIdempotencyKey(idempotencyKey)) return refused(PROBLEMS.keyInvalid);
    const wrong = wrongFields(body);
    if (wrong.length > 0) return invalid(...wrong);
    const content = JSON.stringify(body);
    const stored = keys.get(idempotencyKey);
    const answer = (campaign: Campaign) => ({ ...one(campaign, 201), headers: { ETag: `"${campaign.version}"`, Location: `${BASE}/${campaign.id}` } });
    if (stored) return stored.content === content ? answer(stored.campaign) : refused(PROBLEMS.keyReused);
    const draft = draftOf(body);
    const like = openLike(draft);
    if (like) return alreadyOpen(like.id);
    created += 1;
    const campaign: Campaign = {
      id: `c1000000-0000-4000-8000-${String(100 + created).padStart(12, '0')}`,
      status: 'DRAFT', origin: 'MANUAL', demo: false, durationDays: CAMPAIGN_DAYS_DEFAULT, ...draft, forecastWeek: null, audience: PENDING, createdAt: CAMPAIGNS_NOW,
      launchedAt: null, closesAt: null, closedAt: null, closeReason: null, cancelledAt: null, version: 1,
    };
    list = [campaign, ...list];
    keys.set(idempotencyKey, { content, campaign });
    return answer(campaign);
  };

  /** A write of one campaign that needs If-Match. */
  const guarded = (campaign: Campaign, { ifMatch }: CampaignCall): CampaignAnswer | undefined => {
    if (!ifMatch) return refused(PROBLEMS.ifMatch);
    return ifMatch === `"${campaign.version}"` ? undefined : refused(PROBLEMS.stale);
  };

  const change = (campaign: Campaign, call: CampaignCall): CampaignAnswer => {
    if (campaign.status !== 'DRAFT' && campaign.status !== 'READY') return transition(campaign.status, 'DRAFT', call.path);
    const wrong = wrongFields(call.body);
    if (wrong.length > 0) return invalid(...wrong);
    const draft = draftOf(call.body);
    const like = openLike(draft, campaign.id);
    if (like) return alreadyOpen(like.id);
    // Another blood type or point is another audience: the number is asked again.
    const sameAudience = draft.bloodType === campaign.bloodType && draft.pointId === (campaign.pointId ?? null);
    return one(sameAudience ? save(campaign, draft) : ask(campaign, draft));
  };

  const act = (campaign: Campaign, action: string, call: CampaignCall): CampaignAnswer => {
    const { status } = campaign;
    switch (action) {
      case 'audience':
        if (status !== 'DRAFT' && status !== 'READY') return transition(status, 'DRAFT', call.path);
        // Asking while a count is pending changes nothing.
        return one(counting(campaign) ? campaign : ask(campaign), 202);
      case 'launch': {
        if (status !== 'READY') return transition(status, 'ACTIVE', call.path);
        const total = campaign.audience.total ?? 0;
        if (total === 0) return refused(PROBLEMS.withoutRecipients);
        if (nobody) empty.add(campaign.id);
        achieved.set(campaign.id, totals(total, total, 0, 0, 0, 0, CAMPAIGNS_NOW));
        return one(save(campaign, { status: 'ACTIVE', launchedAt: CAMPAIGNS_NOW, closesAt: instant(Date.parse(CAMPAIGNS_NOW) + campaign.durationDays * DAY) }), 202);
      }
      case 'cancel':
        if (!OPEN.includes(status)) return transition(status, 'CANCELLED', call.path);
        return one(save(campaign, { status: 'CANCELLED', cancelledAt: CAMPAIGNS_NOW }));
      case 'close':
        if (status !== 'ACTIVE') return transition(status, 'CLOSED', call.path);
        return one(save(campaign, { status: 'CLOSED', closeReason: 'MANUAL', closedAt: CAMPAIGNS_NOW }));
      default:
        return { status: 403 };
    }
  };

  const results = ({ id, status, createdAt }: Campaign, exact: boolean): CampaignAnswer => {
    // Nothing went out yet: zeros, as of the day the campaign was created.
    const { updatedAt, ...numbers } = achieved.get(id) ?? totals(0, 0, 0, 0, 0, 0, createdAt);
    // A total between 1 and 4 could point at one person: who reads the ledger does not get it.
    const total = (value: number): Total => (!exact && small(value) ? { value: null, masked: true } : { value, masked: false });
    const body = { campaignId: id, status, ...Object.fromEntries(Object.entries(numbers).map(([name, value]) => [name, total(value)])), updatedAt };
    return { status: 200, body, schema: 'CampaignResults' };
  };

  const search = (query: URLSearchParams): CampaignAnswer => {
    const [page, size] = [Number(query.get('page') ?? 0), Number(query.get('size') ?? CAMPAIGN_PAGE_SIZE)];
    const [status, bloodType, pointId] = [query.get('status'), query.get('bloodType'), query.get('pointId')];
    const wrong = [
      !(Number.isInteger(page) && page >= 0 && page <= CAMPAIGN_PAGE_MAX) && 'page',
      !(Number.isInteger(size) && size >= 1 && size <= CAMPAIGN_PAGE_SIZE_MAX) && 'size',
      status !== null && !CAMPAIGN_STATUSES.includes(status as never) && 'status',
      bloodType !== null && !CAMPAIGN_BLOOD_TYPES.includes(bloodType as never) && 'bloodType',
      pointId !== null && !UUID.test(pointId) && 'pointId',
    ].filter((field) => field !== false);
    if (wrong.length > 0) return invalid(...wrong);
    const found = list
      .filter((each) => each.status === (status ?? each.status) && each.bloodType === (bloodType ?? each.bloodType) && (pointId === null || each.pointId === pointId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { status: 200, body: tracePageOf(found, page, size), schema: 'CampaignPage' };
  };

  /** What the service answers, as that caller gets it: the strictest of the roles decides what is masked. */
  const handle = (call: CampaignCall, roles: readonly string[]): CampaignAnswer => {
    const exact = !roles.some((role) => LEDGER_ROLES.includes(role));
    const answer = answerTo(call, roles, exact);
    if (answer.schema === 'Campaign') return { ...answer, body: shownTo(exact, answer.body as Campaign) };
    if (answer.schema !== 'CampaignPage') return answer;
    const page = answer.body as { items: Campaign[] };
    return { ...answer, body: { ...page, items: page.items.map((campaign) => shownTo(exact, campaign)) } };
  };

  const answerTo = (call: CampaignCall, roles: readonly string[], exact: boolean): CampaignAnswer => {
    const { method, path, query } = call;
    const has = (allowed: readonly string[]) => roles.some((role) => allowed.includes(role));
    const manages = has(CAMPAIGN_WRITE_ROLES);
    // The roles are checked at the API Gateway, before the service.
    if (!(method === 'GET' ? has(CAMPAIGN_READ_ROLES) : manages)) return { status: 403 };
    if (retryAfter > 0) return refused(PROBLEMS.unavailable, { 'Retry-After': String(retryAfter) });

    const [, id, action, more] = path.slice(BASE.length).split('/');
    if (more !== undefined) return { status: 403 };
    if (id === undefined) return method === 'GET' ? search(query) : method === 'POST' ? create(call) : { status: 403 };
    if (id === 'templates' && action === undefined) return method === 'GET' ? { status: 200, body: { items: templates }, schema: 'TemplateList' } : { status: 403 };
    if (!UUID.test(id)) return invalid('id');
    const campaign = find(id);
    if (!campaign) return refused({ ...PROBLEMS.notFound, instance: path });

    if (method === 'GET') return action === undefined ? one(settled(campaign)) : action === 'results' ? results(campaign, exact) : { status: 403 };
    if (action === 'audience' && method === 'POST') return act(campaign, action, call);
    if (!(method === 'PUT' && action === undefined) && !(method === 'POST' && ['launch', 'cancel', 'close'].includes(action ?? ''))) return { status: 403 };
    return guarded(campaign, call) ?? (action === undefined ? change(campaign, call) : act(campaign, action, call));
  };

  return {
    handle,
    /** The number of donors of every pending count arrives. */
    arrive: () => list.filter(counting).forEach(count),
    /** Somebody else (another tab) changed the campaign: its version moves on. */
    touch: (id: string) => {
      const campaign = find(id);
      if (campaign) save(campaign, {});
    },
    /** At the next launch nobody is left to invite: the campaign closes by itself. */
    leaveNobody: () => {
      nobody = true;
    },
    /** The database does not answer: 503 with this Retry-After, until `down(0)`. */
    down: (seconds: number) => {
      retryAfter = seconds;
    },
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
