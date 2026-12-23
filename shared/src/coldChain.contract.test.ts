import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from './api';
import {
  BUCKET_PERIOD_MAX_HOURS,
  COLD_CHAIN_PAGE_SIZE_MAX,
  EXCURSION_PERIOD_MAX_HOURS,
  EXCURSION_STATUSES,
  FRIDGE_COMPONENTS,
  FRIDGE_PAGE_SIZE_DEFAULT,
  FRIDGE_STATUSES,
  getFridge,
  getFridgeOverview,
  listFridgeExcursions,
  listFridgeReadings,
  listFridges,
  RAW_PERIOD_MAX_HOURS,
  READING_RESOLUTIONS,
  type BucketPoint,
  type ExcursionItem,
  type ExcursionPage,
  type FridgeDashboardItem,
  type FridgeOverview,
  type FridgePage,
  type LastReading,
  type OpenExcursion,
  type ReadingPoint,
  type ReadingsPage,
  type StatusCounts,
} from './coldChain';
import {
  COLD_EXCURSIONS,
  COLD_FRIDGES,
  COLD_FROM_24H,
  COLD_FROM_6H,
  COLD_NOW,
  COLD_OVERVIEW,
  COLD_OVERVIEW_EMPTY,
  excursionPageOf,
  FRIDGE_DEMO,
  FRIDGE_PAGE,
  FRIDGE_PAGE_EMPTY,
  FRIDGE_PLASMA,
  FRIDGE_RED,
  FRIDGE_WHOLE,
  fridgePageOf,
  PROBLEM_COLD_INVALID_REQUEST,
  PROBLEM_FRIDGE_NOT_FOUND,
  readingsPageOf,
} from './testing/coldChainFixtures';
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

// Contract test of the cold-chain reads (YAW-249) against the backend's OpenAPI (contracts/ms-cold-chain.openapi.yaml, a byte-equal
// copy of docs/openapi/ms-cold-chain.yaml). The fixtures the unit tests and the simulated API serve, and the requests the client
// builds, are validated against it; CONTRACT_SNAPSHOT points the test at another copy to see what a change of the contract does.
const { load } = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown };
const snapshot = process.env.CONTRACT_SNAPSHOT ?? new URL('../../contracts/ms-cold-chain.openapi.yaml', import.meta.url);
const spec = load(readFileSync(snapshot, 'utf8')) as OpenApiDocument;
const schemas = spec.components?.schemas ?? {};
const propertiesOf = (name: string) => schemas[name]?.properties ?? {};
const membersOf = (name: string) => Object.keys(propertiesOf(name)).sort();

const LIST = '/api/v1/fridges';
const SUMMARY = '/api/v1/fridges/summary';
const ONE = '/api/v1/fridges/{id}';
const EXCURSIONS = '/api/v1/fridges/{id}/excursions';
const READINGS = '/api/v1/fridges/{id}/readings';
const list = operationOf(spec, 'get', LIST);
const summary = operationOf(spec, 'get', SUMMARY);
const one = operationOf(spec, 'get', ONE);
const excursions = operationOf(spec, 'get', EXCURSIONS);
const readings = operationOf(spec, 'get', READINGS);
const READS = [list, summary, one, excursions, readings];
const descriptionOf = (operation: unknown) => (operation as { description?: string }).description ?? '';
const responseDescription = (operation: typeof list, status: string) => operation.responses?.[status]?.description ?? '';

