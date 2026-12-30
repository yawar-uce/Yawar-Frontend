import { ApiError, type ApiClient } from './api';
import type { BloodType } from './donors';

/**
 * The blood type of a donor as recruitment staff confirm it (YAW-431, ms-donors, role recruitment only). Staff code: import it
 * from `@yawar/shared/bloodTypeStaff`, not from the barrel, so it stays out of the entry chunk.
 *
 * The blood type is health data: it travels in the body of the PUT only, and nothing here logs it or puts it in a message.
 */

/** The types the contract accepts (schema ConfirmBloodTypeRequest.bloodType, pattern "(O|A|B|AB)[+-]"). */
export const CONFIRMABLE_BLOOD_TYPES: readonly BloodType[] = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'];

/** A donor who asked staff to review a confirmed blood type (schema PendingCorrection): an id and a date, nothing else. */
export interface PendingCorrection {
  donorId: string;
  /** UTC instant. */
  requestedAt: string;
}

/**
 * Confirms or corrects the type of a donor: 204, and from then on the donor cannot change it. Repeating the same confirmation
 * is safe. The arguments are checked before anything leaves the device: a wrong one is a programming error.
 */
export function confirmDonorBloodType(api: ApiClient, donorId: string, bloodType: BloodType, signal?: AbortSignal) {
  if (donorId === '') throw new RangeError('A donor is required');
  if (!CONFIRMABLE_BLOOD_TYPES.includes(bloodType)) throw new RangeError('The blood type is not one of the contract');
  return api.request<undefined>(`/api/v1/donors/${encodeURIComponent(donorId)}/blood-type`, {
    method: 'PUT',
    body: { bloodType },
    signal,
  });
}

/** The open correction requests, oldest first, at most 100. Confirming the type of a donor closes theirs. */
export function listBloodTypeCorrections(api: ApiClient, signal?: AbortSignal) {
  return api.request<PendingCorrection[]>('/api/v1/donors/blood-type-corrections', { signal });
}

/** What a failed confirmation or read of the requests means. From the status, never from the text of the service. */
export type BloodTypeFailureKind =
  | 'invalid-request'
  | 'session-expired'
  | 'forbidden'
  | 'donor-not-found'
  | 'changed-meanwhile'
  | 'too-many-requests'
  /** No answer or a server error: it may or may not have been applied. */
  | 'unanswered'
  | 'unknown';

const lookup: Readonly<Record<number, BloodTypeFailureKind>> = {
  400: 'invalid-request',
  401: 'session-expired',
  403: 'forbidden',
  404: 'donor-not-found',
  409: 'changed-meanwhile',
  429: 'too-many-requests',
};

export function bloodTypeFailure(error: unknown): BloodTypeFailureKind {
  // The API client turns every failure of the exchange into an ApiError: anything else is a programming error.
  if (!(error instanceof ApiError)) return 'unknown';
  const { status } = error;
  if (status === 0 || status >= 500) return 'unanswered';
  return lookup[status] ?? 'unknown';
}

/** True when sending the SAME confirmation again is the right answer: nothing was saved, or repeating it changes nothing. */
export const isBloodTypeRetryable = (kind: BloodTypeFailureKind): boolean =>
  kind === 'changed-meanwhile' || kind === 'too-many-requests' || kind === 'unanswered';
