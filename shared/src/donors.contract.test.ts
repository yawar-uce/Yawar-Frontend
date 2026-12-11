import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { toUpdateRequest, type DonorResponse, type UpdateDonorRequest } from './donors';
import {
  DONOR_INCOMPLETE,
  DONOR_NO_POINT,
  DONOR_WITH_DRIVE,
  DONOR_WITH_GONE_POINT,
  DONOR_WITH_POINT,
  PROBLEM_DONOR_CONCURRENT,
  PROBLEM_DONOR_IF_MATCH_REQUIRED,
  PROBLEM_DONOR_INVALID_OTHER,
  PROBLEM_DONOR_INVALID_POINT,
  PROBLEM_DONOR_NOT_FOUND,
  PROBLEM_DONOR_STALE,
  UPDATE_CHOOSE_DRIVE,
  UPDATE_CHOOSE_POINT,
  UPDATE_CLEAR_POINT,
} from './testing/donorsFixtures';
import {
  assertSupportedDocument,
  operationOf,
  parameterOf,
  requestSchemaOf,
  resolveSchema,
  responseHeaderNames,
  responseSchemaOf,
  validateAgainstSchema,
  validateSchema,
  type OpenApiDocument,
} from './testing/openapiSchema';

// Contract test of the donor profile as the preferred donation point uses it (YAW-248): the profile GET /donors/me returns
// and the body PUT /donors/me takes are validated against the snapshot of the backend's OpenAPI
// (contracts/ms-donors.openapi.yaml; scripts/check-contracts.mjs keeps it equal to the backend file). It pins the members of
// the preferred point, not the rest of the profile, which the screens of YAW-35..YAW-39 already rely on.
// CONTRACT_SNAPSHOT points the test at another copy of the file (to try what a change of the contract does).
const { load } = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown };
const snapshot = process.env.CONTRACT_SNAPSHOT ?? new URL('../../contracts/ms-donors.openapi.yaml', import.meta.url);
const spec = load(readFileSync(snapshot, 'utf8')) as OpenApiDocument;
const schemas = spec.components?.schemas ?? {};

const ME = '/api/v1/donors/me';
const read = operationOf(spec, 'get', ME);
const save = operationOf(spec, 'put', ME);

const propertiesOf = (name: string) => schemas[name]?.properties ?? {};

/** Every member of the types the client declares, as the compiler sees them. */
const MODELED = {
  DonorResponse: {
    id: true,
    birthDate: true,
    sex: true,
    weightKg: true,
    phone: true,
    telegramUsername: true,
    preferredChannel: true,
    preferredPointId: true,
    bloodType: true,
    bloodTypeConfirmed: true,
    profileComplete: true,
    missingFields: true,
    consents: true,
  } satisfies Record<keyof DonorResponse, true>,
  UpdateDonorRequest: {
    birthDate: true,
    sex: true,
    weightKg: true,
    phone: true,
    telegramUsername: true,
    preferredChannel: true,
    preferredPointId: true,
    bloodType: true,
  } satisfies Record<keyof UpdateDonorRequest, true>,
};

describe('the snapshot', () => {
  it('uses only the keywords the validator implements', () => {
    expect(() => assertSupportedDocument(spec)).not.toThrow();
  });

  it('documents the two operations the preferred point uses', () => {
    expect(read.operationId).toBe('getMyDonorProfile');
    expect(save.operationId).toBe('updateMyDonorProfile');
  });
});

