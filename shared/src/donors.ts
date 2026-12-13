import type { ApiClient, ApiFile } from './api';

/** Purposes of consent (schema ChangeConsentRequest.purpose, docs/openapi/ms-donors.yaml). */
export type ConsentPurpose = 'DATA_PROCESSING' | 'COMMUNICATIONS';

/** An active consent (schema ConsentView). */
export interface Consent {
  purpose: ConsentPurpose;
  policyVersion: string;
  grantedAt: string;
}

export type Sex = 'FEMALE' | 'MALE';
export type PreferredChannel = 'TELEGRAM' | 'EMAIL' | 'PUSH';
export type BloodType = 'O-' | 'O+' | 'A-' | 'A+' | 'B-' | 'B+' | 'AB-' | 'AB+';

/** The caller's donor profile with its active consents (schema DonorResponse). */
export interface DonorResponse {
  id: string;
  /** ISO date; null until provided. */
  birthDate: string | null;
  sex: Sex | null;
  weightKg: number | null;
  phone: string | null;
  /** Without the @. */
  telegramUsername: string | null;
  preferredChannel: PreferredChannel | null;
  preferredPointId: string | null;
  bloodType: BloodType | null;
  /** Once true, only staff change the blood type. */
  bloodTypeConfirmed: boolean;
  profileComplete: boolean;
  /** Mandatory fields still empty, e.g. ["sex"]. */
  missingFields: string[];
  /** yyyy-mm-dd (a local date of Ecuador): the first day the donor may donate again; null when the donor may donate now. */
  nextEligibleDate: string | null;
  consents: Consent[];
}

/** Kept for existing callers. */
export type DonorProfile = DonorResponse;

/** The editable profile, complete: a field left out or null is cleared (schema UpdateDonorRequest). */
export interface UpdateDonorRequest {
  birthDate?: string | null;
  sex?: Sex | null;
  weightKg?: number | null;
  phone?: string | null;
  telegramUsername?: string | null;
  preferredChannel?: PreferredChannel | null;
  preferredPointId?: string | null;
  bloodType?: BloodType | null;
}

/** The wanted state of one consent (schema ChangeConsentRequest). */
export interface ChangeConsentRequest {
  purpose: ConsentPurpose;
  granted: boolean;
}

/** Confirmation of the account deletion (schema DeleteAccountRequest). */
export interface DeleteAccountRequest {
  email: string;
}

/**
 * Starting point of an edit. The PUT replaces the whole profile, so every field of the current profile is
 * copied: the ones the form does not edit (blood type, preferred point) must not be erased. The type is `Required`, so the
 * compiler fails when a member is added to `UpdateDonorRequest` and not copied here (a full replace must never drop one).
 */
export function toUpdateRequest(profile: DonorResponse): Required<UpdateDonorRequest> {
  return {
    birthDate: profile.birthDate,
    sex: profile.sex,
    weightKg: profile.weightKg,
    phone: profile.phone,
    telegramUsername: profile.telegramUsername,
    preferredChannel: profile.preferredChannel,
    preferredPointId: profile.preferredPointId,
    bloodType: profile.bloodType,
  };
}

/** Own profile; the first call creates it from the consent carried by the token. */
export function getMyDonorProfile(api: ApiClient) {
  return api.request<DonorResponse>('/api/v1/donors/me');
}

/** Saves the profile. `etag` is the value of the last read, sent as received; 412 means it is stale. */
export function updateMyDonorProfile(api: ApiClient, body: UpdateDonorRequest, etag: string) {
  return api.request<DonorResponse>('/api/v1/donors/me', {
    method: 'PUT',
    body,
    headers: { 'If-Match': etag },
  });
}

/** Grants or revokes one consent; repeating the request changes nothing. */
export function changeMyConsent(api: ApiClient, purpose: ConsentPurpose, granted: boolean) {
  const body: ChangeConsentRequest = { purpose, granted };
  return api.request<DonorResponse>('/api/v1/donors/me/consents', { method: 'POST', body });
}

/** Asks staff to review a confirmed blood type, which the donor cannot edit. 202 = request recorded. */
export function requestBloodTypeCorrection(api: ApiClient) {
  return api.request<undefined>('/api/v1/donors/me/blood-type-correction', { method: 'POST' });
}

/** The data held about the caller, as a file named by the API. */
export function exportMyData(api: ApiClient): Promise<ApiFile> {
  return api.download('/api/v1/donors/me/export', { fallbackFileName: 'yawar-my-data.json' });
}

/** Irreversible deletion. `email` is what the donor typed; the API compares it with the account's. */
export function deleteMyAccount(api: ApiClient, email: string) {
  const body: DeleteAccountRequest = { email };
  return api.request<undefined>('/api/v1/donors/me', { method: 'DELETE', body });
}
