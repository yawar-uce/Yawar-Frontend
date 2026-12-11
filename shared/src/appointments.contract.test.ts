import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  CONTRACT_FIXTURES,
  POINT_FIXED,
  POINT_TEMPORARY,
  POINTS_PAGE_FIRST,
  PROBLEM_INVALID_REQUEST,
} from './testing/appointmentsFixtures';
import {
  validateAgainstSchema,
  validateSchema,
  type OpenApiDocument,
  type OpenApiSchema,
} from './testing/openapiSchema';

// Contract test (YAW-238): the payloads the unit tests and the simulated API serve are validated against the snapshot of
// the backend's OpenAPI (contracts/ms-appointments.openapi.yaml; scripts/check-contracts.mjs keeps it equal to the backend
// file). A field renamed, retyped or removed by the backend changes the snapshot and fails here, in the pull request.
const { load } = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown };
const spec = load(readFileSync(new URL('../../contracts/ms-appointments.openapi.yaml', import.meta.url), 'utf8')) as OpenApiDocument;
const schemas = spec.components?.schemas ?? {};

/** The members of each schema the client reads: they must stay declared by the backend and present in the fixtures. */
const CLIENT_READS: Record<string, string[]> = {
  PointPageResponse: ['page', 'size', 'hasNext', 'items'],
  PointResponse: ['id', 'name', 'address', 'lat', 'lon', 'type', 'status', 'schedules', 'freeSlots'],
  PointSchedule: ['dayOfWeek', 'opens', 'closes'],
  FreeSlot: ['id', 'startsAt', 'capacity', 'free'],
  Problem: ['type', 'title', 'status', 'detail'],
};

describe('the fixtures satisfy the ms-appointments OpenAPI snapshot', () => {
  it.each(CONTRACT_FIXTURES.map(([schemaName, payload, label]) => ({ schemaName, payload, label })))('$label is a valid $schemaName', ({ schemaName, payload, label }) => {
    expect(validateAgainstSchema(spec, schemaName, payload), label).toEqual([]);
  });

  it.each(Object.entries(CLIENT_READS))('the backend still declares what the client reads of %s', (name, members) => {
    expect(Object.keys(schemas[name]?.properties ?? {}), name).toEqual(expect.arrayContaining(members));
  });

  it('serves every member the client reads in each point and slot fixture', () => {
    const points = [POINT_FIXED, POINT_TEMPORARY, ...POINTS_PAGE_FIRST.items];
    for (const point of points) {
      expect(Object.keys(point), point.name).toEqual(expect.arrayContaining(CLIENT_READS.PointResponse));
      for (const schedule of point.schedules) expect(Object.keys(schedule)).toEqual(expect.arrayContaining(CLIENT_READS.PointSchedule));
      for (const slot of point.freeSlots) expect(Object.keys(slot)).toEqual(expect.arrayContaining(CLIENT_READS.FreeSlot));
    }
    expect(Object.keys(POINTS_PAGE_FIRST)).toEqual(expect.arrayContaining(CLIENT_READS.PointPageResponse));
    expect(Object.keys(PROBLEM_INVALID_REQUEST)).toEqual(expect.arrayContaining(CLIENT_READS.Problem));
  });

  it('names the schemas of the snapshot the fixtures use', () => {
    for (const [schemaName] of CONTRACT_FIXTURES) expect(schemas[schemaName], schemaName).toBeDefined();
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

describe('the validator', () => {
  const doc: OpenApiDocument = {
    components: { schemas: { Item: { type: 'object', properties: { n: { type: 'integer', minimum: 1, maximum: 3 } } } } },
  };

  it('accepts a null only where the type list allows it', () => {
    const nullable: OpenApiSchema = { type: ['string', 'null'] };

    expect(validateSchema(doc, nullable, null)).toEqual([]);
    expect(validateSchema(doc, { type: 'string' }, null)).toEqual(['$: expected string, got null']);
  });

  it('checks ranges, lengths, item counts, patterns, uris and date-times', () => {
    expect(validateSchema(doc, { $ref: '#/components/schemas/Item' }, { n: 4 })).toEqual(['$.n: above 3']);
    expect(validateSchema(doc, { $ref: '#/components/schemas/Item' }, { n: 0 })).toEqual(['$.n: below 1']);
    expect(validateSchema(doc, { type: 'string', minLength: 2, maxLength: 3 }, 'a')).toEqual(['$: shorter than 2']);
    expect(validateSchema(doc, { type: 'string', minLength: 2, maxLength: 3 }, 'abcd')).toEqual(['$: longer than 3']);
    expect(validateSchema(doc, { type: 'array', minItems: 1, items: { type: 'string' } }, [])).toEqual(['$: fewer than 1 items']);
    expect(validateSchema(doc, { type: 'array', maxItems: 1 }, [1, 2])).toEqual(['$: more than 1 items']);
    expect(validateSchema(doc, { type: 'string', pattern: '^a+$' }, 'b')).toEqual(['$: does not match ^a+$']);
    expect(validateSchema(doc, { type: 'string', format: 'uri' }, 'no uri')).toEqual(['$: not a uri']);
    expect(validateSchema(doc, { type: 'string', format: 'uri' }, 'https://yawar.ec/p')).toEqual([]);
    expect(validateSchema(doc, { type: 'string', format: 'date-time' }, '2026-12-14 08:00')).toEqual(['$: not a date-time']);
    expect(validateSchema(doc, { type: 'string', format: 'date-time' }, '2026-12-14T08:00:00-05:00')).toEqual([]);
    expect(validateSchema(doc, { type: 'integer', format: 'int32' }, 2 ** 31)).toEqual(['$: not an int32']);
    expect(validateSchema(doc, { type: 'integer' }, 1.5)).toEqual(['$: expected integer, got number']);
    expect(validateSchema(doc, { type: 'number' }, 2)).toEqual([]);
  });

  it('allows extra members only when the schema says so', () => {
    expect(validateSchema(doc, { type: 'object', additionalProperties: true }, { x: 1 })).toEqual([]);
    expect(validateSchema(doc, { type: 'object', additionalProperties: { type: 'string' } }, { x: 1 })).toEqual([
      '$.x: expected string, got integer',
    ]);
    expect(validateSchema(doc, { type: 'object' }, { x: 1 })).toEqual(['$.x: not declared by the schema']);
  });

  it('fails loudly on a reference it cannot resolve', () => {
    expect(() => validateSchema(doc, { $ref: '#/components/schemas/Missing' }, {})).toThrow('Unresolved reference');
    expect(() => validateSchema(doc, { $ref: 'http://elsewhere/x' }, {})).toThrow('Unresolved reference');
  });
});
