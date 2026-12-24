/**
 * The campaigns (ms-campaigns): a shortage of one blood type becomes invitations to the donors who can help. Typed exactly as
 * contracts/ms-campaigns.openapi.yaml says (campaigns.contract.test.ts keeps both equal). No answer holds a donor: only totals.
 * Staff code: import it from `@yawar/shared/campaigns`.
 */
export type CampaignStatus = 'DRAFT' | 'READY' | 'ACTIVE' | 'CLOSED' | 'CANCELLED';
export const CAMPAIGN_STATUSES: readonly CampaignStatus[] = [];

export type CampaignOrigin = 'MANUAL' | 'STOCK_ALERT' | 'SHORTAGE_FORECAST';
export const CAMPAIGN_ORIGINS: readonly CampaignOrigin[] = [];

export type AudienceStatus = 'PENDING' | 'COUNTED';
export const AUDIENCE_STATUSES: readonly AudienceStatus[] = [];

export type CloseReason = 'MANUAL' | 'EXPIRED' | 'NO_RECIPIENTS';
export const CLOSE_REASONS: readonly CloseReason[] = [];

export type CampaignBloodType = 'O_NEG' | 'O_POS' | 'A_NEG' | 'A_POS' | 'B_NEG' | 'B_POS' | 'AB_NEG' | 'AB_POS';
export const CAMPAIGN_BLOOD_TYPES: readonly CampaignBloodType[] = [];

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

export const CAMPAIGN_PAGE_SIZE = 0;
export const CAMPAIGN_PAGE_SIZE_MAX = 0;
export const CAMPAIGN_PAGE_MAX = 0;
