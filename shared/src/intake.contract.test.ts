import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, type ApiClient } from './api';
import { IDEMPOTENCY_KEY_PATTERN } from './idempotencyKey';
import {
  INTAKE_PAGE_SIZE_DEFAULT,
  INTAKE_PAGE_SIZE_MAX,
  INTAKE_STATUSES,
  listIntakeAppointments,
  recordDonation,
  type DonationResponse,
  type IntakeAppointmentResponse,
  type IntakePageResponse,
} from './intake';
import { intakeFailure } from './intakeFailure';
import { problemCode } from './problem';
import {
  IDEMPOTENCY_KEY,
  PROBLEM_APPOINTMENT_BUSY,
  PROBLEM_APPOINTMENT_NOT_FOUND,
  PROBLEM_DONOR_NOT_READY,
  PROBLEM_KEY_INVALID,
  PROBLEM_KEY_REQUIRED,
  PROBLEM_KEY_REUSED,
  PROBLEM_NOT_BOOKABLE_STATE,
} from './testing/bookingFixtures';
import {
  INTAKE_BOOKED,
  INTAKE_DAY,
  INTAKE_DONATION,
  INTAKE_PAGE_EMPTY,
  INTAKE_PAGE_FIRST,
  INTAKE_PAGE_LAST,
  INTAKE_PAGE_ONLY,
  INTAKE_POINT_ID,
  PROBLEM_APPOINTMENT_NOT_TODAY,
  PROBLEM_DONATION_ALREADY_RECORDED,
  PROBLEM_DONATION_NOT_ELIGIBLE,
  PROBLEM_DONATION_NOT_ELIGIBLE_NO_DATE,
  PROBLEM_INTAKE_INVALID_DATE,
  PROBLEM_INTAKE_INVALID_REQUEST,
  PROBLEM_INTAKE_POINT_NOT_FOUND,
  PROBLEM_PROFILE_INCOMPLETE,
} from './testing/intakeFixtures';
import {
  operationOf,
  parameterOf,
  resolveSchema,
  responseHeaderNames,
  responseSchemaOf,
  validateAgainstSchema,
  validateSchema,
  type OpenApiDocument,
  type OpenApiOperation,
} from './testing/openapiSchema';

// Contract test of the intake operations (YAW-240): the payloads the unit tests and the simulated API serve, the parameters and
// headers the client sends and the answers it reads are validated against the snapshot of the backend's OpenAPI
// (contracts/ms-appointments.openapi.yaml; scripts/check-contracts.mjs keeps it equal to the backend file). Everything comes from
// `paths` and `components` of the snapshot. CONTRACT_SNAPSHOT points the test at another copy of the file.
const { load } = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown };
const snapshot = process.env.CONTRACT_SNAPSHOT ?? new URL('../../contracts/ms-appointments.openapi.yaml', import.meta.url);
const spec = load(readFileSync(snapshot, 'utf8')) as OpenApiDocument;
const schemas = spec.components?.schemas ?? {};

const LIST = '/api/v1/appointments';
const DONATION = '/api/v1/appointments/{id}/donation';

const list = operationOf(spec, 'get', LIST);
const record = operationOf(spec, 'post', DONATION);
const descriptionOf = (operation: OpenApiOperation, status: string) => operation.responses?.[status]?.description ?? '';
const operationDescription = (operation: OpenApiOperation) => (operation as { description?: string }).description ?? '';
const propertiesOf = (name: string) => schemas[name]?.properties ?? {};

/** Every member of the types the client declares, as the compiler sees them: the snapshot must declare exactly these. */
const MODELED = {
  IntakeAppointmentResponse: {
    appointmentId: true,
    donorId: true,
    startsAt: true,
    status: true,
    profileComplete: true,
    eligibleToday: true,
    donationId: true,
  } satisfies Record<keyof IntakeAppointmentResponse, true>,
  IntakePageResponse: { page: true, size: true, hasNext: true, items: true } satisfies Record<keyof IntakePageResponse, true>,
  DonationResponse: { donationId: true, appointmentId: true, donorId: true, pointId: true, donatedAt: true } satisfies Record<keyof DonationResponse, true>,
};

