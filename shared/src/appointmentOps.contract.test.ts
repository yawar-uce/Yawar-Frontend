import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient, ProblemDetail } from './api';
import { appointmentFailure } from './appointmentFailure';
import {
  APPOINTMENT_STATUSES,
  bookAppointment,
  cancelAppointment,
  CANCEL_REASONS,
  getAppointment,
  listMyAppointments,
  rescheduleAppointment,
  type AppointmentPageResponse,
  type AppointmentRequest,
  type AppointmentResponse,
} from './appointments';
import { IDEMPOTENCY_KEY_PATTERN } from './idempotencyKey';
import { problemCode } from './problem';
import { ApiError } from './api';
import {
  APPOINTMENT_BOOKED,
  APPOINTMENT_BOOKED_SOUTH,
  APPOINTMENT_CANCELLED_BY_DONOR,
  APPOINTMENT_CANCELLED_POINT_CLOSED,
  APPOINTMENT_CANCELLED_RESCHEDULED,
  APPOINTMENT_COMPLETED,
  APPOINTMENT_MOVED,
  APPOINTMENT_NO_SHOW,
  APPOINTMENT_REQUEST,
  APPOINTMENT_REQUEST_OTHER_SLOT,
  APPOINTMENTS_PAGE_EMPTY,
  APPOINTMENTS_PAGE_FIRST,
  APPOINTMENTS_PAGE_LAST,
  APPOINTMENTS_PAGE_ONLY,
  IDEMPOTENCY_KEY,
  PROBLEM_ALREADY_BOOKED,
  PROBLEM_APPOINTMENT_BUSY,
  PROBLEM_APPOINTMENT_IF_MATCH_REQUIRED,
  PROBLEM_APPOINTMENT_NOT_FOUND,
  PROBLEM_APPOINTMENT_POINT_CLOSED,
  PROBLEM_DONOR_NOT_READY,
  PROBLEM_INVALID_APPOINTMENT_REQUEST,
  PROBLEM_KEY_INVALID,
  PROBLEM_KEY_REQUIRED,
  PROBLEM_KEY_REUSED,
  PROBLEM_NOT_BOOKABLE_STATE,
  PROBLEM_NOT_ELIGIBLE,
  PROBLEM_NOT_ELIGIBLE_NO_DATE,
  PROBLEM_SLOT_FULL,
  PROBLEM_SLOT_IN_THE_PAST,
  PROBLEM_SLOT_NOT_FOUND,
  PROBLEM_STALE_APPOINTMENT,
} from './testing/bookingFixtures';
import {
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

// Contract test of the appointments operations (YAW-239): the payloads the unit tests and the simulated API serve, the
// headers the client must send and the answers it reads are validated against the snapshot of the backend's OpenAPI
// (contracts/ms-appointments.openapi.yaml; scripts/check-contracts.mjs keeps it equal to the backend file).
// CONTRACT_SNAPSHOT points the test at another copy of the file (to try what a change of the contract does).
const { load } = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown };
const snapshot = process.env.CONTRACT_SNAPSHOT ?? new URL('../../contracts/ms-appointments.openapi.yaml', import.meta.url);
const spec = load(readFileSync(snapshot, 'utf8')) as OpenApiDocument;
const schemas = spec.components?.schemas ?? {};

const COLLECTION = '/api/v1/appointments';
const MINE = '/api/v1/appointments/me';
const ONE = '/api/v1/appointments/{id}';

const book = operationOf(spec, 'post', COLLECTION);
const mine = operationOf(spec, 'get', MINE);
const read = operationOf(spec, 'get', ONE);
const move = operationOf(spec, 'put', ONE);
const cancel = operationOf(spec, 'delete', ONE);

const propertiesOf = (name: string) => schemas[name]?.properties ?? {};

/** Every member of the types the client declares, as the compiler sees them (see appointments.contract.test.ts). */
const MODELED = {
  AppointmentResponse: {
    id: true,
    pointId: true,
    pointName: true,
    pointAddress: true,
    slotId: true,
    startsAt: true,
    status: true,
    cancelReason: true,
    etag: true,
  } satisfies Record<keyof AppointmentResponse, true>,
  AppointmentPageResponse: { page: true, size: true, hasNext: true, items: true } satisfies Record<keyof AppointmentPageResponse, true>,
  AppointmentRequest: { slotId: true } satisfies Record<keyof AppointmentRequest, true>,
};

