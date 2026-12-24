import type { ProblemDetail } from '../api';
import type { Campaign, CampaignResults, Template } from '../campaigns';

/**
 * Canonical payloads of ms-campaigns, written from contracts/ms-campaigns.openapi.yaml. campaigns.contract.test.ts validates
 * them against the snapshot. Test data only (subpath "./testing/campaigns"). No payload holds a person.
 */
export const CAMPAIGNS_NOW = '2026-12-24T15:00:00Z';

export type CampaignProblem = ProblemDetail & { campaignId?: string; from?: string; to?: string };

/** The fixed texts of the invitations. */
export const TEMPLATES: readonly Template[] = [];

/** One campaign of every status, origin and close reason, the newest first. */
export const CAMPAIGNS: readonly Campaign[] = [];

/** What recruitment reads of the active campaign: exact numbers. */
export const CAMPAIGN_RESULTS = {} as CampaignResults;

/** What the auditor reads of a closed one: a total between 1 and 4 comes masked. */
export const CAMPAIGN_RESULTS_MASKED = {} as CampaignResults;

/** Problem bodies of the service, with its words. */
export const CAMPAIGN_PROBLEMS: Readonly<Record<string, CampaignProblem>> = {};
