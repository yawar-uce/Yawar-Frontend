import { MAX_QUANTITY, REQUEST_PRIORITIES, type CreateBloodRequest } from './distribution';
import { HOSPITALS } from './hospitals';
import { BLOOD_TYPES, UNIT_COMPONENTS } from './inventory';

/** The form of a new request as plain strings; '' is "not chosen yet". The service validates again. */
export interface RequestDraft {
  hospitalCode: string;
  bloodType: string;
  component: string;
  quantity: string;
  priority: string;
}

export const EMPTY_REQUEST_DRAFT: RequestDraft = { hospitalCode: '', bloodType: '', component: '', quantity: '', priority: '' };

export type RequestDraftErrors = Partial<Record<keyof RequestDraft, string>>;

const has = (list: readonly string[], value: string) => list.includes(value);

/** `forHospital`: logistics must name the hospital; a hospital asks for itself. */
export function validateRequestDraft(draft: RequestDraft, forHospital: boolean): RequestDraftErrors {
  const errors: RequestDraftErrors = {};
  if (forHospital && !HOSPITALS.some(({ code }) => code === draft.hospitalCode)) errors.hospitalCode = 'Elige el hospital.';
  if (!has(BLOOD_TYPES, draft.bloodType)) errors.bloodType = 'Elige el tipo de sangre.';
  if (!has(UNIT_COMPONENTS, draft.component)) errors.component = 'Elige el componente.';
  const quantity = draft.quantity.trim();
  if (!/^\d{1,2}$/.test(quantity) || Number(quantity) < 1 || Number(quantity) > MAX_QUANTITY) errors.quantity = `Escribe un número entero de 1 a ${MAX_QUANTITY}.`;
  if (!has(REQUEST_PRIORITIES, draft.priority)) errors.priority = 'Elige la prioridad.';
  return errors;
}

/** The body of a VALID draft. */
export function toCreateRequest(draft: RequestDraft, forHospital: boolean): CreateBloodRequest {
  if (Object.keys(validateRequestDraft(draft, forHospital)).length > 0) throw new RangeError('The request draft is not valid');
  const { hospitalCode, quantity, ...chosen } = draft;
  return { ...(chosen as Pick<CreateBloodRequest, 'bloodType' | 'component' | 'priority'>), quantity: Number(quantity), ...(forHospital ? { hospitalCode } : {}) };
}