interface Reads<T> {
  always: ReadonlyArray<keyof T & string>;
  optional: ReadonlyArray<keyof T & string>;
}

/** What the client reads of each schema: the backend must keep declaring it. `nextEligibleDate` is read from Problem. */
const CLIENT_READS = {
  AppointmentResponse: {
    always: ['id', 'pointName', 'pointAddress', 'startsAt', 'status'],
    optional: ['pointId', 'slotId', 'cancelReason', 'etag'],
  } satisfies Reads<AppointmentResponse>,
  AppointmentPageResponse: { always: ['hasNext', 'items'], optional: ['page', 'size'] } satisfies Reads<AppointmentPageResponse>,
  AppointmentRequest: { always: ['slotId'], optional: [] } satisfies Reads<AppointmentRequest>,
};

/** The codes of each documented problem answer; the description of the response must name them (in backticks). */
const DOCUMENTED_CODES = [
  ['post', COLLECTION, '400', ['idempotency-key-required', 'idempotency-key-invalid', 'invalid-request']],
  ['post', COLLECTION, '404', ['slot-not-found']],
  ['post', COLLECTION, '409', ['slot-full', 'already-booked', 'donor-not-ready']],
  ['post', COLLECTION, '422', ['not-eligible', 'point-closed', 'slot-in-the-past', 'idempotency-key-reused']],
  ['post', COLLECTION, '503', ['busy-try-again']],
  ['get', MINE, '400', ['invalid-request']],
  ['get', ONE, '400', ['invalid-request']],
  ['get', ONE, '404', ['appointment-not-found']],
  ['put', ONE, '400', ['invalid-request']],
  ['put', ONE, '404', ['appointment-not-found', 'slot-not-found']],
  ['put', ONE, '409', ['slot-full', 'already-booked', 'appointment-not-bookable-state']],
  ['put', ONE, '412', ['stale-appointment']],
  ['put', ONE, '422', ['not-eligible', 'point-closed', 'slot-in-the-past']],
  ['put', ONE, '428', ['if-match-required']],
  ['put', ONE, '503', ['busy-try-again']],
  ['delete', ONE, '400', ['invalid-request']],
  ['delete', ONE, '404', ['appointment-not-found']],
  ['delete', ONE, '409', ['appointment-not-bookable-state']],
  ['delete', ONE, '422', ['slot-in-the-past']],
  ['delete', ONE, '503', ['busy-try-again']],
] as const;