/** The codes of each documented problem answer; the description of the response must name them (in backticks). */
const DOCUMENTED_CODES = [
  ['get', LIST, '400', ['invalid-request']],
  ['get', LIST, '404', ['point-not-found']],
  ['post', DONATION, '400', ['idempotency-key-required', 'idempotency-key-invalid', 'invalid-request']],
  ['post', DONATION, '404', ['appointment-not-found']],
  ['post', DONATION, '409', ['appointment-not-bookable-state', 'donation-already-recorded', 'donor-not-ready']],
  ['post', DONATION, '422', ['appointment-not-today', 'profile-incomplete', 'not-eligible', 'idempotency-key-reused']],
  ['post', DONATION, '503', ['busy-try-again']],
] as const;

/** The payloads the client reads, by operation and status: the schema comes from `paths` of the snapshot. */
const RESPONSE_FIXTURES: ReadonlyArray<readonly [method: string, path: string, status: string, mediaType: string, payloads: ReadonlyArray<readonly [string, unknown]>]> = [
  [
    'get',
    LIST,
    '200',
    'application/json',
    [
      ['INTAKE_PAGE_FIRST', INTAKE_PAGE_FIRST],
      ['INTAKE_PAGE_LAST', INTAKE_PAGE_LAST],
      ['INTAKE_PAGE_ONLY', INTAKE_PAGE_ONLY],
      ['INTAKE_PAGE_EMPTY', INTAKE_PAGE_EMPTY],
    ],
  ],
  ['get', LIST, '400', 'application/problem+json', [['PROBLEM_INTAKE_INVALID_DATE', PROBLEM_INTAKE_INVALID_DATE]]],
  ['get', LIST, '404', 'application/problem+json', [['PROBLEM_INTAKE_POINT_NOT_FOUND', PROBLEM_INTAKE_POINT_NOT_FOUND]]],
  ['post', DONATION, '201', 'application/json', [['INTAKE_DONATION', INTAKE_DONATION]]],
  ['post', DONATION, '400', 'application/problem+json', [['PROBLEM_KEY_REQUIRED', PROBLEM_KEY_REQUIRED], ['PROBLEM_KEY_INVALID', PROBLEM_KEY_INVALID], ['PROBLEM_INTAKE_INVALID_REQUEST', PROBLEM_INTAKE_INVALID_REQUEST]]],
  ['post', DONATION, '404', 'application/problem+json', [['PROBLEM_APPOINTMENT_NOT_FOUND', PROBLEM_APPOINTMENT_NOT_FOUND]]],
  [
    'post',
    DONATION,
    '409',
    'application/problem+json',
    [['PROBLEM_NOT_BOOKABLE_STATE', PROBLEM_NOT_BOOKABLE_STATE], ['PROBLEM_DONATION_ALREADY_RECORDED', PROBLEM_DONATION_ALREADY_RECORDED], ['PROBLEM_DONOR_NOT_READY', PROBLEM_DONOR_NOT_READY]],
  ],
  [
    'post',
    DONATION,
    '422',
    'application/problem+json',
    [
      ['PROBLEM_APPOINTMENT_NOT_TODAY', PROBLEM_APPOINTMENT_NOT_TODAY],
      ['PROBLEM_PROFILE_INCOMPLETE', PROBLEM_PROFILE_INCOMPLETE],
      ['PROBLEM_DONATION_NOT_ELIGIBLE', PROBLEM_DONATION_NOT_ELIGIBLE],
      ['PROBLEM_DONATION_NOT_ELIGIBLE_NO_DATE', PROBLEM_DONATION_NOT_ELIGIBLE_NO_DATE],
      ['PROBLEM_KEY_REUSED', PROBLEM_KEY_REUSED],
    ],
  ],
  ['post', DONATION, '503', 'application/problem+json', [['PROBLEM_APPOINTMENT_BUSY', PROBLEM_APPOINTMENT_BUSY]]],
];