/** Every member of the types the client declares, as the compiler sees them: the contract must declare exactly these. */
const MODELED = {
  FridgeDashboardItem: {
    id: true, label: true, component: true, locationId: true, createdAt: true, tempMin: true, tempMax: true, status: true, silent: true, lastReading: true, openExcursion: true, demo: true,
  } satisfies Record<keyof FridgeDashboardItem, true>,
  LastReading: { measuredAt: true, temperature: true } satisfies Record<keyof LastReading, true>,
  OpenExcursion: { id: true, startedAt: true, durationSeconds: true, exceededAllowedTime: true, exceededAt: true } satisfies Record<keyof OpenExcursion, true>,
  FridgePage: { items: true, page: true, size: true, total: true } satisfies Record<keyof FridgePage, true>,
  StatusCounts: { excursion: true, inRange: true, noData: true } satisfies Record<keyof StatusCounts, true>,
  FridgeOverview: {
    generatedAt: true, fridges: true, byStatus: true, silent: true, openExcursions: true, openExceededAllowedTime: true, startedLast24h: true,
  } satisfies Record<keyof FridgeOverview, true>,
  ExcursionItem: { id: true, startedAt: true, endedAt: true, durationSeconds: true, exceededAllowedTime: true, exceededAt: true, status: true, demo: true } satisfies Record<keyof ExcursionItem, true>,
  ExcursionPage: { fridgeId: true, from: true, to: true, items: true, page: true, size: true, total: true } satisfies Record<keyof ExcursionPage, true>,
  ReadingPoint: { measuredAt: true, temperature: true } satisfies Record<keyof ReadingPoint, true>,
  BucketPoint: { bucket: true, min: true, max: true, avg: true } satisfies Record<keyof BucketPoint, true>,
  ReadingsPage: { fridgeId: true, from: true, to: true, resolution: true, page: true, size: true, total: true, readings: true, buckets: true } satisfies Record<keyof ReadingsPage, true>,
};

describe('the demonstration fridges (YAW-316)', () => {
  it('are marked in the answer of the registration', () => {
    expect(propertiesOf('FridgeResponse').demo?.type).toBe('boolean');
  });

  it('are marked in the dashboard reads and in each of their excursions, always present (YAW-343)', () => {
    for (const schema of ['FridgeDashboardItem', 'ExcursionItem']) {
      expect(propertiesOf(schema).demo?.type, schema).toBe('boolean');
      expect(spec.components?.schemas?.[schema]?.required, schema).toContain('demo');
    }
    expect(validateAgainstSchema(spec, 'FridgeDashboardItem', FRIDGE_DEMO)).toEqual([]);
    const history = excursionPageOf(FRIDGE_DEMO.id);
    expect(validateAgainstSchema(spec, 'ExcursionPage', history)).toEqual([]);
    expect(history.items.map((excursion) => excursion.demo)).toEqual([true]);
    expect(FRIDGE_RED.demo).toBe(false);
  });
});

describe('the snapshot', () => {
  it('uses only keywords the validator implements', () => {
    expect(() => assertSupportedDocument(spec)).not.toThrow();
  });

  it('documents the five reads the client uses (and the POST it does not), each with its operation id', () => {
    expect(Object.keys(spec.paths ?? {}).sort()).toEqual([LIST, SUMMARY, ONE, EXCURSIONS, READINGS].sort());
    expect(Object.keys(spec.paths?.[LIST] ?? {}).sort()).toEqual(['get', 'post']);
    for (const path of [SUMMARY, ONE, EXCURSIONS, READINGS]) expect(Object.keys(spec.paths?.[path] ?? {})).toEqual(['get']);
    expect(READS.map((operation) => operation.operationId)).toEqual(['listFridges', 'getFridgeOverview', 'getFridge', 'listFridgeExcursions', 'listFridgeReadings']);
  });

  it('is only for the role logistics: 401 and 403 have no body and the 403 says why', () => {
    for (const operation of READS) {
      expect(operation.responses?.['401']?.content).toBeUndefined();
      expect(operation.responses?.['403']?.content).toBeUndefined();
      expect(responseDescription(operation, '403')).toContain('logistics');
    }
  });

  it('documents exactly the statuses the client handles, so a new one is noticed', () => {
    const statuses = (operation: typeof list) => Object.keys(operation.responses ?? {}).sort();

    expect(statuses(list)).toEqual(['200', '400', '401', '403']);
    expect(statuses(summary)).toEqual(['200', '401', '403']);
    expect(statuses(one)).toEqual(['200', '400', '401', '403', '404']);
    expect(statuses(excursions)).toEqual(['200', '400', '401', '403', '404']);
    expect(statuses(readings)).toEqual(['200', '400', '401', '403', '404']);
  });

  it('answers the 200 with the page or the object, and every problem with the problem schema', () => {
    const ok = (operation: typeof list) => resolveSchema(spec, responseSchemaOf(operation, '200', 'application/json'));

    expect(ok(list)).toBe(schemas.FridgePage);
    expect(ok(summary)).toBe(schemas.FridgeOverview);
    expect(ok(one)).toBe(schemas.FridgeDashboardItem);
    expect(ok(excursions)).toBe(schemas.ExcursionPage);
    expect(ok(readings)).toBe(schemas.ReadingsPage);
    for (const [operation, status] of [[list, '400'], [one, '400'], [one, '404'], [excursions, '400'], [excursions, '404'], [readings, '400'], [readings, '404']] as const) {
      expect(resolveSchema(spec, responseSchemaOf(operation, status, 'application/problem+json'))).toBe(schemas.Problem);
    }
  });

  it('names every problem code of the reads: the client branches on the last segment of `type`, never on the text', () => {
    for (const operation of [list, one, excursions, readings]) expect(responseDescription(operation, '400')).toContain('`invalid-request`');
    for (const operation of [one, excursions, readings]) expect(responseDescription(operation, '404')).toContain('`fridge-not-found`');
    expect(schemas.Problem.required).toEqual(['detail', 'status', 'title', 'type']);
    expect(propertiesOf('Problem').fields).toBeDefined();
  });

  it('declares no response header: X-Data-Age and Date come from the gateway and are not in the file (question 6 of the README)', () => {
    for (const operation of READS) expect(responseHeaderNames(operation, '200')).toEqual([]);
  });

  it('requires every member of the response schemas, but the readings or buckets a page leaves out', () => {
    for (const [name, members] of Object.entries(MODELED)) {
      const left = name === 'ReadingsPage' ? ['buckets', 'readings'] : [];
      expect([...(schemas[name].required ?? [])].sort(), name).toEqual(Object.keys(members).filter((member) => !left.includes(member)).sort());
    }
  });
});

