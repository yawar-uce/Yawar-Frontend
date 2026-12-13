import { ApiError, type ProblemDetail } from './api';

/** What a failed call tells the UI, in a shape that never needs the text of the message. */
export interface ParsedProblem {
  /** HTTP status; 0 when the gateway could not be reached. */
  status: number;
  /**
   * Stable error code: the last path segment of the problem `type` (e.g. `slot-full`). Undefined for an error without a
   * usable body (a bare 401/403, a gateway page, a network failure). Branch on this, never on `title` or `detail`.
   */
  code?: string;
  /** User-facing Spanish text from the service, when it sent one. */
  title?: string;
  detail?: string;
  /** `invalid-request`: the invalid fields or parameters. Always an array. */
  fields: string[];
  /** `invalid-point`: the rule that failed (English). */
  reason?: string;
  /** `not-eligible`: first local day (yyyy-mm-dd) the donor can book for. */
  nextEligibleDate?: string;
  /** Seconds from Retry-After, for `donor-not-ready` and `busy-try-again`. */
  retryAfterSeconds?: number;
}

/** The code of a problem `type` URI: its last path segment, without query or fragment. A URI that ends in "/" has no code. */
export function problemCode(type: string | undefined): string | undefined {
  if (typeof type !== 'string') return undefined;
  const path = type.split(/[?#]/)[0];
  if (path.endsWith('/')) return undefined;
  const segment = path.split('/').pop();
  return segment !== undefined && /^[a-z0-9][a-z0-9-]*$/i.test(segment) ? segment : undefined;
}

const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : undefined);

const names = (value: unknown): string[] => (Array.isArray(value) ? value.filter((field): field is string => typeof field === 'string') : []);

/**
 * The invalid fields: at the top level (ms-appointments) or under `properties` (where the schema of ms-donors declares its
 * extra members; ProblemDetail does not model it because ms-appointments has no such member).
 */
function fieldsOf(body: Partial<ProblemDetail>): string[] {
  const top = names(body.fields);
  if (top.length > 0) return top;
  const { properties } = body as { properties?: unknown };
  return names(properties !== null && typeof properties === 'object' ? (properties as { fields?: unknown }).fields : undefined);
}

/**
 * Reads any error thrown by the API client. An ApiError with an `application/problem+json` body gives its code and
 * fields; anything else (no body, a body of another shape, a network failure, a programming error) gives a generic
 * problem with the status only, so callers have one path for "something we cannot name".
 */
export function parseProblem(error: unknown): ParsedProblem {
  if (!(error instanceof ApiError)) return { status: 0, fields: [] };

  const body: Partial<ProblemDetail> = error.problem !== null && typeof error.problem === 'object' ? error.problem : {};
  return {
    status: error.status,
    code: problemCode(text(body.type)),
    title: text(body.title),
    detail: text(body.detail),
    fields: fieldsOf(body),
    reason: text(body.reason),
    nextEligibleDate: text(body.nextEligibleDate),
    retryAfterSeconds: error.retryAfterSeconds,
  };
}