describe('the preferred point in the profile the client reads', () => {
  it('answers 200 with a DonorResponse and the ETag the client sends back', () => {
    expect(resolveSchema(spec, responseSchemaOf(read, '200', 'application/json'))).toBe(schemas.DonorResponse);
    expect(responseHeaderNames(read, '200')).toContain('etag');
  });

  it('declares preferredPointId as a uuid or null, "null until chosen"', () => {
    expect(propertiesOf('DonorResponse').preferredPointId).toMatchObject({ type: ['string', 'null'], format: 'uuid' });
    expect(propertiesOf('DonorResponse').preferredPointId?.description).toContain('null until chosen');
  });

  it('returns only the id: no name, address or status of the point travels in the profile', () => {
    const members = Object.keys(propertiesOf('DonorResponse'));

    expect(members.filter((name) => /point/i.test(name))).toEqual(['preferredPointId']);
  });

  it.each([
    ['no preferred point', DONOR_NO_POINT],
    ['an open fixed point', DONOR_WITH_POINT],
    ['an open drive', DONOR_WITH_DRIVE],
    ['a point that is not listed any more', DONOR_WITH_GONE_POINT],
  ])('accepts a profile with %s', (label, profile) => {
    expect(validateSchema(spec, responseSchemaOf(read, '200', 'application/json'), profile), label).toEqual([]);
  });

  // The nullable enums (sex, preferredChannel, bloodType) are typed ["string", "null"] but their `enum` does not list null, so
  // read strictly the snapshot refuses the null that the description promises ("null until provided"), which is exactly
  // what a Google sign-up that has not completed its profile gets. Pinned as it is: when the backend adds null to the enums
  // this fails, and the profile of DONOR_INCOMPLETE must then validate. The open question is in contracts/README.md.
  it('refuses, only because the enums leave null out, the profile of a donor that has not completed it', () => {
    const problems = validateSchema(spec, responseSchemaOf(read, '200', 'application/json'), DONOR_INCOMPLETE);

    expect(problems.map((problem) => problem.split(':')[0])).toEqual(['$.sex', '$.preferredChannel', '$.bloodType']);
    expect(problems.every((problem) => problem.includes('null is not one of'))).toBe(true);
    for (const name of ['sex', 'preferredChannel', 'bloodType']) {
      expect(propertiesOf('DonorResponse')[name]?.type, name).toEqual(['string', 'null']);
      expect(propertiesOf('DonorResponse')[name]?.enum, name).not.toContain(null);
    }
  });
});

describe('the preferred point in the body the client sends', () => {
  it('takes the whole profile as JSON, requires If-Match, and says a member left out or null is cleared', () => {
    expect(resolveSchema(spec, requestSchemaOf(save, 'application/json'))).toBe(schemas.UpdateDonorRequest);
    expect(parameterOf(spec, save, 'header', 'If-Match')).toMatchObject({ required: true, schema: { type: 'string' } });
    expect(schemas.UpdateDonorRequest.description).toContain('a field left out or null is cleared');
    expect(schemas.UpdateDonorRequest.required).toBeUndefined();
  });

  it('declares preferredPointId as a uuid or null in the body too: null clears the preference', () => {
    expect(propertiesOf('UpdateDonorRequest').preferredPointId).toMatchObject({ type: ['string', 'null'], format: 'uuid' });
  });

  it('answers 200 with the saved DonorResponse and a new ETag', () => {
    expect(resolveSchema(spec, responseSchemaOf(save, '200', 'application/json'))).toBe(schemas.DonorResponse);
    expect(responseHeaderNames(save, '200')).toContain('etag');
  });

  it.each([
    ['choosing a point', UPDATE_CHOOSE_POINT],
    ['choosing a drive', UPDATE_CHOOSE_DRIVE],
    ['clearing the point', UPDATE_CLEAR_POINT],
  ])('accepts the body of %s', (label, body) => {
    expect(validateAgainstSchema(spec, 'UpdateDonorRequest', body), label).toEqual([]);
  });

  it('copies every member the schema declares, so the full replace never drops one', () => {
    expect(Object.keys(toUpdateRequest(DONOR_WITH_POINT)).sort()).toEqual(Object.keys(propertiesOf('UpdateDonorRequest')).sort());
    expect(Object.keys(toUpdateRequest(DONOR_INCOMPLETE)).sort()).toEqual(Object.keys(propertiesOf('UpdateDonorRequest')).sort());
  });

  it('builds the body from the loaded profile without losing the point, which the PUT would clear', () => {
    expect(toUpdateRequest(DONOR_WITH_POINT).preferredPointId).toBe(DONOR_WITH_POINT.preferredPointId);
    expect(validateAgainstSchema(spec, 'UpdateDonorRequest', toUpdateRequest(DONOR_WITH_POINT))).toEqual([]);
    // Nothing chosen yet: the body is valid but for the null of the enums (see the note above).
    const nothing = validateAgainstSchema(spec, 'UpdateDonorRequest', toUpdateRequest(DONOR_INCOMPLETE));
    expect(nothing.every((problem) => problem.includes('null is not one of'))).toBe(true);
    expect(nothing.some((problem) => problem.includes('preferredPointId'))).toBe(false);
  });
});

