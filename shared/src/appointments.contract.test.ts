import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient, ProblemDetail } from './api';
import {
  closeDonationPoint,
  createDonationPoint,
  DAYS_OF_WEEK,
  getDonationPoint,
  listDonationPoints,
  POINT_STATUSES,
  POINT_TYPES,
  toUpdatePointRequest,
  updateDonationPoint,
  type CreatePointRequest,
  type FreeSlot,
  type PointPageResponse,
  type PointResponse,
  type PointSchedule,
  type UpdatePointRequest,
} from './points';
import {
  POINT_CLOSED,
  POINT_CREATE_FIXED,
  POINT_FIXED,
  POINT_TEMPORARY,
  POINT_UPDATE,
  POINTS_PAGE_FIRST,
  PROBLEM_INVALID_REQUEST,
} from './testing/appointmentsFixtures';
import { CONTRACT_FIXTURES, OPERATION_FIXTURES, POINT_PATH, POINTS_PATH, REQUEST_FIXTURES } from './testing/contractFixtures';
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

// Contract test (YAW-238): the payloads the unit tests and the simulated API serve are validated against the snapshot of
// the backend's OpenAPI (contracts/ms-appointments.openapi.yaml; scripts/check-contracts.mjs keeps it equal to the backend
// file). A field renamed, retyped or removed by the backend changes the snapshot and fails here, in the pull request.
// CONTRACT_SNAPSHOT points the test at another copy of the file (to try what a change of the contract does).
const { load } = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown };
const snapshot = process.env.CONTRACT_SNAPSHOT ?? new URL('../../contracts/ms-appointments.openapi.yaml', import.meta.url);
const spec = load(readFileSync(snapshot, 'utf8')) as OpenApiDocument;
const schemas = spec.components?.schemas ?? {};

const listOperation = operationOf(spec, 'get', POINTS_PATH);
const oneOperation = operationOf(spec, 'get', POINT_PATH);
const createOperation = operationOf(spec, 'post', POINTS_PATH);
const updateOperation = operationOf(spec, 'put', POINT_PATH);

/**
 * Every member of the types the client declares, as the compiler sees them: adding or removing a member of an interface
 * stops this file from compiling until the list follows. The backend's schemas must declare exactly these members, so a
 * property the backend adds is noticed and decided on (model it, or leave it out on purpose here).
 */
const MODELED = {
  PointPageResponse: { page: true, size: true, hasNext: true, items: true } satisfies Record<keyof PointPageResponse, true>,
  PointResponse: {
    id: true,
    name: true,
    address: true,
    lat: true,
    lon: true,
    type: true,
    status: true,
    validFrom: true,
    validTo: true,
    schedules: true,
    freeSlots: true,
  } satisfies Record<keyof PointResponse, true>,
  PointSchedule: {
    dayOfWeek: true,
    opens: true,
    closes: true,
    slotMinutes: true,
    capacity: true,
  } satisfies Record<keyof PointSchedule, true>,
  FreeSlot: { id: true, startsAt: true, capacity: true, free: true } satisfies Record<keyof FreeSlot, true>,
  CreatePointRequest: {
    name: true,
    address: true,
    lat: true,
    lon: true,
    type: true,
    validFrom: true,
    validTo: true,
    schedules: true,
  } satisfies Record<keyof CreatePointRequest, true>,
  UpdatePointRequest: {
    name: true,
    address: true,
    lat: true,
    lon: true,
    status: true,
    validFrom: true,
    validTo: true,
    schedules: true,
  } satisfies Record<keyof UpdatePointRequest, true>,
  Problem: {
    type: true,
    title: true,
    status: true,
    detail: true,
    instance: true,
    fields: true,
    reason: true,
    nextEligibleDate: true,
  } satisfies Record<keyof ProblemDetail, true>,
};

interface Reads<T> {
  /** Members the code reads from every payload. */
  always: ReadonlyArray<keyof T & string>;
  /** Members read when present: absent or null is a state the code handles. */
  optional: ReadonlyArray<keyof T & string>;
}