/** The payloads the client reads, by operation and status: the schema comes from `paths` of the snapshot. */
const RESPONSE_FIXTURES: ReadonlyArray<readonly [method: string, path: string, status: string, mediaType: string, payloads: ReadonlyArray<readonly [string, unknown]>]> = [
  [
    'post',
    COLLECTION,
    '201',
    'application/json',
    [
      ['APPOINTMENT_BOOKED', APPOINTMENT_BOOKED],
      ['APPOINTMENT_BOOKED_SOUTH', APPOINTMENT_BOOKED_SOUTH],
    ],
  ],
  ['post', COLLECTION, '400', 'application/problem+json', [['PROBLEM_KEY_REQUIRED', PROBLEM_KEY_REQUIRED], ['PROBLEM_KEY_INVALID', PROBLEM_KEY_INVALID], ['PROBLEM_INVALID_APPOINTMENT_REQUEST', PROBLEM_INVALID_APPOINTMENT_REQUEST]]],
  ['post', COLLECTION, '404', 'application/problem+json', [['PROBLEM_SLOT_NOT_FOUND', PROBLEM_SLOT_NOT_FOUND]]],
  ['post', COLLECTION, '409', 'application/problem+json', [['PROBLEM_SLOT_FULL', PROBLEM_SLOT_FULL], ['PROBLEM_ALREADY_BOOKED', PROBLEM_ALREADY_BOOKED], ['PROBLEM_DONOR_NOT_READY', PROBLEM_DONOR_NOT_READY]]],
  [
    'post',
    COLLECTION,
    '422',
    'application/problem+json',
    [
      ['PROBLEM_NOT_ELIGIBLE', PROBLEM_NOT_ELIGIBLE],
      ['PROBLEM_NOT_ELIGIBLE_NO_DATE', PROBLEM_NOT_ELIGIBLE_NO_DATE],
      ['PROBLEM_APPOINTMENT_POINT_CLOSED', PROBLEM_APPOINTMENT_POINT_CLOSED],
      ['PROBLEM_SLOT_IN_THE_PAST', PROBLEM_SLOT_IN_THE_PAST],
      ['PROBLEM_KEY_REUSED', PROBLEM_KEY_REUSED],
    ],
  ],
  ['post', COLLECTION, '503', 'application/problem+json', [['PROBLEM_APPOINTMENT_BUSY', PROBLEM_APPOINTMENT_BUSY]]],
  [
    'get',
    MINE,
    '200',
    'application/json',
    [
      ['APPOINTMENTS_PAGE_FIRST', APPOINTMENTS_PAGE_FIRST],
      ['APPOINTMENTS_PAGE_LAST', APPOINTMENTS_PAGE_LAST],
      ['APPOINTMENTS_PAGE_ONLY', APPOINTMENTS_PAGE_ONLY],
      ['APPOINTMENTS_PAGE_EMPTY', APPOINTMENTS_PAGE_EMPTY],
    ],
  ],
  ['get', MINE, '400', 'application/problem+json', [['PROBLEM_INVALID_APPOINTMENT_REQUEST', PROBLEM_INVALID_APPOINTMENT_REQUEST]]],
  [
    'get',
    ONE,
    '200',
    'application/json',
    [
      ['APPOINTMENT_BOOKED', APPOINTMENT_BOOKED],
      ['APPOINTMENT_CANCELLED_BY_DONOR', APPOINTMENT_CANCELLED_BY_DONOR],
      ['APPOINTMENT_CANCELLED_POINT_CLOSED (slotId null)', APPOINTMENT_CANCELLED_POINT_CLOSED],
      ['APPOINTMENT_CANCELLED_RESCHEDULED', APPOINTMENT_CANCELLED_RESCHEDULED],
      ['APPOINTMENT_COMPLETED', APPOINTMENT_COMPLETED],
      ['APPOINTMENT_NO_SHOW', APPOINTMENT_NO_SHOW],
    ],
  ],
  ['get', ONE, '400', 'application/problem+json', [['PROBLEM_INVALID_APPOINTMENT_REQUEST', PROBLEM_INVALID_APPOINTMENT_REQUEST]]],
  ['get', ONE, '404', 'application/problem+json', [['PROBLEM_APPOINTMENT_NOT_FOUND', PROBLEM_APPOINTMENT_NOT_FOUND]]],
  ['put', ONE, '200', 'application/json', [['APPOINTMENT_MOVED', APPOINTMENT_MOVED]]],
  ['put', ONE, '400', 'application/problem+json', [['PROBLEM_INVALID_APPOINTMENT_REQUEST', PROBLEM_INVALID_APPOINTMENT_REQUEST]]],
  ['put', ONE, '404', 'application/problem+json', [['PROBLEM_APPOINTMENT_NOT_FOUND', PROBLEM_APPOINTMENT_NOT_FOUND], ['PROBLEM_SLOT_NOT_FOUND', PROBLEM_SLOT_NOT_FOUND]]],
  ['put', ONE, '409', 'application/problem+json', [['PROBLEM_SLOT_FULL', PROBLEM_SLOT_FULL], ['PROBLEM_ALREADY_BOOKED', PROBLEM_ALREADY_BOOKED], ['PROBLEM_NOT_BOOKABLE_STATE', PROBLEM_NOT_BOOKABLE_STATE]]],
  ['put', ONE, '412', 'application/problem+json', [['PROBLEM_STALE_APPOINTMENT', PROBLEM_STALE_APPOINTMENT]]],
  ['put', ONE, '422', 'application/problem+json', [['PROBLEM_NOT_ELIGIBLE', PROBLEM_NOT_ELIGIBLE], ['PROBLEM_APPOINTMENT_POINT_CLOSED', PROBLEM_APPOINTMENT_POINT_CLOSED], ['PROBLEM_SLOT_IN_THE_PAST', PROBLEM_SLOT_IN_THE_PAST]]],
  ['put', ONE, '428', 'application/problem+json', [['PROBLEM_APPOINTMENT_IF_MATCH_REQUIRED', PROBLEM_APPOINTMENT_IF_MATCH_REQUIRED]]],
  ['put', ONE, '503', 'application/problem+json', [['PROBLEM_APPOINTMENT_BUSY', PROBLEM_APPOINTMENT_BUSY]]],
  ['delete', ONE, '400', 'application/problem+json', [['PROBLEM_INVALID_APPOINTMENT_REQUEST', PROBLEM_INVALID_APPOINTMENT_REQUEST]]],
  ['delete', ONE, '404', 'application/problem+json', [['PROBLEM_APPOINTMENT_NOT_FOUND', PROBLEM_APPOINTMENT_NOT_FOUND]]],
  ['delete', ONE, '409', 'application/problem+json', [['PROBLEM_NOT_BOOKABLE_STATE', PROBLEM_NOT_BOOKABLE_STATE]]],
  ['delete', ONE, '422', 'application/problem+json', [['PROBLEM_SLOT_IN_THE_PAST', PROBLEM_SLOT_IN_THE_PAST]]],
  ['delete', ONE, '503', 'application/problem+json', [['PROBLEM_APPOINTMENT_BUSY', PROBLEM_APPOINTMENT_BUSY]]],
];