describe('the failures of the PUT the screen handles', () => {
  const DOCUMENTED = [
    ['400', 'A value is not valid; the body names the fields'],
    ['404', 'No profile yet'],
    ['409', '`concurrent-change`'],
    ['412', 'If-Match is not the current version'],
    ['428', 'If-Match is missing'],
  ] as const;

  it.each(DOCUMENTED)('answers %s with a problem and says "%s"', (status, text) => {
    expect(resolveSchema(spec, responseSchemaOf(save, status, 'application/problem+json'))).toBe(schemas.ProblemDetail);
    expect(save.responses?.[status]?.description).toContain(text);
  });

  it('documents no answer for a point that does not exist or is closed: only a 400 for "a value is not valid"', () => {
    expect(Object.keys(save.responses ?? {}).sort()).toEqual(['200', '400', '401', '403', '404', '409', '412', '422', '428']);
    expect(save.responses?.['422']?.description).toContain('blood type');
    expect(save.responses?.['400']?.description).not.toMatch(/point/i);
  });

  it('declares the problem as type, title, status, detail, instance and a properties map', () => {
    expect(Object.keys(propertiesOf('ProblemDetail')).sort()).toEqual(['detail', 'instance', 'properties', 'status', 'title', 'type']);
    expect(propertiesOf('ProblemDetail').properties).toMatchObject({ type: 'object' });
  });

  it.each([
    ['an invalid point', PROBLEM_DONOR_INVALID_POINT],
    ['another invalid field', PROBLEM_DONOR_INVALID_OTHER],
    ['no profile', PROBLEM_DONOR_NOT_FOUND],
    ['a concurrent change', PROBLEM_DONOR_CONCURRENT],
    ['a stale version', PROBLEM_DONOR_STALE],
    ['a missing If-Match', PROBLEM_DONOR_IF_MATCH_REQUIRED],
  ])('accepts the body of %s', (label, body) => {
    expect(validateAgainstSchema(spec, 'ProblemDetail', body), label).toEqual([]);
  });
});

describe('what the client reads and models', () => {
  it.each(Object.entries(MODELED))('the client models every member the backend declares of %s, and no other', (name, members) => {
    expect(Object.keys(propertiesOf(name)).sort(), name).toEqual(Object.keys(members).sort());
  });

  it('keeps the members the point uses in the profile and in the body', () => {
    expect(Object.keys(propertiesOf('DonorResponse'))).toEqual(expect.arrayContaining(['preferredPointId', 'profileComplete', 'missingFields']));
    expect(Object.keys(propertiesOf('UpdateDonorRequest'))).toContain('preferredPointId');
  });
});

describe('a broken fixture fails the contract', () => {
  it('fails when the point is not a uuid, or is not a string or null', () => {
    expect(validateAgainstSchema(spec, 'UpdateDonorRequest', { ...UPDATE_CHOOSE_POINT, preferredPointId: 'cruz-roja' })).toContain('$.preferredPointId: not a uuid');
    expect(validateAgainstSchema(spec, 'DonorResponse', { ...DONOR_WITH_POINT, preferredPointId: 7 })).toEqual(
      expect.arrayContaining([expect.stringContaining('$.preferredPointId')]),
    );
  });

  it('fails when the member is renamed, and when a name of the point is added to the profile', () => {
    expect(validateAgainstSchema(spec, 'UpdateDonorRequest', { ...UPDATE_CHOOSE_POINT, preferredPoint: UPDATE_CHOOSE_POINT.preferredPointId })).toContain(
      '$.preferredPoint: not declared by the schema',
    );
    expect(validateAgainstSchema(spec, 'DonorResponse', { ...DONOR_WITH_POINT, preferredPointName: 'Cruz Roja Quito' })).toContain(
      '$.preferredPointName: not declared by the schema',
    );
  });

  it('fails a problem whose fields are at the top level, as the schema does not declare them there', () => {
    expect(validateAgainstSchema(spec, 'ProblemDetail', { ...PROBLEM_DONOR_INVALID_POINT, fields: ['preferredPointId'] })).toContain(
      '$.fields: not declared by the schema',
    );
  });
});