describe('the intake operations are documented', () => {
  it('documents GET on the collection (the intake list) next to the booking POST, and POST on the donation of an appointment', () => {
    expect(Object.keys(spec.paths?.[LIST] ?? {}).sort()).toEqual(['get', 'post']);
    expect(Object.keys(spec.paths?.[DONATION] ?? {})).toEqual(['post']);
    expect(list.operationId).toBe('listIntakeAppointments');
    expect(record.operationId).toBe('recordDonation');
  });

  it('builds the methods and the paths the snapshot documents', async () => {
    const request = vi.fn<(path: string, options?: { method?: string }) => Promise<{ status: number; data: undefined }>>(() => Promise.resolve({ status: 200, data: undefined }));
    const api = { request } as unknown as ApiClient;

    await listIntakeAppointments(api, INTAKE_POINT_ID, INTAKE_DAY);
    await recordDonation(api, 'some-id', IDEMPOTENCY_KEY);

    const calls = request.mock.calls.map(([path, options]) => [new URL(path, 'http://gateway').pathname, options?.method ?? 'GET']);
    expect(calls).toEqual([
      [LIST, 'GET'],
      [DONATION.replace('{id}', 'some-id'), 'POST'],
    ]);
  });

  it('documents exactly the statuses the client handles, so a new one is noticed', () => {
    const statuses = (operation: OpenApiOperation) => Object.keys(operation.responses ?? {}).sort();

    expect(statuses(list)).toEqual(['200', '400', '401', '403', '404']);
    expect(statuses(record)).toEqual(['201', '400', '401', '403', '404', '409', '422', '503']);
  });

  it('answers 401 and 403 without a body, and says that only the recruitment role passes', () => {
    for (const operation of [list, record]) {
      expect(operation.responses?.['401']?.content).toBeUndefined();
      expect(operation.responses?.['403']?.content).toBeUndefined();
      expect(descriptionOf(operation, '403')).toContain('recruitment role');
    }
  });
});

describe('the parameters and headers the client sends', () => {
  it('takes exactly pointId, date, page and size in the query of the list', () => {
    expect((list.parameters ?? []).map((parameter) => `${parameter.in}:${parameter.name}`).sort()).toEqual(['query:date', 'query:page', 'query:pointId', 'query:size']);
  });

  it('requires pointId (a uuid) and date (a local date), and not page or size', () => {
    expect(parameterOf(spec, list, 'query', 'pointId')).toMatchObject({ required: true, schema: { type: 'string', format: 'uuid' } });
    expect(parameterOf(spec, list, 'query', 'date')).toMatchObject({ required: true, schema: { type: 'string', format: 'date' } });
    expect(parameterOf(spec, list, 'query', 'page').required).toBe(false);
    expect(parameterOf(spec, list, 'query', 'size').required).toBe(false);
  });

  it('takes page from 0 and size from 1 to 50, with the defaults the client sends', async () => {
    expect(parameterOf(spec, list, 'query', 'size').schema).toMatchObject({ type: 'integer', minimum: 1, maximum: 50, default: 20 });
    expect(parameterOf(spec, list, 'query', 'page').schema).toMatchObject({ type: 'integer', minimum: 0, default: 0 });
    expect(INTAKE_PAGE_SIZE_MAX).toBe(parameterOf(spec, list, 'query', 'size').schema.maximum);
    expect(INTAKE_PAGE_SIZE_DEFAULT).toBe(parameterOf(spec, list, 'query', 'size').schema.default);

    const request = vi.fn<(path: string) => Promise<{ status: number; data: undefined }>>(() => Promise.resolve({ status: 200, data: undefined }));
    await listIntakeAppointments({ request } as unknown as ApiClient, INTAKE_POINT_ID, INTAKE_DAY);
    const query = new URL(request.mock.calls[0][0], 'http://gateway').searchParams;
    expect(Number(query.get('page'))).toBe(parameterOf(spec, list, 'query', 'page').schema.default);
    expect(Number(query.get('size'))).toBe(parameterOf(spec, list, 'query', 'size').schema.default);
  });

  it('sends the pointId and the date as the contract requires them', async () => {
    const request = vi.fn<(path: string) => Promise<{ status: number; data: undefined }>>(() => Promise.resolve({ status: 200, data: undefined }));
    await listIntakeAppointments({ request } as unknown as ApiClient, INTAKE_POINT_ID, INTAKE_DAY, 0, 50);

    const query = new URL(request.mock.calls[0][0], 'http://gateway').searchParams;
    expect(validateSchema(spec, parameterOf(spec, list, 'query', 'pointId').schema, query.get('pointId'))).toEqual([]);
    expect(validateSchema(spec, parameterOf(spec, list, 'query', 'date').schema, query.get('date'))).toEqual([]);
    expect(validateSchema(spec, parameterOf(spec, list, 'query', 'size').schema, Number(query.get('size')))).toEqual([]);
  });

  it('requires Idempotency-Key on the recording, 8 to 64 characters of the set the client generates', () => {
    const parameter = parameterOf(spec, record, 'header', 'Idempotency-Key');

    expect(parameter.required).toBe(true);
    expect(parameter.schema).toMatchObject({ type: 'string', minLength: 8, maxLength: 64, pattern: IDEMPOTENCY_KEY_PATTERN.source });
    expect(new RegExp(parameter.schema.pattern ?? '').test(IDEMPOTENCY_KEY)).toBe(true);
  });

  it('takes the id in the path as a uuid, and no body and no If-Match', () => {
    expect(parameterOf(spec, record, 'path', 'id').schema).toMatchObject({ format: 'uuid' });
    expect(record.requestBody).toBeUndefined();
    expect(record.parameters?.some((parameter) => parameter.name === 'If-Match')).toBe(false);
  });

  it('asks nothing of the list in a header', () => {
    expect(list.parameters?.some((parameter) => parameter.in === 'header')).toBe(false);
  });
});