describe('the appointments operations the client calls are documented', () => {
  it('documents POST and GET /me and GET, PUT and DELETE /{id}', () => {
    // GET on the collection is the staff intake list (YAW-240); the donor client only calls POST.
    expect(Object.keys(spec.paths?.[COLLECTION] ?? {}).sort()).toEqual(['get', 'post']);
    expect(Object.keys(spec.paths?.[MINE] ?? {})).toEqual(['get']);
    expect(Object.keys(spec.paths?.[ONE] ?? {}).sort()).toEqual(['delete', 'get', 'put']);
  });

  it('builds the methods and the paths the snapshot documents', async () => {
    const request = vi.fn<(path: string, options?: { method?: string }) => Promise<{ status: number; data: undefined }>>(() => Promise.resolve({ status: 200, data: undefined }));
    const api = { request } as unknown as ApiClient;

    await bookAppointment(api, 'slot', IDEMPOTENCY_KEY);
    await listMyAppointments(api);
    await getAppointment(api, 'some-id');
    await rescheduleAppointment(api, 'some-id', 'slot', '"0"');
    await cancelAppointment(api, 'some-id');

    const calls = request.mock.calls.map(([path, options]) => [new URL(path, 'http://gateway').pathname, options?.method ?? 'GET']);
    expect(calls).toEqual([
      [COLLECTION, 'POST'],
      [MINE, 'GET'],
      [ONE.replace('{id}', 'some-id'), 'GET'],
      [ONE.replace('{id}', 'some-id'), 'PUT'],
      [ONE.replace('{id}', 'some-id'), 'DELETE'],
    ]);
  });

  it('documents exactly the statuses the client handles, so a new one is noticed', () => {
    const statuses = (operation: typeof book) => Object.keys(operation.responses ?? {}).sort();

    expect(statuses(book)).toEqual(['201', '400', '401', '403', '404', '409', '422', '503']);
    expect(statuses(mine)).toEqual(['200', '400', '401', '403']);
    expect(statuses(read)).toEqual(['200', '400', '401', '403', '404']);
    expect(statuses(move)).toEqual(['200', '400', '401', '403', '404', '409', '412', '422', '428', '503']);
    expect(statuses(cancel)).toEqual(['204', '400', '401', '403', '404', '409', '422', '503']);
  });

  it('answers 401 and 403 of every operation without a body', () => {
    for (const operation of [book, mine, read, move, cancel]) {
      expect(operation.responses?.['401']?.content).toBeUndefined();
      expect(operation.responses?.['403']?.content).toBeUndefined();
    }
  });

  it('answers DELETE 204 without a body', () => {
    expect(cancel.responses?.['204']?.content).toBeUndefined();
  });
});

