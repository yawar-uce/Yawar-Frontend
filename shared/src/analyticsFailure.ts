/* eslint-disable @typescript-eslint/no-unused-vars -- skeleton: the next commit fills it */
import type { FailureContext, FailureText, InventoryFailure } from './inventoryFailure';

/**
 * What a failed call of ms-analytics means (contracts/ms-analytics.openapi.yaml), in the shape of `inventoryFailure`: the same
 * kinds, so the screens treat them alike. Staff code: import it from `@yawar/shared/analyticsFailure`.
 */
export type AnalyticsFailure = InventoryFailure & {
  /** `invalid-request` because of the dates: `date-range-inverted` or `date-range-too-long`. */
  range?: string;
};

export function analyticsFailure(_error: unknown, _context: FailureContext = {}): AnalyticsFailure {
  return { kind: 'unknown', status: -1, fields: [] };
}

export function analyticsFailureText(_failure: AnalyticsFailure): FailureText {
  return { title: '' };
}

export const canRepeat = (_failure: AnalyticsFailure): boolean => false;
