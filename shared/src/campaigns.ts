import type { ApiClient, ApiResponse } from './api';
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
  /** Null while PENDING and no number is known yet. */
  total?: number | null;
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

const nothing = <Data>(): Promise<ApiResponse<Data>> => Promise.resolve({ status: 0, data: undefined as Data });

export function listCampaigns(_api: ApiClient, _filters: CampaignFilters = {}, _signal?: AbortSignal): Promise<ApiResponse<Page<Campaign>>> {
  return nothing();
}

export function getCampaign(_api: ApiClient, _id: string, _signal?: AbortSignal): Promise<ApiResponse<Campaign>> {
  return nothing();
}

export function listTemplates(_api: ApiClient, _signal?: AbortSignal): Promise<ApiResponse<{ items: Template[] }>> {
  return nothing();
}

export function getCampaignResults(_api: ApiClient, _id: string, _signal?: AbortSignal): Promise<ApiResponse<CampaignResults>> {
  return nothing();
}

export function createCampaign(_api: ApiClient, _draft: CampaignDraft, _key: string): Promise<ApiResponse<Campaign>> {
  return nothing();
}

export function updateCampaign(_api: ApiClient, _draft: CampaignDraft, _read: CampaignRead): Promise<ApiResponse<Campaign>> {
  return nothing();
}

export function countAudience(_api: ApiClient, _id: string): Promise<ApiResponse<Campaign>> {
  return nothing();
}

export function launchCampaign(_api: ApiClient, _read: CampaignRead): Promise<ApiResponse<Campaign>> {
  return nothing();
}

export function cancelCampaign(_api: ApiClient, _read: CampaignRead): Promise<ApiResponse<Campaign>> {
  return nothing();
}

export function closeCampaign(_api: ApiClient, _read: CampaignRead): Promise<ApiResponse<Campaign>> {
  return nothing();
}