describe('the enums', () => {
  it('lists the four components, with WHOLE_BLOOD, in the dashboard item', () => {
    expect(propertiesOf('FridgeDashboardItem').component.enum).toEqual(['RED_CELLS', 'WHOLE_BLOOD', 'PLATELETS', 'PLASMA']);
    expect([...FRIDGE_COMPONENTS]).toEqual(propertiesOf('FridgeDashboardItem').component.enum);
    expect(propertiesOf('FridgeResponse').component.enum).toEqual([...FRIDGE_COMPONENTS]);
  });

  it('lists the three statuses IN_RANGE, EXCURSION and NO_DATA, in the item and in the filter of the list', () => {
    expect(propertiesOf('FridgeDashboardItem').status.enum).toEqual(['IN_RANGE', 'EXCURSION', 'NO_DATA']);
    expect(parameterOf(spec, list, 'query', 'status').schema.enum).toEqual(['IN_RANGE', 'EXCURSION', 'NO_DATA']);
    expect([...FRIDGE_STATUSES]).toEqual(['IN_RANGE', 'EXCURSION', 'NO_DATA']);
  });

  it('lists OPEN and CLOSED for an excursion, in the item and in the filter of the history', () => {
    expect(propertiesOf('ExcursionItem').status.enum).toEqual(['OPEN', 'CLOSED']);
    expect(parameterOf(spec, excursions, 'query', 'status').schema.enum).toEqual([...EXCURSION_STATUSES]);
  });

  it('lists raw and 5min for the resolution of the readings', () => {
    expect(parameterOf(spec, readings, 'query', 'resolution').schema.enum).toEqual(['raw', '5min']);
    expect([...READING_RESOLUTIONS]).toEqual(['raw', '5min']);
  });
});