/** What the client (shared and web) actually reads of each schema: they must stay declared by the backend. */
const CLIENT_READS = {
  PointPageResponse: { always: ['page', 'hasNext', 'items'], optional: [] } satisfies Reads<PointPageResponse>,
  PointResponse: {
    always: ['id', 'name', 'address', 'lat', 'lon', 'type', 'schedules', 'freeSlots'],
    optional: ['validFrom', 'validTo'],
  } satisfies Reads<PointResponse>,
  // The point screens and the edit form read and write every member of a window; the API makes the last two optional.
  PointSchedule: { always: ['dayOfWeek', 'opens', 'closes'], optional: ['slotMinutes', 'capacity'] } satisfies Reads<PointSchedule>,
  FreeSlot: { always: ['id', 'startsAt', 'free'], optional: [] } satisfies Reads<FreeSlot>,
  // What staff send: every member, the dates only for a TEMPORARY point.
  CreatePointRequest: {
    always: ['name', 'address', 'lat', 'lon', 'type', 'schedules'],
    optional: ['validFrom', 'validTo'],
  } satisfies Reads<CreatePointRequest>,
  UpdatePointRequest: {
    always: ['name', 'address', 'lat', 'lon', 'schedules'],
    optional: ['status', 'validFrom', 'validTo'],
  } satisfies Reads<UpdatePointRequest>,
  Problem: {
    always: ['type', 'title', 'detail'],
    optional: ['fields', 'reason', 'nextEligibleDate'],
  } satisfies Reads<ProblemDetail>,
};

const propertiesOf = (name: string) => schemas[name]?.properties ?? {};

describe('the snapshot', () => {
  it('uses only the schema keywords the validator implements (an unsupported one would be ignored silently)', () => {
    expect(() => assertSupportedDocument(spec)).not.toThrow();
  });
});

describe('the operations the client calls are documented', () => {
  it('documents GET /api/v1/donation-points and GET /api/v1/donation-points/{id}', () => {
    expect(Object.keys(spec.paths ?? {})).toEqual(expect.arrayContaining([POINTS_PATH, POINT_PATH]));
    expect(Object.keys(spec.paths?.[POINTS_PATH] ?? {})).toContain('get');
    expect(Object.keys(spec.paths?.[POINT_PATH] ?? {})).toContain('get');
  });

  it('builds the paths the snapshot documents', async () => {
    const request = vi.fn<(path: string) => Promise<{ status: number; data: undefined }>>(() => Promise.resolve({ status: 200, data: undefined }));
    const api = { request } as unknown as ApiClient;

    await listDonationPoints(api);
    await getDonationPoint(api, 'some-id');

    const [listed, fetched] = request.mock.calls.map(([path]) => path);
    expect(new URL(listed, 'http://gateway').pathname).toBe(POINTS_PATH);
    expect(fetched).toBe(POINT_PATH.replace('{id}', 'some-id'));
  });

  it('answers a page of points on 200 and a problem on 400', () => {
    expect(resolveSchema(spec, responseSchemaOf(listOperation, '200', 'application/json'))).toBe(schemas.PointPageResponse);
    expect(resolveSchema(spec, responseSchemaOf(listOperation, '400', 'application/problem+json'))).toBe(schemas.Problem);
  });

  it('answers a point on 200 and a problem on 404', () => {
    expect(resolveSchema(spec, responseSchemaOf(oneOperation, '200', 'application/json'))).toBe(schemas.PointResponse);
    expect(resolveSchema(spec, responseSchemaOf(oneOperation, '404', 'application/problem+json'))).toBe(schemas.Problem);
  });

  it('takes page and size, with the limits and the defaults the client relies on', () => {
    const size = parameterOf(spec, listOperation, 'query', 'size').schema;
    const page = parameterOf(spec, listOperation, 'query', 'page').schema;

    expect(size).toMatchObject({ type: 'integer', minimum: 1, maximum: 50, default: 20 });
    expect(page).toMatchObject({ type: 'integer', minimum: 0, default: 0 });
  });

  it('defaults to the page and size the API defaults to', async () => {
    const request = vi.fn<(path: string) => Promise<{ status: number; data: undefined }>>(() => Promise.resolve({ status: 200, data: undefined }));
    await listDonationPoints({ request } as unknown as ApiClient);

    const query = new URL(request.mock.calls[0][0], 'http://gateway').searchParams;
    expect(Number(query.get('page'))).toBe(parameterOf(spec, listOperation, 'query', 'page').schema.default);
    expect(Number(query.get('size'))).toBe(parameterOf(spec, listOperation, 'query', 'size').schema.default);
  });

  it('declares the ETag header the client reads on the single point', () => {
    expect(responseHeaderNames(oneOperation, '200')).toContain('etag');
  });
});