describe('the answers the client reads', () => {
  it('answers the list with a page of intake lines', () => {
    expect(resolveSchema(spec, responseSchemaOf(list, '200', 'application/json'))).toBe(schemas.IntakePageResponse);
    expect(resolveSchema(spec, schemas.IntakePageResponse.properties?.items?.items ?? {})).toBe(schemas.IntakeAppointmentResponse);
  });

  it('answers 201 with the donation and the ETag of the appointment', () => {
    expect(resolveSchema(spec, responseSchemaOf(record, '201', 'application/json'))).toBe(schemas.DonationResponse);
    expect(responseHeaderNames(record, '201')).toContain('etag');
  });

  it.each(DOCUMENTED_CODES.map(([method, path, status]) => ({ method, path, status })))('answers $method $path $status with a problem', ({ method, path, status }) => {
    const operation = operationOf(spec, method, path);

    expect(resolveSchema(spec, responseSchemaOf(operation, status, 'application/problem+json'))).toBe(schemas.Problem);
  });

  it.each(DOCUMENTED_CODES.map(([method, path, status, codes]) => ({ method, path, status, codes })))(
    'names the codes $codes in the description of $method $path $status',
    ({ method, path, status, codes }) => {
      const description = descriptionOf(operationOf(spec, method, path), status);

      for (const code of codes) expect(description, code).toContain(`\`${code}\``);
    },
  );

  it('declares Retry-After, in seconds, on the 409 and the 503 of the recording', () => {
    for (const status of ['409', '503']) {
      expect(responseHeaderNames(record, status), status).toContain('retry-after');
      expect(record.responses?.[status]?.headers?.['Retry-After']?.schema).toMatchObject({ type: 'integer', format: 'int32' });
    }
  });

  it('describes `Retry-After: 5` for donor-not-ready and the next eligible date for not-eligible', () => {
    expect(descriptionOf(record, '409')).toContain('`Retry-After: 5`');
    expect(descriptionOf(record, '422')).toContain('`nextEligibleDate`');
    expect(propertiesOf('Problem').nextEligibleDate).toMatchObject({ type: 'string', format: 'date' });
  });

  it('says what the idempotency key does between staff members and between appointments', () => {
    const text = operationDescription(record).replace(/\s+/g, ' ');

    expect(text).toContain('the same key repeated by another staff member answers 409 `donation-already-recorded`');
    expect(text).toContain('the same key for another appointment answers 422 `idempotency-key-reused`');
  });

  it('says the date window and the days of the list in its description', () => {
    const text = operationDescription(list).replace(/\s+/g, ' ');

    expect(text).toContain('today by the database clock, the day before or the day after, else 400');
    expect(text).toContain('at most 50 per page');
    expect(descriptionOf(list, '400')).toContain('field `date`');
  });

  it('is read by the client from each problem code the contract documents (no code falls to "unknown")', () => {
    const statusOf: Record<string, number> = { '400': 400, '404': 404, '409': 409, '422': 422, '503': 503 };

    for (const [, , status, codes] of DOCUMENTED_CODES) {
      for (const code of codes) {
        const failure = intakeFailure(new ApiError(statusOf[status], { type: `https://yawar.ec/problems/${code}`, title: 't', status: statusOf[status], detail: 'd' }));
        expect(failure.kind, code).not.toBe('unknown');
      }
    }
  });
});