describe('the headers and the bodies the client sends', () => {
  it('requires Idempotency-Key on POST, 8 to 64 characters of the set the client generates', () => {
    const parameter = parameterOf(spec, book, 'header', 'Idempotency-Key');

    expect(parameter.required).toBe(true);
    expect(parameter.schema).toMatchObject({ type: 'string', minLength: 8, maxLength: 64, pattern: IDEMPOTENCY_KEY_PATTERN.source });
  });

  it('accepts the key the client sends, and a generated UUID', () => {
    const { pattern } = parameterOf(spec, book, 'header', 'Idempotency-Key').schema;

    expect(new RegExp(pattern ?? '').test(IDEMPOTENCY_KEY)).toBe(true);
  });

  it('requires If-Match on PUT, as the client always sends it, and not on DELETE', () => {
    expect(parameterOf(spec, move, 'header', 'If-Match')).toMatchObject({ required: true, schema: { type: 'string' } });
    expect(move.parameters?.some((parameter) => parameter.in === 'header' && parameter.name === 'Idempotency-Key')).toBe(false);
    expect(cancel.parameters?.some((parameter) => parameter.in === 'header')).toBe(false);
  });

  it('takes an id in the path that is a uuid', () => {
    for (const operation of [read, move, cancel]) {
      expect(parameterOf(spec, operation, 'path', 'id').schema).toMatchObject({ format: 'uuid' });
    }
  });

  it('takes the AppointmentRequest as JSON in POST and PUT, and nothing in DELETE', () => {
    expect(resolveSchema(spec, requestSchemaOf(book, 'application/json'))).toBe(schemas.AppointmentRequest);
    expect(resolveSchema(spec, requestSchemaOf(move, 'application/json'))).toBe(schemas.AppointmentRequest);
    expect(cancel.requestBody).toBeUndefined();
  });

  it('requires the slotId, a uuid, and nothing else', () => {
    expect(schemas.AppointmentRequest.required).toEqual(['slotId']);
    expect(propertiesOf('AppointmentRequest')).toMatchObject({ slotId: { type: 'string', format: 'uuid' } });
    expect(Object.keys(propertiesOf('AppointmentRequest'))).toEqual(['slotId']);
  });

  it('validates the bodies of the fixtures', () => {
    for (const body of [APPOINTMENT_REQUEST, APPOINTMENT_REQUEST_OTHER_SLOT]) {
      expect(validateAgainstSchema(spec, 'AppointmentRequest', body)).toEqual([]);
    }
  });

  it('takes page and size of the list, with the limits and defaults the client relies on', () => {
    expect(parameterOf(spec, mine, 'query', 'size').schema).toMatchObject({ type: 'integer', minimum: 1, maximum: 50, default: 20 });
    expect(parameterOf(spec, mine, 'query', 'page').schema).toMatchObject({ type: 'integer', minimum: 0, default: 0 });
  });

  it('defaults to the page and size the API defaults to', async () => {
    const request = vi.fn<(path: string) => Promise<{ status: number; data: undefined }>>(() => Promise.resolve({ status: 200, data: undefined }));
    await listMyAppointments({ request } as unknown as ApiClient);

    const query = new URL(request.mock.calls[0][0], 'http://gateway').searchParams;
    expect(Number(query.get('page'))).toBe(parameterOf(spec, mine, 'query', 'page').schema.default);
    expect(Number(query.get('size'))).toBe(parameterOf(spec, mine, 'query', 'size').schema.default);
  });
});

