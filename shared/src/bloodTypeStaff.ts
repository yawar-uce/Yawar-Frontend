import type { ApiClient } from './api';
import type { BloodType } from './donors';

/** The types the contract accepts (schema ConfirmBloodTypeRequest.bloodType, pattern "(O|A|B|AB)[+-]"). */
export const CONFIRMABLE_BLOOD_TYPES: readonly BloodType[] = [];

/** A donor who asked staff to review a confirmed blood type (schema PendingCorrection): an id and a date, nothing else. */
export interface PendingCorrection {
  donorId: string;
  /** UTC instant. */
  requestedAt: string;
}

export function confirmDonorBloodType(api: ApiClient, donorId: string, bloodType: BloodType, signal?: AbortSignal) {
  return Promise.resolve({ status: 0, data: undefined, api, donorId, bloodType, signal });
}

export function listBloodTypeCorrections(api: ApiClient, signal?: AbortSignal) {
  return Promise.resolve({ status: 0, data: [] as PendingCorrection[], api, signal });
}