describe('the fixtures satisfy the ms-appointments OpenAPI snapshot', () => {
  it.each(RESPONSE_FIXTURES.flatMap(([method, path, status, mediaType, payloads]) => payloads.map(([label, payload]) => ({ method, path, status, mediaType, label, payload }))))(
    '$label is a valid $method $path $status',
    ({ method, path, status, mediaType, label, payload }) => {
      const schema = responseSchemaOf(operationOf(spec, method, path), status, mediaType);

      expect(validateSchema(spec, schema, payload), label).toEqual([]);
    },
  );

  it('serves problems whose code is the one their name says', () => {
    expect(problemCode(PROBLEM_DONATION_ALREADY_RECORDED.type)).toBe('donation-already-recorded');
    expect(problemCode(PROBLEM_APPOINTMENT_NOT_TODAY.type)).toBe('appointment-not-today');
    expect(problemCode(PROBLEM_PROFILE_INCOMPLETE.type)).toBe('profile-incomplete');
    expect(PROBLEM_DONATION_NOT_ELIGIBLE.nextEligibleDate).toBe('2027-03-04');
    expect(PROBLEM_DONATION_NOT_ELIGIBLE_NO_DATE).not.toHaveProperty('nextEligibleDate');
    expect(PROBLEM_INTAKE_INVALID_DATE.fields).toEqual(['date']);
  });

  it('covers every status and every flag in at least one line, and a recorded donation only on a COMPLETED one', () => {
    const lines = INTAKE_PAGE_ONLY.items;

    expect(new Set(lines.map((item) => item.status))).toEqual(new Set(INTAKE_STATUSES));
    expect(lines.some((item) => !item.profileComplete)).toBe(true);
    expect(lines.some((item) => !item.eligibleToday)).toBe(true);
    for (const item of lines) expect(item.donationId !== undefined, item.appointmentId).toBe(item.status === 'COMPLETED');
  });

  it('records the donation of a line the fixtures list', () => {
    expect(INTAKE_DONATION.appointmentId).toBe(INTAKE_BOOKED.appointmentId);
    expect(INTAKE_DONATION.donorId).toBe(INTAKE_BOOKED.donorId);
  });
});