describe('the operations staff call to manage points are documented', () => {
  it('documents POST /api/v1/donation-points and PUT /api/v1/donation-points/{id}', () => {
    expect(Object.keys(spec.paths?.[POINTS_PATH] ?? {})).toContain('post');
    expect(Object.keys(spec.paths?.[POINT_PATH] ?? {})).toContain('put');
  });

  it('builds the method, the path and the headers the snapshot documents', async () => {
    const request = vi.fn<(path: string, options?: { method?: string; headers?: Record<string, string> }) => Promise<{ status: number; data: undefined }>>(() =>
      Promise.resolve({ status: 200, data: undefined }),
    );
    const api = { request } as unknown as ApiClient;

    await createDonationPoint(api, POINT_CREATE_FIXED);
    await updateDonationPoint(api, 'some-id', POINT_UPDATE, '"1"');
    await closeDonationPoint(api, POINT_FIXED, '"1"');

    const [created, updated, closed] = request.mock.calls;
    expect([created[0], created[1]?.method]).toEqual([POINTS_PATH, 'POST']);
    expect([updated[0], updated[1]?.method]).toEqual([POINT_PATH.replace('{id}', 'some-id'), 'PUT']);
    expect([closed[0], closed[1]?.method]).toEqual([POINT_PATH.replace('{id}', POINT_FIXED.id), 'PUT']);
    expect(updated[1]?.headers).toEqual({ 'If-Match': '"1"' });
    expect(closed[1]?.headers).toEqual({ 'If-Match': '"1"' });
  });

  it('takes the request bodies the client sends, as JSON', () => {
    expect(resolveSchema(spec, requestSchemaOf(createOperation, 'application/json'))).toBe(schemas.CreatePointRequest);
    expect(resolveSchema(spec, requestSchemaOf(updateOperation, 'application/json'))).toBe(schemas.UpdatePointRequest);
  });

  it('requires If-Match on the PUT, as the client always sends it', () => {
    expect(parameterOf(spec, updateOperation, 'header', 'If-Match')).toMatchObject({ required: true, schema: { type: 'string' } });
    expect(parameterOf(spec, updateOperation, 'path', 'id').schema).toMatchObject({ format: 'uuid' });
  });

  it('does not let the PUT change the type, and does not ask the POST for a status', () => {
    expect(Object.keys(propertiesOf('UpdatePointRequest'))).not.toContain('type');
    expect(Object.keys(propertiesOf('CreatePointRequest'))).not.toContain('status');
  });

  it('declares the limits the client checks before sending (pointDraft.ts)', () => {
    expect(propertiesOf('CreatePointRequest')).toMatchObject({
      name: { maxLength: 120 },
      address: { maxLength: 250 },
      lat: { minimum: -90, maximum: 90 },
      lon: { minimum: -180, maximum: 180 },
      schedules: { maxItems: 28 },
    });
    expect(propertiesOf('UpdatePointRequest')).toMatchObject({
      name: { maxLength: 120 },
      address: { maxLength: 250 },
      lat: { minimum: -90, maximum: 90 },
      lon: { minimum: -180, maximum: 180 },
      schedules: { maxItems: 28 },
    });
    expect(propertiesOf('PointSchedule')).toMatchObject({
      slotMinutes: { minimum: 5, maximum: 240 },
      capacity: { minimum: 1, maximum: 500 },
    });
    expect(propertiesOf('UpdatePointRequest').status?.enum).toEqual([...POINT_STATUSES]);
    expect(propertiesOf('CreatePointRequest').type?.enum).toEqual([...POINT_TYPES]);
  });

  it('answers 201 with the point and its ETag and Location, 200 with the point and a new ETag', () => {
    expect(resolveSchema(spec, responseSchemaOf(createOperation, '201', 'application/json'))).toBe(schemas.PointResponse);
    expect(responseHeaderNames(createOperation, '201')).toEqual(expect.arrayContaining(['etag', 'location']));
    expect(resolveSchema(spec, responseSchemaOf(updateOperation, '200', 'application/json'))).toBe(schemas.PointResponse);
    expect(responseHeaderNames(updateOperation, '200')).toContain('etag');
  });

  it.each([
    ['POST', createOperation, ['400', '422']],
    ['PUT', updateOperation, ['400', '404', '409', '412', '422', '428']],
  ])('answers the errors of %s with a problem', (_method, operation, statuses) => {
    for (const status of statuses) {
      expect(resolveSchema(spec, responseSchemaOf(operation, status, 'application/problem+json')), status).toBe(schemas.Problem);
    }
  });

  it('documents 403 and 401 without a body for both operations', () => {
    for (const operation of [createOperation, updateOperation]) {
      expect(operation.responses?.['403']?.content).toBeUndefined();
      expect(operation.responses?.['401']?.content).toBeUndefined();
    }
  });
});