describe('the parameters the client sends', () => {
  it('pages the list from 0, 1 to 50 per page, 20 by default', () => {
    expect(parameterOf(spec, list, 'query', 'page').schema).toMatchObject({ type: 'integer', minimum: 0, maximum: 10_000, default: 0 });
    expect(parameterOf(spec, list, 'query', 'size').schema).toMatchObject({ type: 'integer', minimum: 1, maximum: 50, default: 20 });
    expect(COLD_CHAIN_PAGE_SIZE_MAX).toBe(50);
    expect(FRIDGE_PAGE_SIZE_DEFAULT).toBe(20);
  });

  it('takes an optional period and status in the history, 20 per page by default and 366 days at most', () => {
    expect(parameterOf(spec, excursions, 'path', 'id')).toMatchObject({ required: true, schema: { format: 'uuid' } });
    for (const name of ['from', 'to']) expect(parameterOf(spec, excursions, 'query', name)).toMatchObject({ required: false, schema: { format: 'date-time' } });
    expect(parameterOf(spec, excursions, 'query', 'size').schema).toMatchObject({ minimum: 1, maximum: 50, default: 20 });
    expect(descriptionOf(excursions)).toContain('366 days');
    expect(EXCURSION_PERIOD_MAX_HOURS).toBe(366 * 24);
  });

  it('takes an optional period in the readings, 50 per page by default, 24 hours raw and 31 days in 5-minute buckets at most', () => {
    expect(parameterOf(spec, readings, 'path', 'id')).toMatchObject({ required: true, schema: { format: 'uuid' } });
    for (const name of ['from', 'to', 'resolution']) expect(parameterOf(spec, readings, 'query', name).required).toBe(false);
    expect(parameterOf(spec, readings, 'query', 'size').schema).toMatchObject({ minimum: 1, maximum: 50, default: 50 });
    expect(parameterOf(spec, readings, 'query', 'page').schema).toMatchObject({ minimum: 0, maximum: 100_000 });
    expect(descriptionOf(readings)).toContain('at most 24 hours');
    expect(descriptionOf(readings)).toContain('at most 31 days');
    expect(descriptionOf(readings)).toContain('Without `to` the period ends now');
    expect(RAW_PERIOD_MAX_HOURS).toBe(24);
    expect(BUCKET_PERIOD_MAX_HOURS).toBe(31 * 24);
  });

  it('asks nothing in a header and the summary takes no parameter', () => {
    for (const operation of READS) expect(operation.parameters?.some((parameter) => parameter.in === 'header') ?? false).toBe(false);
    expect(summary.parameters).toBeUndefined();
  });

  it('builds requests the contract accepts, and leaves `to` out when the caller gives none', async () => {
    const request = vi.fn<(path: string) => Promise<{ status: number; data: undefined }>>(() => Promise.resolve({ status: 200, data: undefined }));
    const api = { request } as unknown as ApiClient;

    await listFridges(api, { status: 'EXCURSION', page: 2, size: 50 });
    await getFridgeOverview(api);
    await getFridge(api, FRIDGE_RED.id);
    await listFridgeExcursions(api, FRIDGE_RED.id, { from: COLD_FROM_24H, status: 'OPEN', size: 10 });
    await listFridgeReadings(api, FRIDGE_RED.id, { from: COLD_FROM_6H, resolution: 'raw', page: 1 });
    await listFridgeReadings(api, FRIDGE_RED.id, { from: COLD_FROM_24H, resolution: '5min' });

    const urls = request.mock.calls.map(([path]) => new URL(path, 'http://gateway'));
    expect(urls.map((url) => url.pathname)).toEqual([
      LIST, SUMMARY, ONE.replace('{id}', FRIDGE_RED.id), EXCURSIONS.replace('{id}', FRIDGE_RED.id), READINGS.replace('{id}', FRIDGE_RED.id), READINGS.replace('{id}', FRIDGE_RED.id),
    ]);
    const check = (url: URL, operation: typeof list, name: string) => {
      const value = url.searchParams.get(name);
      const parameter = parameterOf(spec, operation, 'query', name).schema;
      const typed = parameter.type === 'integer' ? Number(value) : value;
      expect(validateSchema(spec, parameter, typed), `${url.pathname} ${name}`).toEqual([]);
    };
    for (const name of ['status', 'page', 'size']) check(urls[0], list, name);
    for (const name of ['from', 'status', 'size']) check(urls[3], excursions, name);
    for (const name of ['from', 'resolution', 'page', 'size']) check(urls[4], readings, name);
    expect(urls.some((url) => url.searchParams.has('to'))).toBe(false);
    expect(urls[5].searchParams.get('resolution')).toBe('5min');
  });
});

