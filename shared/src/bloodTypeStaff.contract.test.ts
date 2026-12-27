import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from './api';
import { CONFIRMABLE_BLOOD_TYPES, confirmDonorBloodType, listBloodTypeCorrections, type PendingCorrection } from './bloodTypeStaff';
import { readContract } from './testing/contractDocument';
import { PENDING_CORRECTIONS, PROBLEM_BLOOD_TYPE_CONFLICT, PROBLEM_CONFIRM_DONOR_NOT_FOUND } from './testing/donorsFixtures';
import { operationOf, parameterOf, requestSchemaOf, resolveSchema, responseSchemaOf, validateSchema } from './testing/openapiSchema';

// Contract test of the two staff operations of ms-donors about the blood type (YAW-431), against the snapshot
// contracts/ms-donors.openapi.yaml.
const spec = readContract('ms-donors');
const schemas = spec.components?.schemas ?? {};

const CONFIRM = '/api/v1/donors/{donorId}/blood-type';
const CORRECTIONS = '/api/v1/donors/blood-type-corrections';
const confirm = operationOf(spec, 'put', CONFIRM);
const corrections = operationOf(spec, 'get', CORRECTIONS);
const DONOR = 'd1000000-0000-4000-8000-000000000001';

describe('the blood type operations of staff', () => {
  it('builds the methods and the paths the snapshot documents', async () => {
    const request = vi.fn<(path: string, options?: { method?: string }) => Promise<{ status: number; data: undefined }>>(() =>
      Promise.resolve({ status: 204, data: undefined }),
    );
    const api = { request } as unknown as ApiClient;

    await confirmDonorBloodType(api, DONOR, 'O-');
    await listBloodTypeCorrections(api);

    expect(request.mock.calls.map(([path, options]) => [path, options?.method ?? 'GET'])).toEqual([
      [CONFIRM.replace('{donorId}', DONOR), 'PUT'],
      [CORRECTIONS, 'GET'],
    ]);
  });

  it('takes the donor id as a uuid and a body whose pattern accepts every type offered, and no other', () => {
    expect(parameterOf(spec, confirm, 'path', 'donorId').schema).toMatchObject({ format: 'uuid' });
    expect(resolveSchema(spec, requestSchemaOf(confirm, 'application/json'))).toBe(schemas.ConfirmBloodTypeRequest);
    const pattern = new RegExp(`^(?:${schemas.ConfirmBloodTypeRequest.properties?.bloodType?.pattern})$`);
    expect(CONFIRMABLE_BLOOD_TYPES.filter((type) => pattern.test(type))).toHaveLength(8);
  });

  it('documents the statuses the client handles, 204 without a body', () => {
    expect(Object.keys(confirm.responses ?? {}).sort()).toEqual(['204', '400', '401', '403', '404', '409']);
    expect(confirm.responses?.['204']?.content).toBeUndefined();
    expect(Object.keys(corrections.responses ?? {}).sort()).toEqual(['200', '401', '403']);
  });

  it('serves fixtures the snapshot accepts', () => {
    const schema = responseSchemaOf(corrections, '200', 'application/json');
    expect(validateSchema(spec, schema, PENDING_CORRECTIONS)).toEqual([]);
    expect(validateSchema(spec, responseSchemaOf(confirm, '404', 'application/problem+json'), PROBLEM_CONFIRM_DONOR_NOT_FOUND)).toEqual([]);
    expect(validateSchema(spec, responseSchemaOf(confirm, '409', 'application/problem+json'), PROBLEM_BLOOD_TYPE_CONFLICT)).toEqual([]);
  });

  it('models exactly the members of a pending correction: an id and a date, no personal data', () => {
    const modeled = { donorId: true, requestedAt: true } satisfies Record<keyof PendingCorrection, true>;

    expect(Object.keys(schemas.PendingCorrection.properties ?? {}).sort()).toEqual(Object.keys(modeled).sort());
    expect([...(schemas.PendingCorrection.required ?? [])].sort()).toEqual(Object.keys(modeled).sort());
  });
});