describe('what the client reads and models', () => {
  it.each(Object.entries(MODELED))('the client models every member the backend declares of %s, and no other', (name, members) => {
    expect(Object.keys(propertiesOf(name)).sort(), name).toEqual(Object.keys(members).sort());
  });

  // The "no names" guarantee: the intake line has exactly these members. A personal-data member the backend adds to the line (a
  // name, a document number, a phone) makes this fail, so the screen is revisited before it shows or logs anything new.
  it('gives an intake line exactly the documented members: ids, start, status and flags, and no personal data', () => {
    expect(Object.keys(propertiesOf('IntakeAppointmentResponse')).sort()).toEqual(
      ['appointmentId', 'donationId', 'donorId', 'eligibleToday', 'profileComplete', 'startsAt', 'status'],
    );
    expect(Object.keys(propertiesOf('IntakeAppointmentResponse')).filter((name) => /name|nombre|email|mail|phone|tel|document|cedula|dni|address|birth|blood|sangre/i.test(name))).toEqual([]);
    expect(Object.keys(propertiesOf('DonationResponse')).sort()).toEqual(['appointmentId', 'donatedAt', 'donationId', 'donorId', 'pointId']);
    expect(Object.keys(propertiesOf('IntakePageResponse')).sort()).toEqual(['hasNext', 'items', 'page', 'size']);
  });

  it('requires every member of the intake responses but donationId, which is left out until the donation exists', () => {
    for (const name of ['IntakePageResponse', 'DonationResponse']) expect([...(schemas[name].required ?? [])].sort(), name).toEqual(Object.keys(propertiesOf(name)).sort());
    expect([...(schemas.IntakeAppointmentResponse.required ?? [])].sort()).toEqual(Object.keys(propertiesOf('IntakeAppointmentResponse')).filter((name) => name !== 'donationId').sort());
  });

  it('keeps the enum values of the API and of the client equal, so an added or removed status fails here', () => {
    expect(propertiesOf('IntakeAppointmentResponse').status?.enum).toEqual([...INTAKE_STATUSES]);
    expect(propertiesOf('IntakeAppointmentResponse').status?.description).toContain('CANCELLED appointments are never listed');
  });

  it('types the ids as uuid, the start as a date-time and the flags as booleans', () => {
    expect(propertiesOf('IntakeAppointmentResponse')).toMatchObject({
      appointmentId: { type: 'string', format: 'uuid' },
      donorId: { type: 'string', format: 'uuid' },
      startsAt: { type: 'string', format: 'date-time' },
      profileComplete: { type: 'boolean' },
      eligibleToday: { type: 'boolean' },
      donationId: { type: 'string', format: 'uuid' },
    });
    expect(propertiesOf('DonationResponse').donatedAt).toMatchObject({ type: 'string', format: 'date-time' });
  });
});

describe('a broken fixture fails the contract', () => {
  const clone = <T>(value: T): T => structuredClone(value);

  it('fails when a personal-data member appears on an intake line', () => {
    const page = clone(INTAKE_PAGE_ONLY) as unknown as { items: Record<string, unknown>[] };
    page.items[0].donorName = 'Nombre Apellido';

    expect(validateAgainstSchema(spec, 'IntakePageResponse', page)).toContain('$.items[0].donorName: not declared by the schema');
  });

  it('fails when a member is renamed, a status is not in the enum, or an id or a date has the wrong format', () => {
    const renamed = clone(INTAKE_BOOKED) as unknown as Record<string, unknown>;
    renamed.inicio = renamed.startsAt;
    delete renamed.startsAt;
    const broken = { ...clone(INTAKE_BOOKED), status: 'CANCELLED', appointmentId: 'not-a-uuid' };

    expect(validateAgainstSchema(spec, 'IntakeAppointmentResponse', renamed)).toContain('$.inicio: not declared by the schema');
    expect(validateAgainstSchema(spec, 'IntakeAppointmentResponse', broken)).toEqual(
      expect.arrayContaining([expect.stringContaining('$.status: "CANCELLED" is not one of'), '$.appointmentId: not a uuid']),
    );
    expect(validateAgainstSchema(spec, 'DonationResponse', { ...clone(INTAKE_DONATION), donatedAt: 'ayer' })).toContain('$.donatedAt: not a date-time');
  });

  it('fails an Idempotency-Key the API would refuse, and a date the API would refuse', () => {
    const { pattern } = parameterOf(spec, record, 'header', 'Idempotency-Key').schema;
    const date = parameterOf(spec, list, 'query', 'date').schema;

    for (const key of ['short', 'has space in it', 'a'.repeat(65), '']) expect(new RegExp(pattern ?? '').test(key), key).toBe(false);
    expect(validateSchema(spec, date, '14/12/2026')).not.toEqual([]);
    expect(validateSchema(spec, parameterOf(spec, list, 'query', 'size').schema, 51)).not.toEqual([]);
  });
});
