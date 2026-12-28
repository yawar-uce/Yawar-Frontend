import type { ApiClient, ApiResponse } from './api';
import { isIdempotencyKey } from './idempotencyKey';
import type { Page } from './traceability';

/**
 * The campaigns (ms-campaigns): a shortage of one blood type becomes invitations to the donors who can help. Typed exactly as
 * contracts/ms-campaigns.openapi.yaml says (campaigns.contract.test.ts keeps both equal). No answer holds a donor: only totals.
 * Staff code: import it from `@yawar/shared/campaigns`.
 */
export const CAMPAIGN_STATUSES = ['DRAFT', 'READY', 'ACTIVE', 'CLOSED', 'CANCELLED'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const CAMPAIGN_ORIGINS = ['MANUAL', 'STOCK_ALERT', 'SHORTAGE_FORECAST'] as const;
export type CampaignOrigin = (typeof CAMPAIGN_ORIGINS)[number];

export const AUDIENCE_STATUSES = ['PENDING', 'COUNTED'] as const;
export type AudienceStatus = (typeof AUDIENCE_STATUSES)[number];

export const CLOSE_REASONS = ['MANUAL', 'EXPIRED', 'NO_RECIPIENTS'] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];

/** The blood type a campaign asks for. Never the blood type of a person. */
export const CAMPAIGN_BLOOD_TYPES = ['O_NEG', 'O_POS', 'A_NEG', 'A_POS', 'B_NEG', 'B_POS', 'AB_NEG', 'AB_POS'] as const;
export type CampaignBloodType = (typeof CAMPAIGN_BLOOD_TYPES)[number];

/** How many donors could be invited, as of `countedAt`. Never who. */
export interface Audience {
  status: AudienceStatus;
  /** Null while PENDING and no number is known yet, and null when `masked`. */
  total?: number | null;
  /** The number is between 1 and 4 and the service does not give it to this caller: «menos de 5». */
  masked?: boolean;
  countedAt?: string | null;
}

/** One campaign (schema Campaign). */
export interface Campaign {
  id: string;
  status: CampaignStatus;
  /** New values may be added by the service. */
  origin: CampaignOrigin;
  /** Born from fictitious data of ms-analytics. */
  demo: boolean;
  bloodType: CampaignBloodType;
  /** Donation point of ms-appointments; null means every point. */
  pointId?: string | null;
  templateId: string;
  templateVersion: number;
  /** Days it stays open after its launch; then it closes by itself. */
  durationDays: number;
  /** Only with `origin` SHORTAGE_FORECAST: the Monday (local date of Ecuador) of the week the shortage is expected in. */
  forecastWeek?: string | null;
  audience: Audience;
  createdAt: string;
  launchedAt?: string | null;
  /** When an ACTIVE campaign closes by itself; null before the launch. */
  closesAt?: string | null;
  closedAt?: string | null;
  /** Why it is CLOSED; null in any other status. New values may be added by the service. */
  closeReason?: CloseReason | null;
  cancelledAt?: string | null;
  /** The ETag is `"<version>"`. */
  version: number;
}

/** What staff chooses (schemas CreateCampaign and UpdateCampaign): never a free text. */
export interface CampaignDraft {
  bloodType: CampaignBloodType;
  /** Null: every point. */
  pointId?: string | null;
  templateId: string;
  /** Absent: 14 on a create, no change on an update. */
  durationDays?: number;
}

/** A fixed text: `subject` and `body` are exactly what the donor receives. */
export interface Template {
  id: string;
  version: number;
  name: string;
  subject: string;
  body: string;
}

/** A number of people. `masked`: it is between 1 and 4 and is not given. */
export interface Total {
  value: number | null;
  masked: boolean;
}

/** Totals of one campaign (schema CampaignResults): `recipients` = `pending` + `invited` + `notSent`. */
export interface CampaignResults {
  campaignId: string;
  status: CampaignStatus;
  recipients: Total;
  pending: Total;
  invited: Total;
  notSent: Total;
  appointments: Total;
  donations: Total;
  updatedAt: string;
}

/** The days a campaign may stay open after its launch. */
export const CAMPAIGN_DAYS_MIN = 1;
export const CAMPAIGN_DAYS_MAX = 60;
export const CAMPAIGN_DAYS_DEFAULT = 14;

export const CAMPAIGN_PAGE_SIZE = 20;
export const CAMPAIGN_PAGE_SIZE_MAX = 50;
export const CAMPAIGN_PAGE_MAX = 10_000;

