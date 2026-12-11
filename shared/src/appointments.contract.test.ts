import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient, ProblemDetail } from './api';
import {
  DAYS_OF_WEEK,
  getDonationPoint,
  listDonationPoints,
  POINT_STATUSES,
  POINT_TYPES,
  type FreeSlot,
  type PointPageResponse,
  type PointResponse,
  type PointSchedule,
} from './points';
import { POINT_FIXED, POINT_TEMPORARY, POINTS_PAGE_FIRST, PROBLEM_INVALID_REQUEST } from './testing/appointmentsFixtures';
import { CONTRACT_FIXTURES, OPERATION_FIXTURES, POINT_PATH, POINTS_PATH } from './testing/contractFixtures';
import {
  assertSupportedDocument,
  operationOf,
  parameterOf,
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
  PointSchedule: { always: ['dayOfWeek', 'opens', 'closes'], optional: [] } satisfies Reads<PointSchedule>,
  FreeSlot: { always: ['id', 'startsAt', 'free'], optional: [] } satisfies Reads<FreeSlot>,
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

describe('the fixtures satisfy the ms-appointments OpenAPI snapshot', () => {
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