describe('the fixtures satisfy the ms-appointments OpenAPI snapshot', () => {
  it.each(REQUEST_FIXTURES.flatMap(({ method, path, mediaType, payloads }) => payloads.map(([label, payload]) => ({ method, path, mediaType, label, payload }))))(
    '$label is a valid body of $method $path',
    ({ method, path, mediaType, label, payload }) => {
      const schema = requestSchemaOf(operationOf(spec, method, path), mediaType);

      expect(validateSchema(spec, schema, payload), label).toEqual([]);
    },
  );

  it('accepts the PUT body that keeps a point as it is, for a fixed, a temporary and a closed point', () => {
    for (const point of [POINT_FIXED, POINT_TEMPORARY, POINT_CLOSED]) {
      expect(validateAgainstSchema(spec, 'UpdatePointRequest', toUpdatePointRequest(point, 'CLOSED')), point.name).toEqual([]);
    }
  });

  it.each(OPERATION_FIXTURES.flatMap(({ method, path, status, mediaType, payloads }) => payloads.map(([label, payload]) => ({ method, path, status, mediaType, label, payload }))))(
    '$label is a valid $method $path $status ($mediaType)',
    ({ method, path, status, mediaType, label, payload }) => {
      const schema = responseSchemaOf(operationOf(spec, method, path), status, mediaType);

      expect(validateSchema(spec, schema, payload), label).toEqual([]);
    },
  );

  it.each(CONTRACT_FIXTURES.map(([schemaName, payload, label]) => ({ schemaName, payload, label })))('$label is a valid $schemaName', ({ schemaName, payload, label }) => {
    expect(validateAgainstSchema(spec, schemaName, payload), label).toEqual([]);
  });

  it('names the schemas of the snapshot the fixtures use', () => {
    for (const [schemaName] of CONTRACT_FIXTURES) expect(schemas[schemaName], schemaName).toBeDefined();
  });
});

describe('what the client reads and models', () => {
  it.each(Object.entries(CLIENT_READS))('the backend still declares what the client reads of %s', (name, { always, optional }) => {
    expect(Object.keys(propertiesOf(name)), name).toEqual(expect.arrayContaining([...always, ...optional]));
  });

  it.each(Object.entries(MODELED))('the client models every member the backend declares of %s, and no other', (name, members) => {
    expect(Object.keys(propertiesOf(name)).sort(), name).toEqual(Object.keys(members).sort());
  });

  it('serves every member the client always reads in each fixture, and each optional member in a fixture of its schema', () => {
    const points = [POINT_FIXED, POINT_TEMPORARY, ...POINTS_PAGE_FIRST.items];
    const has = (name: keyof typeof CLIENT_READS, objects: object[]) => {
      for (const object of objects) expect(Object.keys(object), name).toEqual(expect.arrayContaining([...CLIENT_READS[name].always]));
    };
    has('PointResponse', points);
    has('PointSchedule', points.flatMap((point) => point.schedules));
    has('FreeSlot', points.flatMap((point) => point.freeSlots));
    has('PointPageResponse', [POINTS_PAGE_FIRST]);
    has('Problem', [PROBLEM_INVALID_REQUEST]);

    const present = (objects: object[]) => new Set(objects.flatMap((object) => Object.keys(object)));
    expect([...present(points)]).toEqual(expect.arrayContaining(['validFrom', 'validTo']));
    expect([...present([PROBLEM_INVALID_REQUEST])]).toContain('fields');
  });

  it('keeps the enum values of the API and of the client equal, so an added or removed value fails here', () => {
    expect(propertiesOf('PointResponse').type?.enum).toEqual([...POINT_TYPES]);
    expect(propertiesOf('PointResponse').status?.enum).toEqual([...POINT_STATUSES]);
    expect(propertiesOf('PointSchedule').dayOfWeek?.enum).toEqual([...DAYS_OF_WEEK]);
  });
});