export interface CampaignFilters {
  status?: CampaignStatus;
  bloodType?: CampaignBloodType;
  /** Only the campaigns of this point; the ones for every point are not included. */
  pointId?: string;
  page?: number;
  size?: number;
}

/** A campaign as it was read: its ETag goes in If-Match. */
export type CampaignRead = Pick<ApiResponse<Campaign>, 'data'> & { etag?: string };

const BASE = '/api/v1/campaigns';

const one = (id: string, rest = ''): `/${string}` => {
  if (id === '') throw new RangeError('A campaign is required');
  return `${BASE}/${encodeURIComponent(id)}${rest}`;
};

/** The ETag of a read, or the one its version makes when the browser hides the header (the contract says both are the same). */
const ifMatch = ({ etag, data }: CampaignRead) => ({ 'If-Match': etag ?? `"${data.version}"` });

/** Only the members of the contract: whatever else the caller holds never travels. `pointId` null says «every point». */
const bodyOf = ({ bloodType, pointId, templateId, durationDays }: CampaignDraft) => ({ bloodType, pointId: pointId ?? null, templateId, ...(durationDays !== undefined && { durationDays }) });

/** Campaigns, the newest first. The filters combine with AND; an empty one is not sent. */
export function listCampaigns(api: ApiClient, { page = 0, size = CAMPAIGN_PAGE_SIZE, ...filters }: CampaignFilters = {}, signal?: AbortSignal): Promise<ApiResponse<Page<Campaign>>> {
  if (!Number.isInteger(page) || page < 0 || page > CAMPAIGN_PAGE_MAX) throw new RangeError(`The page must be an integer from 0 to ${CAMPAIGN_PAGE_MAX}`);
  if (!Number.isInteger(size) || size < 1 || size > CAMPAIGN_PAGE_SIZE_MAX) throw new RangeError(`The size must be an integer from 1 to ${CAMPAIGN_PAGE_SIZE_MAX}`);
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries({ ...filters, page, size })) if (value !== undefined && value !== '') query.set(name, String(value));
  return api.request(`${BASE}?${query.toString()}`, { signal });
}

/** One campaign, with its ETag. 404 `campaign-not-found`. */
export function getCampaign(api: ApiClient, id: string, signal?: AbortSignal): Promise<ApiResponse<Campaign>> {
  return api.request(one(id), { signal });
}

/** The fixed texts of the invitations, the current version of each. */
export function listTemplates(api: ApiClient, signal?: AbortSignal): Promise<ApiResponse<{ items: Template[] }>> {
  return api.request(`${BASE}/templates`, { signal });
}

/** What a campaign achieved: totals only. */
export function getCampaignResults(api: ApiClient, id: string, signal?: AbortSignal): Promise<ApiResponse<CampaignResults>> {
  return api.request(one(id, '/results'), { signal });
}

/** Creates a campaign by hand (DRAFT). `key`: one per intent, the same on every retry of it. */
export function createCampaign(api: ApiClient, draft: CampaignDraft, key: string): Promise<ApiResponse<Campaign>> {
  if (!isIdempotencyKey(key)) throw new RangeError('The Idempotency-Key is not valid');
  return api.request(BASE, { method: 'POST', body: bodyOf(draft), headers: { 'Idempotency-Key': key } });
}

/** Changes a campaign that was not launched. `read` is the answer being changed (412 `stale-campaign` when it is old). */
export function updateCampaign(api: ApiClient, draft: CampaignDraft, read: CampaignRead): Promise<ApiResponse<Campaign>> {
  return api.request(one(read.data.id), { method: 'PUT', body: bodyOf(draft), headers: ifMatch(read) });
}

/** Asks again how many donors could be invited (202): the number arrives later, read the campaign again. */
export function countAudience(api: ApiClient, id: string): Promise<ApiResponse<Campaign>> {
  return api.request(one(id, '/audience'), { method: 'POST' });
}

const write = (action: 'launch' | 'cancel' | 'close') => (api: ApiClient, read: CampaignRead): Promise<ApiResponse<Campaign>> =>
  api.request(one(read.data.id, `/${action}`), { method: 'POST', headers: ifMatch(read) });

/** READY → ACTIVE (202): the invitations go out in the background. A second launch over the same read answers 412. */
export const launchCampaign = write('launch');
/** From DRAFT, READY or ACTIVE: the invitations that have not gone out are stopped. */
export const cancelCampaign = write('cancel');
/** ACTIVE → CLOSED with `closeReason` MANUAL. */
export const closeCampaign = write('close');