describe('the fixtures satisfy the contract', () => {
  it.each([
    ['FRIDGE_PAGE', 'FridgePage', FRIDGE_PAGE],
    ['FRIDGE_PAGE_EMPTY', 'FridgePage', FRIDGE_PAGE_EMPTY],
    ['a second page of one', 'FridgePage', fridgePageOf(COLD_FRIDGES, 1, 3)],
    ['the fridges in excursion', 'FridgePage', fridgePageOf(COLD_FRIDGES, 0, 20, 'EXCURSION')],
    ['COLD_OVERVIEW', 'FridgeOverview', COLD_OVERVIEW],
    ['COLD_OVERVIEW_EMPTY', 'FridgeOverview', COLD_OVERVIEW_EMPTY],
    ['the excursions of the red fridge', 'ExcursionPage', excursionPageOf(FRIDGE_RED.id)],
    ['the excursions of the plasma fridge', 'ExcursionPage', excursionPageOf(FRIDGE_PLASMA.id, { status: 'CLOSED' })],
    ['no excursions', 'ExcursionPage', excursionPageOf(COLD_FRIDGES[0].id, { from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z' })],
    ['the raw readings of 24 hours (first page)', 'ReadingsPage', readingsPageOf(FRIDGE_RED.id, { from: COLD_FROM_24H, resolution: 'raw' })],
    ['the raw readings of 6 hours (last page)', 'ReadingsPage', readingsPageOf(FRIDGE_RED.id, { from: COLD_FROM_6H, resolution: 'raw', page: 6 })],
    ['the 5-minute buckets of 24 hours', 'ReadingsPage', readingsPageOf(FRIDGE_RED.id, { from: COLD_FROM_24H, resolution: '5min' })],
    ['the default hour', 'ReadingsPage', readingsPageOf(FRIDGE_RED.id)],
    ['a period with no readings', 'ReadingsPage', readingsPageOf(FRIDGE_WHOLE.id, { from: '2026-12-14T14:30:00Z' })],
    ['PROBLEM_COLD_INVALID_REQUEST', 'Problem', PROBLEM_COLD_INVALID_REQUEST],
    ['PROBLEM_FRIDGE_NOT_FOUND', 'Problem', PROBLEM_FRIDGE_NOT_FOUND],
  ])('%s is a valid %s', (_label, schema, payload) => {
    expect(validateAgainstSchema(spec, schema, payload)).toEqual([]);
  });

  it.each(COLD_FRIDGES.map((fridge) => [fridge.label, fridge] as const))('the dashboard item «%s» is valid on its own', (_label, fridge) => {
    expect(validateAgainstSchema(spec, 'FridgeDashboardItem', fridge)).toEqual([]);
  });

  it('an excursion list of every fridge is valid, newest first', () => {
    for (const fridge of COLD_FRIDGES) expect(validateAgainstSchema(spec, 'ExcursionPage', excursionPageOf(fridge.id))).toEqual([]);
    expect(Object.values(COLD_EXCURSIONS).flat().length).toBeGreaterThan(0);
  });

  it('accepts the nullable members as null (lastReading, openExcursion, endedAt, exceededAt) and refuses the same members as anything else', () => {
    const silentFridge = { ...FRIDGE_WHOLE, lastReading: null, openExcursion: null };
    const openItem = { ...Object.values(COLD_EXCURSIONS).flat()[0], endedAt: null, exceededAt: null };

    expect(validateAgainstSchema(spec, 'FridgeDashboardItem', silentFridge)).toEqual([]);
    expect(validateAgainstSchema(spec, 'ExcursionItem', openItem)).toEqual([]);
    expect(validateAgainstSchema(spec, 'OpenExcursion', { ...FRIDGE_RED.openExcursion, exceededAt: null })).toEqual([]);
    expect(validateAgainstSchema(spec, 'FridgeDashboardItem', { ...FRIDGE_WHOLE, lastReading: 'x' })).toEqual([
      expect.stringContaining('$.lastReading: matches none of the oneOf branches'),
    ]);
    expect(validateAgainstSchema(spec, 'FridgeDashboardItem', { ...FRIDGE_WHOLE, openExcursion: { invented: 1 } })).toEqual([
      expect.stringContaining('$.openExcursion: matches none of the oneOf branches'),
    ]);
    expect(validateAgainstSchema(spec, 'ExcursionItem', { ...openItem, endedAt: 'ayer' })).toEqual(
      expect.arrayContaining([expect.stringContaining('$.endedAt: not a date-time')]),
    );
  });

  it('tells the stories of the four fridges: an open excursion wins over silence, and the counts add up', () => {
    expect(FRIDGE_WHOLE).toMatchObject({ status: 'EXCURSION', silent: true });
    expect(FRIDGE_WHOLE.openExcursion).toMatchObject({ exceededAllowedTime: true });
    const count = (status: string) => COLD_FRIDGES.filter((fridge) => fridge.status === status).length;
    expect(COLD_OVERVIEW.byStatus).toEqual({ excursion: count('EXCURSION'), inRange: count('IN_RANGE'), noData: count('NO_DATA') });
    expect(COLD_OVERVIEW.byStatus.excursion + COLD_OVERVIEW.byStatus.inRange + COLD_OVERVIEW.byStatus.noData).toBe(COLD_OVERVIEW.fridges);
    expect(COLD_OVERVIEW.silent).toBe(COLD_FRIDGES.filter((fridge) => fridge.silent).length);
    expect(COLD_OVERVIEW.openExcursions).toBe(COLD_FRIDGES.filter((fridge) => fridge.openExcursion).length);
    expect(COLD_OVERVIEW.generatedAt).toBe(COLD_NOW);
  });

  it('cuts pages as the API does: 50 raw readings per page, oldest first, `total` for the whole period', () => {
    const first = readingsPageOf(FRIDGE_RED.id, { from: COLD_FROM_6H });
    const last = readingsPageOf(FRIDGE_RED.id, { from: COLD_FROM_6H, page: 6 });

    expect(first.readings).toHaveLength(50);
    expect(first.buckets).toBeUndefined();
    expect(first.total).toBe(340);
    expect(last.readings).toHaveLength(40);
    expect(readingsPageOf(FRIDGE_RED.id, { from: COLD_FROM_24H, resolution: '5min' }).readings).toBeUndefined();
  });
});

describe('what the client models', () => {
  it.each(Object.entries(MODELED))('the client models every member the contract declares of %s, and no other', (name, members) => {
    expect(membersOf(name), name).toEqual(Object.keys(members).sort());
  });

  it('types the temperatures as numbers and the instants as date-time', () => {
    expect(propertiesOf('LastReading')).toMatchObject({ temperature: { type: 'number' }, measuredAt: { format: 'date-time' } });
    expect(propertiesOf('ReadingPoint')).toMatchObject({ temperature: { type: 'number' }, measuredAt: { format: 'date-time' } });
    expect(propertiesOf('BucketPoint')).toMatchObject({ min: { type: 'number' }, max: { type: 'number' }, avg: { type: 'number' }, bucket: { format: 'date-time' } });
    expect(propertiesOf('FridgeDashboardItem')).toMatchObject({ tempMin: { type: 'number' }, tempMax: { type: 'number' }, silent: { type: 'boolean' } });
  });

  it('shapes the three pages: items, page, size and total for the fridges and the excursions; readings or buckets for the readings', () => {
    expect(membersOf('FridgePage')).toEqual(['items', 'page', 'size', 'total']);
    expect(membersOf('ExcursionPage')).toEqual(['fridgeId', 'from', 'items', 'page', 'size', 'to', 'total']);
    expect(membersOf('ReadingsPage')).toEqual(['buckets', 'fridgeId', 'from', 'page', 'readings', 'resolution', 'size', 'to', 'total']);
    expect(propertiesOf('ReadingsPage').items).toBeUndefined();
  });
});

describe('a broken payload fails the contract', () => {
  it('fails an invented member, a component or status that is not documented and an instant that is not one', () => {
    const fridge = { ...FRIDGE_RED, name: 'Refrigerador 1', component: 'BLOOD', status: 'OK' };
    const reading = { measuredAt: 'ayer', temperature: 4 };

    expect(validateAgainstSchema(spec, 'FridgeDashboardItem', fridge)).toEqual(
      expect.arrayContaining(['$.name: not declared by the schema', expect.stringContaining('$.component: "BLOOD" is not one of'), expect.stringContaining('$.status: "OK" is not one of')]),
    );
    expect(validateAgainstSchema(spec, 'ReadingPoint', reading)).toContain('$.measuredAt: not a date-time');
  });

  it('fails the old shape of the readings (`items`, `ts`) and a size the API would refuse', () => {
    expect(validateAgainstSchema(spec, 'ReadingsPage', { items: [] })).toContain('$.items: not declared by the schema');
    expect(validateAgainstSchema(spec, 'ReadingPoint', { ts: COLD_NOW, temperature: 4 })).toContain('$.ts: not declared by the schema');
    expect(validateSchema(spec, parameterOf(spec, list, 'query', 'size').schema, 51)).not.toEqual([]);
  });
});