describe('a broken fixture fails the contract', () => {
  const clone = <T>(value: T): T => structuredClone(value);

  it('fails when a field is renamed', () => {
    const renamed: Record<string, unknown> = clone(POINT_FIXED) as unknown as Record<string, unknown>;
    renamed.nombre = renamed.name;
    delete renamed.name;

    const problems = validateAgainstSchema(spec, 'PointResponse', renamed);

    expect(problems).toContain('$.nombre: not declared by the schema');
  });

  it('fails when a nested field is renamed', () => {
    const point = clone(POINT_FIXED) as unknown as { freeSlots: Record<string, unknown>[] };
    point.freeSlots[0].libres = point.freeSlots[0].free;
    delete point.freeSlots[0].free;

    expect(validateAgainstSchema(spec, 'PointResponse', point)).toContain('$.freeSlots[0].libres: not declared by the schema');
  });

  it('fails when a required field is removed', () => {
    const point = clone(POINT_FIXED) as unknown as { schedules: Record<string, unknown>[] };
    delete point.schedules[0].opens;

    expect(validateAgainstSchema(spec, 'PointResponse', point)).toContain('$.schedules[0].opens: required but missing');
  });

  it('fails when a required member of a problem is removed', () => {
    const problem = clone(PROBLEM_INVALID_REQUEST) as Partial<typeof PROBLEM_INVALID_REQUEST>;
    delete problem.type;

    expect(validateAgainstSchema(spec, 'Problem', problem)).toContain('$.type: required but missing');
  });

  it('fails when a PUT body carries the type, which never changes, or a null date', () => {
    const body = { ...clone(POINT_UPDATE), type: 'FIXED', validFrom: null } as unknown as Record<string, unknown>;

    expect(validateAgainstSchema(spec, 'UpdatePointRequest', body)).toEqual(
      expect.arrayContaining(['$.type: not declared by the schema', '$.validFrom: expected string, got null']),
    );
  });

  it('fails when a POST body breaks a limit or misses a required member', () => {
    const body = clone(POINT_CREATE_FIXED) as unknown as Record<string, unknown> & { schedules: Record<string, unknown>[] };
    body.name = 'a'.repeat(121);
    body.lat = 91;
    body.schedules[0].slotMinutes = 4;
    body.schedules[0].capacity = 501;
    delete body.type;

    expect(validateAgainstSchema(spec, 'CreatePointRequest', body)).toEqual(
      expect.arrayContaining([
        '$.name: longer than 120',
        '$.lat: above 90',
        '$.schedules[0].slotMinutes: below 5',
        '$.schedules[0].capacity: above 500',
        '$.type: required but missing',
      ]),
    );
  });

  it('fails when a POST body has more than 28 windows', () => {
    const body = { ...clone(POINT_CREATE_FIXED), schedules: Array.from({ length: 29 }, () => clone(POINT_CREATE_FIXED.schedules[0])) };

    expect(validateAgainstSchema(spec, 'CreatePointRequest', body)).toContain('$.schedules: more than 28 items');
  });

  it('fails when a value has the wrong type, format or enum', () => {
    const point = clone(POINT_FIXED) as unknown as Record<string, unknown>;
    point.id = 'not-a-uuid';
    point.lat = '-0.21';
    point.type = 'PERMANENT';
    point.validFrom = '2026-02-30';

    const problems = validateAgainstSchema(spec, 'PointResponse', point);

    expect(problems).toEqual(
      expect.arrayContaining([
        '$.id: not a uuid',
        '$.lat: expected number, got string',
        expect.stringContaining('$.type: "PERMANENT" is not one of'),
        '$.validFrom: not a date (yyyy-mm-dd)',
      ]),
    );
  });
});
