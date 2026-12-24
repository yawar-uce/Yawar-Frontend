import type { FailureContext, FailureText, InventoryFailure } from './inventoryFailure';

/**
 * What a failed call of ms-campaigns means (contracts/ms-campaigns.openapi.yaml), in the shape of `inventoryFailure`: the same
 * kinds, so the screens treat them alike. Staff code: import it from `@yawar/shared/campaignsFailure`.
 */
export type CampaignsFailure = InventoryFailure & {
  /** `campaign-already-open`: the campaign that is open for that blood type and point. */
  campaignId?: string;
};

export function campaignsFailure(_error: unknown, _context: FailureContext = {}): CampaignsFailure {
  return { kind: 'unknown', status: -1, fields: [] };
}

/** The Spanish text of a failure: the one of the service as it comes, or a fixed one. */
export function campaignsFailureText(_failure: CampaignsFailure): FailureText {
  return { title: '' };
}

/** True when the screen must read the campaign again before anything else. */
export const needsReload = (_failure: CampaignsFailure): boolean => false;

/** True when repeating the same call is a reasonable next step. */
export const canRepeat = (_failure: CampaignsFailure): boolean => false;