describe('the answers the client reads', () => {
  it('answers 201 with the appointment, its ETag and its Location', () => {
    expect(resolveSchema(spec, responseSchemaOf(book, '201', 'application/json'))).toBe(schemas.AppointmentResponse);
    expect(responseHeaderNames(book, '201')).toEqual(expect.arrayContaining(['etag', 'location']));
  });

  it('answers the list with a page, the single read with the appointment and its ETag, and the PUT with a new ETag', () => {
    expect(resolveSchema(spec, responseSchemaOf(mine, '200', 'application/json'))).toBe(schemas.AppointmentPageResponse);
    expect(resolveSchema(spec, responseSchemaOf(read, '200', 'application/json'))).toBe(schemas.AppointmentResponse);
    expect(responseHeaderNames(read, '200')).toContain('etag');
    expect(resolveSchema(spec, responseSchemaOf(move, '200', 'application/json'))).toBe(schemas.AppointmentResponse);
    expect(responseHeaderNames(move, '200')).toContain('etag');
  });

  it.each(DOCUMENTED_CODES.map(([method, path, status]) => ({ method, path, status })))(
    'answers $method $path $status with a problem',
    ({ method, path, status }) => {
      const operation = operationOf(spec, method, path);

      expect(resolveSchema(spec, responseSchemaOf(operation, status, 'application/problem+json'))).toBe(schemas.Problem);
    },
  );

  it.each(DOCUMENTED_CODES.map(([method, path, status, codes]) => ({ method, path, status, codes })))(
    'names the codes $codes in the description of $method $path $status',
    ({ method, path, status, codes }) => {
      const description = operationOf(spec, method, path).responses?.[status]?.description ?? '';

      for (const code of codes) expect(description, code).toContain(`\`${code}\``);
    },
  );

  it('declares Retry-After, in seconds, on the 409 of POST and on every 503', () => {
    for (const [operation, status] of [
      [book, '409'],
      [book, '503'],
      [move, '503'],
      [cancel, '503'],
    ] as const) {
      expect(responseHeaderNames(operation, status), status).toContain('retry-after');
      expect(operation.responses?.[status]?.headers?.['Retry-After']?.schema).toMatchObject({ type: 'integer', format: 'int32' });
    }
  });

  it('describes `Retry-After: 5` for donor-not-ready, the delay the client waits at most a few times', () => {
    expect((book as { description?: string }).description).toContain('`donor-not-ready` with `Retry-After: 5`');
  });

  it('gives nextEligibleDate as a local date on the Problem, for not-eligible only', () => {
    expect(propertiesOf('Problem').nextEligibleDate).toMatchObject({ type: 'string', format: 'date' });
    expect(propertiesOf('Problem').nextEligibleDate?.description).toContain('`not-eligible` only');
  });

  it('is read by the client from each problem code the contract documents (no code falls to "unknown")', () => {
    const codes = new Set(DOCUMENTED_CODES.flatMap(([, , , names]) => names));

    for (const code of codes) {
      const failure = appointmentFailure(new ApiError(409, { type: `https://yawar.ec/problems/${code}`, title: 't', status: 409, detail: 'd' }));
      expect(failure.kind, code).not.toBe('unknown');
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

  it('serves a problem whose code is the one its name says', () => {
    expect(problemCode(PROBLEM_SLOT_FULL.type)).toBe('slot-full');
    expect(problemCode(PROBLEM_NOT_BOOKABLE_STATE.type)).toBe('appointment-not-bookable-state');
    expect(problemCode(PROBLEM_KEY_REUSED.type)).toBe('idempotency-key-reused');
    expect(PROBLEM_NOT_ELIGIBLE.nextEligibleDate).toBe('2027-03-04');
    expect(PROBLEM_NOT_ELIGIBLE_NO_DATE).not.toHaveProperty('nextEligibleDate');
  });

  it('covers every status and every cancel reason of the enums in at least one appointment', () => {
    const all = APPOINTMENTS_PAGE_ONLY.items;

    expect(new Set(all.map((item) => item.status))).toEqual(new Set(APPOINTMENT_STATUSES));
    expect(new Set(all.map((item) => item.cancelReason).filter(Boolean))).toEqual(new Set(CANCEL_REASONS));
    expect(all.some((item) => item.slotId === null)).toBe(true);
  });
});

describe('what the client reads and models', () => {
  it.each(Object.entries(CLIENT_READS))('the backend still declares what the client reads of %s', (name, { always, optional }) => {
    expect(Object.keys(propertiesOf(name)), name).toEqual(expect.arrayContaining([...always, ...optional]));
  });

  it.each(Object.entries(MODELED))('the client models every member the backend declares of %s, and no other', (name, members) => {
    expect(Object.keys(propertiesOf(name)).sort(), name).toEqual(Object.keys(members).sort());
  });

  // The snapshot declares NO `required` list for the response schemas: for the schema every member of an appointment and of a
  // page is optional, so the contract does not guarantee that the members the client always reads (CLIENT_READS.always) are
  // present. What is pinned instead is the fact itself: when the backend adds a list, this fails and the list must be compared
  // with CLIENT_READS.always (and the optional members of the types reconsidered). The open question is in contracts/README.md.
  it.each(['AppointmentResponse', 'AppointmentPageResponse'])('declares no required list for %s, so the contract does not guarantee what the client reads', (name) => {
    expect(schemas[name], name).toBeDefined();
    expect(schemas[name].required, name).toBeUndefined();
  });

  it('does declare what the client must send: the slot of a booking or a move', () => {
    expect(schemas.AppointmentRequest.required).toEqual([...CLIENT_READS.AppointmentRequest.always]);
  });

  it('serves every member the client always reads in each fixture', () => {
    for (const item of APPOINTMENTS_PAGE_ONLY.items) {
      expect(Object.keys(item), item.id).toEqual(expect.arrayContaining([...CLIENT_READS.AppointmentResponse.always]));
    }
    expect(Object.keys(APPOINTMENTS_PAGE_FIRST)).toEqual(expect.arrayContaining([...CLIENT_READS.AppointmentPageResponse.always]));
  });

  it('keeps the enum values of the API and of the client equal, so an added or removed value fails here', () => {
    expect(propertiesOf('AppointmentResponse').status?.enum).toEqual([...APPOINTMENT_STATUSES]);
    expect(propertiesOf('AppointmentResponse').cancelReason?.enum).toEqual([...CANCEL_REASONS]);
  });

  it('allows a null cancelReason and a null slotId in the type, as the client reads them', () => {
    expect(propertiesOf('AppointmentResponse').cancelReason?.type).toEqual(['string', 'null']);
    expect(propertiesOf('AppointmentResponse').slotId?.type).toEqual(['string', 'null']);
  });

  it('keeps the members of Problem the client reads, with the ones the appointments add', () => {
    const problem: ProblemDetail = PROBLEM_NOT_ELIGIBLE;

    expect(Object.keys(propertiesOf('Problem'))).toEqual(expect.arrayContaining(['type', 'title', 'detail', 'status', 'nextEligibleDate']));
    expect(problem.nextEligibleDate).toBeDefined();
  });
});

describe('a broken fixture fails the contract', () => {
  const clone = <T>(value: T): T => structuredClone(value);

  it('fails when a field is renamed or removed', () => {
    const renamed = clone(APPOINTMENT_BOOKED) as unknown as Record<string, unknown>;
    renamed.puntoNombre = renamed.pointName;
    delete renamed.pointName;

    expect(validateAgainstSchema(spec, 'AppointmentResponse', renamed)).toContain('$.puntoNombre: not declared by the schema');
  });

  it('fails when a nested item of a page is renamed', () => {
    const page = clone(APPOINTMENTS_PAGE_FIRST) as unknown as { items: Record<string, unknown>[] };
    page.items[0].inicio = page.items[0].startsAt;
    delete page.items[0].startsAt;

    expect(validateAgainstSchema(spec, 'AppointmentPageResponse', page)).toContain('$.items[0].inicio: not declared by the schema');
  });

  it('fails when a status or a cancel reason is not in the enum', () => {
    const appointment = { ...clone(APPOINTMENT_CANCELLED_BY_DONOR), status: 'PENDING', cancelReason: 'SYSTEM' };

    expect(validateAgainstSchema(spec, 'AppointmentResponse', appointment)).toEqual(
      expect.arrayContaining([expect.stringContaining('$.status: "PENDING" is not one of'), expect.stringContaining('$.cancelReason: "SYSTEM" is not one of')]),
    );
  });

  it('fails when an id or a date has the wrong format', () => {
    const appointment = { ...clone(APPOINTMENT_BOOKED), id: 'not-a-uuid', startsAt: '14/12/2026 08:00' };

    expect(validateAgainstSchema(spec, 'AppointmentResponse', appointment)).toEqual(expect.arrayContaining(['$.id: not a uuid', '$.startsAt: not a date-time']));
  });

  it('fails when a body has no slotId, a slotId that is not a uuid, or another member', () => {
    expect(validateAgainstSchema(spec, 'AppointmentRequest', {})).toContain('$.slotId: required but missing');
    expect(validateAgainstSchema(spec, 'AppointmentRequest', { slotId: 'x' })).toContain('$.slotId: not a uuid');
    expect(validateAgainstSchema(spec, 'AppointmentRequest', { slotId: APPOINTMENT_REQUEST.slotId, pointId: 'p' })).toContain('$.pointId: not declared by the schema');
  });

  it('fails when nextEligibleDate is not a date, or a problem has no type', () => {
    const notDate = { ...clone(PROBLEM_NOT_ELIGIBLE), nextEligibleDate: '04/03/2027' };
    const typeless = clone(PROBLEM_SLOT_FULL) as Partial<typeof PROBLEM_SLOT_FULL>;
    delete typeless.type;

    expect(validateAgainstSchema(spec, 'Problem', notDate)).toContain('$.nextEligibleDate: not a date (yyyy-mm-dd)');
    expect(validateAgainstSchema(spec, 'Problem', typeless)).toContain('$.type: required but missing');
  });

  it('fails an Idempotency-Key the API would refuse', () => {
    const { pattern } = parameterOf(spec, book, 'header', 'Idempotency-Key').schema;

    for (const key of ['short', 'has space in it', 'a'.repeat(65), '']) expect(new RegExp(pattern ?? '').test(key), key).toBe(false);
  });
});
