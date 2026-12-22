import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from './api';
import {
  BLOOD_TYPES,
  changeUnitState,
  DISCARD_NOTE_MAX_LENGTH,
  DISCARD_REASONS,
  discardUnit,
  EXPIRING_DAYS_MAX,
  getStock,
  getStockSummary,
  getThresholds,
  getUnit,
  getUnitHistory,
  listUnits,
  quarantineUnit,
  releaseUnit,
  replaceThresholds,
  SETTABLE_UNIT_STATUSES,
  STAFF_DISCARD_REASONS,
  STATUS_CHANGE_REASONS,
  THRESHOLD_MINIMUM_MAX,
  THRESHOLD_RULES_MAX,
  UNIT_COMPONENTS,
  UNIT_HISTORY_PAGE_SIZE,
  UNIT_PAGE_MAX,
  UNIT_PAGE_SIZE_DEFAULT,
  UNIT_PAGE_SIZE_MAX,
  UNIT_STATUSES,
  type BloodTypeTotal,
  type ChangeUnitStateRequest,
  type CriticalStock,
  type ReleaseUnitRequest,
  type Stock,
  type StockItem,
  type StockSummary,
  type ThresholdRule,
  type Thresholds,
  type ThresholdsRequest,
  type Unit,
  type UnitHistoryPage,
  type UnitPage,
  type UnitStatusChange,
} from './inventory';
import { INVENTORY_READ_ROLES, STOCK_ROLES, THRESHOLD_WRITE_ROLES, UNIT_WRITE_ROLES } from './inventoryAccess';
import { toThresholdsRequest, draftOfThresholds } from './inventoryDraft';
import {
  BANK_ESPEJO,
  BANK_QUITO,
  FRIDGE_ID,
  HISTORY_EXCURSION,
  historyOf,
  historyPageOf,
  INVENTORY_NOW,
  INVENTORY_PROBLEMS,
  INVENTORY_STOCK,
  INVENTORY_SUMMARY,
  INVENTORY_THRESHOLDS,
  INVENTORY_UNITS,
  STOCK_EMPTY,
  stockOf,
  summaryOf,
  THRESHOLDS_EMPTY,
  UNIT_AVAILABLE,
  UNIT_DISCARDED,
  UNIT_PAGE,
  UNIT_PAGE_EMPTY,
  UNIT_UNTYPED,
  unitPageOf,
} from './testing/inventoryFixtures';
import {
  assertSupportedDocument,
  operationOf,
  requestSchemaOf,
  resolveSchema,
  responseSchemaOf,
  validateAgainstSchema,
  validateSchema,
  type OpenApiDocument,
  type OpenApiOperation,
  type OpenApiParameter,
  type OpenApiResponse,
  type OpenApiSchema,
} from './testing/openapiSchema';

// Contract test of the inventory against the backend's OpenAPI (contracts/ms-inventory.openapi.yaml, a byte-equal copy of
// docs/openapi/ms-inventory.yaml). The fixtures the unit tests and the simulated API serve, and the requests the client builds,
// are validated against it; CONTRACT_SNAPSHOT points the test at another copy to see what a change of the contract does.
const { load } = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown };
const snapshot = process.env.CONTRACT_SNAPSHOT ?? new URL('../../contracts/ms-inventory.openapi.yaml', import.meta.url);
type Referable<T> = T | { $ref: string };
type Components = {
  schemas?: Record<string, OpenApiSchema>;
  parameters?: Record<string, OpenApiParameter>;
  responses?: Record<string, OpenApiResponse>;
  headers?: Record<string, { schema?: OpenApiSchema }>;
};
const spec = load(readFileSync(snapshot, 'utf8')) as OpenApiDocument & { components?: Components };
const components: Components = spec.components ?? {};
const schemas = components.schemas ?? {};
const propertiesOf = (name: string) => schemas[name]?.properties ?? {};
const membersOf = (name: string) => Object.keys(propertiesOf(name)).sort();

/**
 * This contract shares its parameters and its error responses by reference (`#/components/parameters/…`,
 * `#/components/responses/…`), which the shared helpers read as written. These follow one such reference.
 */
function deref<T>(entry: Referable<T>, group: 'parameters' | 'responses'): T {
  if (typeof entry !== 'object' || entry === null || !('$ref' in entry)) return entry as T;
  const prefix = `#/components/${group}/`;
  if (!entry.$ref.startsWith(prefix)) throw new Error(`Unexpected reference ${entry.$ref}`);
  const found = (components[group] as Record<string, unknown> | undefined)?.[entry.$ref.slice(prefix.length)];
  if (!found) throw new Error(`The document does not define ${entry.$ref}`);
  return found as T;
}

const parametersOf = (operation: OpenApiOperation): OpenApiParameter[] =>
  ((operation.parameters ?? []) as Referable<OpenApiParameter>[]).map((entry) => deref(entry, 'parameters'));

function parameter(operation: OpenApiOperation, place: string, name: string): OpenApiParameter & { schema: OpenApiSchema } {
  const found = parametersOf(operation).find((entry) => entry.in === place && entry.name === name);
  if (!found?.schema) throw new Error(`The operation does not declare the ${place} parameter "${name}"`);
  return { ...found, schema: resolveSchema(spec, found.schema) };
}

function response(operation: OpenApiOperation, status: string): OpenApiResponse {
  const entry = (operation.responses as Record<string, Referable<OpenApiResponse>> | undefined)?.[status];
  if (!entry) throw new Error(`The operation does not declare the status ${status}`);
  return deref(entry, 'responses');
}

const statusesOf = (operation: OpenApiOperation) => Object.keys(operation.responses ?? {}).sort();
const problemSchemaOf = (operation: OpenApiOperation, status: string) => response(operation, status).content?.['application/problem+json']?.schema;
const descriptionOf = (value: unknown) => (value as { description?: string }).description ?? '';

const STOCK = '/api/v1/stock';
const SUMMARY = '/api/v1/stock/summary';
const UNITS = '/api/v1/units';
const UNIT = '/api/v1/units/{id}';
const HISTORY = '/api/v1/units/{id}/history';
const STATE = '/api/v1/units/{id}/state';
const RELEASE = '/api/v1/units/{id}/release';
const THRESHOLDS = '/api/v1/thresholds';

const stock = operationOf(spec, 'get', STOCK);
const summary = operationOf(spec, 'get', SUMMARY);
const units = operationOf(spec, 'get', UNITS);
const unit = operationOf(spec, 'get', UNIT);
const history = operationOf(spec, 'get', HISTORY);
const state = operationOf(spec, 'patch', STATE);
const release = operationOf(spec, 'post', RELEASE);
const thresholds = operationOf(spec, 'get', THRESHOLDS);
const replace = operationOf(spec, 'put', THRESHOLDS);
const ALL = [stock, summary, units, unit, history, state, release, thresholds, replace];
const WRITES = [state, release, replace];

/** Every member of the types the client declares, as the compiler sees them: the contract must declare exactly these. */
const MODELED = {
  Unit: {
    id: true, donationId: true, bankId: true, bloodType: true, component: true, status: true, collectedAt: true, expiresAt: true, expired: true,
    fridgeId: true, reservationId: true, discardReason: true, discardNote: true, version: true,
  } satisfies Record<keyof Unit, true>,
  UnitPage: { items: true, page: true, size: true, totalItems: true, totalPages: true } satisfies Record<keyof UnitPage, true>,
  UnitHistoryPage: { unitId: true, items: true, page: true, size: true, totalItems: true, totalPages: true } satisfies Record<keyof UnitHistoryPage, true>,
  UnitStatusChange: { from: true, to: true, reason: true, note: true, excursionId: true, actor: true, at: true } satisfies Record<keyof UnitStatusChange, true>,
  ChangeUnitStateRequest: { status: true, reason: true, note: true } satisfies Record<keyof ChangeUnitStateRequest, true>,
  ReleaseUnitRequest: { bloodType: true, fridgeId: true } satisfies Record<keyof ReleaseUnitRequest, true>,
  Stock: { generatedAt: true, items: true } satisfies Record<keyof Stock, true>,
  StockItem: { bankId: true, bloodType: true, component: true, available: true, earliestExpiry: true, critical: true } satisfies Record<keyof StockItem, true>,
  StockSummary: {
    generatedAt: true, byBloodType: true, available: true, quarantined: true, reserved: true, inTransit: true, expiringSoon: true, expiringWithinDays: true, critical: true,
  } satisfies Record<keyof StockSummary, true>,
  BloodTypeTotal: { bloodType: true, available: true } satisfies Record<keyof BloodTypeTotal, true>,
  CriticalStock: { bankId: true, bloodType: true, component: true } satisfies Record<keyof CriticalStock, true>,
  ThresholdRule: { bankId: true, bloodType: true, minimum: true } satisfies Record<keyof ThresholdRule, true>,
  ThresholdsRequest: { defaultMinimum: true, rules: true } satisfies Record<keyof ThresholdsRequest, true>,
  Thresholds: { defaultMinimum: true, rules: true, version: true } satisfies Record<keyof Thresholds, true>,
};

/** The members a schema declares without requiring them (the nullable ones of a unit, the optional ones of a request). */
const OPTIONAL: Readonly<Record<string, readonly string[]>> = {
  Unit: ['bloodType', 'fridgeId', 'reservationId', 'discardReason', 'discardNote'],
  UnitStatusChange: ['from', 'reason', 'note', 'excursionId'],
  ChangeUnitStateRequest: ['reason', 'note'],
  ReleaseUnitRequest: ['bloodType', 'fridgeId'],
  ThresholdRule: ['bankId'],
};

describe('the snapshot', () => {
  it('uses only keywords the validator implements', () => {
    expect(() => assertSupportedDocument(spec)).not.toThrow();
  });

  it('documents exactly the nine operations the client uses, each with its operation id', () => {
    expect(Object.keys(spec.paths ?? {}).sort()).toEqual([STOCK, SUMMARY, UNITS, UNIT, HISTORY, STATE, RELEASE, THRESHOLDS].sort());
    expect(Object.keys(spec.paths?.[THRESHOLDS] ?? {}).sort()).toEqual(['get', 'put']);
    expect(Object.keys(spec.paths?.[STATE] ?? {})).toEqual(['patch']);
    expect(Object.keys(spec.paths?.[RELEASE] ?? {})).toEqual(['post']);
    for (const path of [STOCK, SUMMARY, UNITS, UNIT, HISTORY]) expect(Object.keys(spec.paths?.[path] ?? {})).toEqual(['get']);
    expect(ALL.map((operation) => operation.operationId)).toEqual([
      'getStock', 'getStockSummary', 'listUnits', 'getUnit', 'getUnitHistory', 'changeUnitState', 'releaseUnit', 'getThresholds', 'replaceThresholds',
    ]);
  });

  it('documents exactly the statuses the client handles, so a new one is noticed', () => {
    expect(statusesOf(stock)).toEqual(['200', '400', '401', '403']);
    expect(statusesOf(summary)).toEqual(['200', '400', '401', '403']);
    expect(statusesOf(units)).toEqual(['200', '400', '401', '403']);
    expect(statusesOf(unit)).toEqual(['200', '400', '401', '403', '404']);
    expect(statusesOf(history)).toEqual(['200', '400', '401', '403', '404']);
    expect(statusesOf(state)).toEqual(['200', '400', '401', '403', '404', '409', '412', '422', '428']);
    expect(statusesOf(release)).toEqual(['200', '400', '401', '403', '404', '409', '412', '422', '428']);
    expect(statusesOf(thresholds)).toEqual(['200', '401', '403']);
    expect(statusesOf(replace)).toEqual(['200', '400', '401', '403', '409', '412', '422', '428']);
  });

  it('answers the 200 with the documented object, and every problem with the problem schema', () => {
    const ok = (operation: OpenApiOperation) => resolveSchema(spec, responseSchemaOf(operation, '200', 'application/json'));

    expect(ok(stock)).toBe(schemas.Stock);
    expect(ok(summary)).toBe(schemas.StockSummary);
    expect(ok(units)).toBe(schemas.UnitPage);
    expect(ok(history)).toBe(schemas.UnitHistoryPage);
    for (const operation of [unit, state, release]) expect(ok(operation)).toBe(schemas.Unit);
    for (const operation of [thresholds, replace]) expect(ok(operation)).toBe(schemas.Thresholds);
    for (const operation of ALL) {
      for (const status of statusesOf(operation).filter((code) => !['200', '401', '403'].includes(code))) {
        const schema = problemSchemaOf(operation, status);
        expect(schema, `${operation.operationId} ${status}`).toBeDefined();
        expect(resolveSchema(spec, schema as OpenApiSchema)).toBe(schemas.Problem);
      }
    }
  });

  it('gives 401 and 403 no body of the service: the gateway answers them as about:blank', () => {
    for (const operation of ALL) {
      expect(response(operation, '401').content).toBeUndefined();
      expect(response(operation, '403').content).toBeUndefined();
    }
  });

  it('names every problem code the client branches on (the last segment of `type`, never the text)', () => {
    const text = (operation: OpenApiOperation, status: string) => descriptionOf(response(operation, status));

    for (const operation of [stock, summary, units, unit, history, state, release, replace]) expect(text(operation, '400')).toContain('`invalid-request`');
    for (const operation of [unit, history, state, release]) expect(text(operation, '404')).toContain('`unit-not-found`');
    for (const operation of [state, release]) {
      expect(text(operation, '409')).toContain('`invalid-unit-transition`');
      expect(text(operation, '409')).toContain('`concurrent-change`');
      expect(text(operation, '412')).toContain('`stale-unit`');
    }
    expect(text(state, '422')).toContain('`discard-reason-required`');
    expect(text(state, '422')).toContain('`state-not-settable`');
    expect(text(release, '422')).toContain('`blood-type-required`');
    expect(text(release, '422')).toContain('`unit-expired`');
    expect(text(replace, '409')).toContain('`concurrent-change`');
    expect(text(replace, '412')).toContain('`stale-thresholds`');
    expect(text(replace, '422')).toContain('`invalid-thresholds`');
    for (const operation of WRITES) expect(text(operation, '428')).toContain('`if-match-required`');
    expect([...(schemas.Problem.required ?? [])].sort()).toEqual(['detail', 'status', 'title', 'type']);
    expect(membersOf('Problem')).toEqual(['detail', 'fields', 'from', 'instance', 'reason', 'status', 'title', 'to', 'type']);
  });

  it('requires every member of the schemas but the nullable and the optional ones', () => {
    for (const [name, members] of Object.entries(MODELED)) {
      const left = OPTIONAL[name] ?? [];
      expect([...(schemas[name].required ?? [])].sort(), name).toEqual(Object.keys(members).filter((member) => !left.includes(member)).sort());
    }
  });
});

describe('the roles', () => {
  // The contract states the roles in prose (the table of `info.description`); the permissions of the client are pinned to it.
  const table = descriptionOf((spec as unknown as { info?: unknown }).info);
  const rowOf = (operation: string) => table.split('\n').find((line) => line.includes(operation)) ?? '';
  const rolesIn = (row: string) => ['donor', 'recruitment', 'logistics', 'hospital', 'administrator', 'auditor'].filter((role) => row.includes(role)).sort();

  it('lets a hospital read the aggregated stock and nothing else', () => {
    expect(rolesIn(rowOf('GET /api/v1/stock`'))).toEqual([...STOCK_ROLES].sort());
    for (const operation of ['GET /api/v1/stock/summary', 'GET /api/v1/units`', 'GET /api/v1/units/{id}`', 'GET /api/v1/units/{id}/history', 'GET /api/v1/thresholds']) {
      expect(rolesIn(rowOf(operation)), operation).toEqual([...INVENTORY_READ_ROLES].sort());
    }
  });

  it('lets only logistics write a unit and only an administrator replace the thresholds', () => {
    expect(rolesIn(rowOf('PATCH /api/v1/units/{id}/state'))).toEqual([...UNIT_WRITE_ROLES]);
    expect(rolesIn(rowOf('POST /api/v1/units/{id}/release'))).toEqual([...UNIT_WRITE_ROLES]);
    expect(rolesIn(rowOf('PUT /api/v1/thresholds'))).toEqual([...THRESHOLD_WRITE_ROLES]);
  });
});

describe('the enums', () => {
  it('lists the eight blood types, the four components and the six statuses the client exports', () => {
    expect(schemas.BloodType.enum).toEqual([...BLOOD_TYPES]);
    expect(schemas.Component.enum).toEqual([...UNIT_COMPONENTS]);
    expect(schemas.UnitStatus.enum).toEqual([...UNIT_STATUSES]);
    expect(propertiesOf('Unit').bloodType.enum).toEqual([...BLOOD_TYPES, null]);
    expect(propertiesOf('ReleaseUnitRequest').bloodType.enum).toEqual([...BLOOD_TYPES, null]);
  });

  it('lists the six reasons a unit carries and the five staff may give (EXPIRED is the expiry job\'s)', () => {
    expect(propertiesOf('Unit').discardReason.enum).toEqual([...DISCARD_REASONS, null]);
    expect(propertiesOf('ChangeUnitStateRequest').reason.enum).toEqual([...STAFF_DISCARD_REASONS, null]);
    expect(STAFF_DISCARD_REASONS).not.toContain('EXPIRED');
  });

  it('lists the reasons of a change of state: the six of a discard, a cold-chain excursion and a manual quarantine', () => {
    expect(propertiesOf('UnitStatusChange').reason.enum).toEqual([...STATUS_CHANGE_REASONS, null]);
    expect(STATUS_CHANGE_REASONS).toEqual([...DISCARD_REASONS, 'COLD_CHAIN_EXCURSION', 'MANUAL']);
    expect(propertiesOf('UnitStatusChange').from.enum).toEqual([...UNIT_STATUSES, null]);
    expect(resolveSchema(spec, propertiesOf('UnitStatusChange').to)).toBe(schemas.UnitStatus);
  });

  it('lets staff set only QUARANTINE and DISCARDED', () => {
    expect(propertiesOf('ChangeUnitStateRequest').status.enum).toEqual([...SETTABLE_UNIT_STATUSES]);
  });

  it('filters by the same enums in the query', () => {
    for (const operation of [stock, units]) {
      expect(parameter(operation, 'query', 'bloodType').schema).toBe(schemas.BloodType);
      expect(parameter(operation, 'query', 'component').schema).toBe(schemas.Component);
    }
    expect(parameter(units, 'query', 'status').schema).toBe(schemas.UnitStatus);
  });
});

describe('the parameters and the headers', () => {
  it('pages the units from 0, 1 to 50 per page, 20 by default, and bounds «expiring within» to 0..365 days', () => {
    expect(parameter(units, 'query', 'page').schema).toMatchObject({ type: 'integer', minimum: 0, maximum: UNIT_PAGE_MAX, default: 0 });
    expect(parameter(units, 'query', 'size').schema).toMatchObject({ type: 'integer', minimum: 1, maximum: UNIT_PAGE_SIZE_MAX, default: UNIT_PAGE_SIZE_DEFAULT });
    expect(parameter(units, 'query', 'expiringWithinDays').schema).toMatchObject({ type: 'integer', minimum: 0, maximum: EXPIRING_DAYS_MAX });
    expect(UNIT_PAGE_SIZE_DEFAULT).toBe(20);
  });

  it('pages the history of a unit from 0, 1 to 50 changes per page and 50 by default', () => {
    expect(parameter(history, 'query', 'page').schema).toMatchObject({ type: 'integer', minimum: 0, maximum: UNIT_PAGE_MAX, default: 0 });
    expect(parameter(history, 'query', 'size').schema).toMatchObject({ type: 'integer', minimum: 1, maximum: UNIT_HISTORY_PAGE_SIZE, default: UNIT_HISTORY_PAGE_SIZE });
    expect(parametersOf(history).map((entry) => entry.name).sort()).toEqual(['id', 'page', 'size']);
  });

  it('takes the bank as an optional uuid in the stock, the summary and the units, and the unit as a uuid in the path', () => {
    for (const operation of [stock, summary, units]) expect(parameter(operation, 'query', 'bankId')).toMatchObject({ required: false, schema: { format: 'uuid' } });
    for (const operation of [unit, history, state, release]) expect(parameter(operation, 'path', 'id')).toMatchObject({ required: true, schema: { format: 'uuid' } });
    expect(parametersOf(summary).map((entry) => entry.name)).toEqual(['bankId']);
    expect(parametersOf(stock).map((entry) => entry.name).sort()).toEqual(['bankId', 'bloodType', 'component']);
    expect(parametersOf(units).map((entry) => entry.name).sort()).toEqual(['bankId', 'bloodType', 'component', 'expiringWithinDays', 'page', 'size', 'status']);
  });

  it('requires If-Match on the three writes and on no read', () => {
    for (const operation of WRITES) expect(parameter(operation, 'header', 'If-Match')).toMatchObject({ required: true, schema: { type: 'string' } });
    for (const operation of [stock, summary, units, unit, history, thresholds]) expect(parametersOf(operation).some((entry) => entry.in === 'header')).toBe(false);
  });

  it('answers an ETag with the unit, with the thresholds and with every write, and with nothing else', () => {
    const headers = (operation: OpenApiOperation) => Object.keys(response(operation, '200').headers ?? {});

    for (const operation of [unit, state, release, thresholds, replace]) expect(headers(operation), operation.operationId).toEqual(['ETag']);
    for (const operation of [stock, summary, units, history]) expect(headers(operation), operation.operationId).toEqual([]);
    expect(components.headers?.ETag?.schema).toMatchObject({ type: 'string' });
  });

  it('bounds the note of a discard, the minimums and the number of rules as the client does', () => {
    expect(propertiesOf('ChangeUnitStateRequest').note.maxLength).toBe(DISCARD_NOTE_MAX_LENGTH);
    expect(propertiesOf('ThresholdsRequest').defaultMinimum).toMatchObject({ minimum: 0, maximum: THRESHOLD_MINIMUM_MAX });
    expect(propertiesOf('ThresholdRule').minimum).toMatchObject({ minimum: 0, maximum: THRESHOLD_MINIMUM_MAX });
    expect(propertiesOf('ThresholdsRequest').rules.maxItems).toBe(THRESHOLD_RULES_MAX);
  });
});

describe('the requests the client builds', () => {
  interface Sent {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
  }
  const fake = () => {
    const request = vi.fn<(path: string, options?: Sent) => Promise<{ status: number; data: undefined }>>(() => Promise.resolve({ status: 200, data: undefined }));
    return { api: { request } as unknown as ApiClient, request };
  };
  const check = (url: URL, operation: OpenApiOperation, name: string) => {
    const value = url.searchParams.get(name);
    const schema = parameter(operation, 'query', name).schema;
    expect(validateSchema(spec, schema, schema.type === 'integer' ? Number(value) : value), `${url.pathname} ${name}`).toEqual([]);
  };

  it('reads with the paths and the query the contract declares', async () => {
    const { api, request } = fake();

    await getStock(api, { bankId: BANK_QUITO, bloodType: 'O_NEG', component: 'RBC' });
    await getStockSummary(api, { bankId: BANK_QUITO });
    await listUnits(api, { bloodType: 'A_POS', component: 'PLASMA', status: 'RESERVED', bankId: BANK_QUITO, expiringWithinDays: 7, page: 1, size: 20 });
    await getUnit(api, UNIT_AVAILABLE.id);
    await getThresholds(api);
    await getUnitHistory(api, UNIT_AVAILABLE.id, { page: 1, size: 10 });

    const urls = request.mock.calls.map(([path]) => new URL(path, 'http://gateway'));
    expect(urls.map((url) => url.pathname)).toEqual([
      STOCK, SUMMARY, UNITS, UNIT.replace('{id}', UNIT_AVAILABLE.id), THRESHOLDS, HISTORY.replace('{id}', UNIT_AVAILABLE.id),
    ]);
    for (const name of ['page', 'size']) check(urls[5], history, name);
    expect([...urls[5].searchParams.keys()]).toEqual(['page', 'size']);
    for (const name of ['bankId', 'bloodType', 'component']) check(urls[0], stock, name);
    check(urls[1], summary, 'bankId');
    for (const name of [...urls[2].searchParams.keys()]) check(urls[2], units, name);
    expect([...urls[2].searchParams.keys()].sort()).toEqual(['bankId', 'bloodType', 'component', 'expiringWithinDays', 'page', 'size', 'status']);
    expect(validateSchema(spec, parameter(unit, 'path', 'id').schema, UNIT_AVAILABLE.id)).toEqual([]);
  });

  it('writes with the method, the body and the If-Match the contract declares', async () => {
    const { api, request } = fake();

    await quarantineUnit(api, UNIT_AVAILABLE.id, '"3"');
    await discardUnit(api, UNIT_AVAILABLE.id, 'COLD_CHAIN_BREACH', 'Excursión de temperatura', '"3"');
    await discardUnit(api, UNIT_AVAILABLE.id, 'OTHER', '', '"3"');
    await releaseUnit(api, UNIT_UNTYPED.id, { bloodType: 'O_NEG', fridgeId: FRIDGE_ID }, '"1"');
    await releaseUnit(api, UNIT_UNTYPED.id, {}, '"1"');
    await replaceThresholds(api, toThresholdsRequest(draftOfThresholds(INVENTORY_THRESHOLDS)), '"2"');
    await replaceThresholds(api, { defaultMinimum: 0, rules: [] }, '"0"');

    const calls = request.mock.calls.map(([path, options]) => ({ path, ...options }));
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      `PATCH ${STATE.replace('{id}', UNIT_AVAILABLE.id)}`,
      `PATCH ${STATE.replace('{id}', UNIT_AVAILABLE.id)}`,
      `PATCH ${STATE.replace('{id}', UNIT_AVAILABLE.id)}`,
      `POST ${RELEASE.replace('{id}', UNIT_UNTYPED.id)}`,
      `POST ${RELEASE.replace('{id}', UNIT_UNTYPED.id)}`,
      `PUT ${THRESHOLDS}`,
      `PUT ${THRESHOLDS}`,
    ]);
    const bodySchemas = [state, state, state, release, release, replace, replace].map((operation) => requestSchemaOf(operation, 'application/json'));
    calls.forEach((call, index) => {
      expect(validateSchema(spec, bodySchemas[index], call.body), `${call.method} ${call.path}`).toEqual([]);
      expect(Object.keys(call.headers ?? {})).toEqual(['If-Match']);
      expect(call.headers?.['If-Match']).toMatch(/^"\d+"$/);
    });
    expect(calls[4].body).toEqual({});
    expect(resolveSchema(spec, bodySchemas[0])).toBe(schemas.ChangeUnitStateRequest);
    expect(resolveSchema(spec, bodySchemas[3])).toBe(schemas.ReleaseUnitRequest);
    expect(resolveSchema(spec, bodySchemas[5])).toBe(schemas.ThresholdsRequest);
  });

  it('refuses what the contract would refuse: a status staff may not set and a reason out of the list', () => {
    const { api } = fake();

    expect(() => changeUnitState(api, UNIT_AVAILABLE.id, { status: 'AVAILABLE' as never }, '"3"')).toThrow(RangeError);
    expect(validateAgainstSchema(spec, 'ChangeUnitStateRequest', { status: 'AVAILABLE' })).not.toEqual([]);
    expect(validateAgainstSchema(spec, 'ChangeUnitStateRequest', { status: 'DISCARDED', reason: 'EXPIRED' })).not.toEqual([]);
    expect(validateAgainstSchema(spec, 'ChangeUnitStateRequest', { status: 'DISCARDED', reason: 'OTHER', note: 'x'.repeat(201) })).not.toEqual([]);
  });
});

describe('the fixtures satisfy the contract', () => {
  it.each([
    ['INVENTORY_STOCK', 'Stock', INVENTORY_STOCK],
    ['STOCK_EMPTY', 'Stock', STOCK_EMPTY],
    ['the stock of one bank and blood type', 'Stock', stockOf(INVENTORY_UNITS, { bankId: BANK_QUITO, bloodType: 'O_NEG' })],
    ['INVENTORY_SUMMARY', 'StockSummary', INVENTORY_SUMMARY],
    ['the summary of one bank', 'StockSummary', summaryOf(INVENTORY_UNITS, INVENTORY_THRESHOLDS, BANK_QUITO)],
    ['the summary of no unit', 'StockSummary', summaryOf([])],
    ['UNIT_PAGE', 'UnitPage', UNIT_PAGE],
    ['UNIT_PAGE_EMPTY', 'UnitPage', UNIT_PAGE_EMPTY],
    ['a second page of two', 'UnitPage', unitPageOf(INVENTORY_UNITS, 1, 2)],
    ['the units in quarantine', 'UnitPage', unitPageOf(INVENTORY_UNITS, 0, 20, { status: 'QUARANTINE' })],
    ['the units that expire within 7 days', 'UnitPage', unitPageOf(INVENTORY_UNITS, 0, 20, { expiringWithinDays: 7 })],
    ['the history of a discarded unit', 'UnitHistoryPage', historyPageOf(UNIT_DISCARDED.id, historyOf(UNIT_DISCARDED))],
    ['the history of a unit an excursion discarded', 'UnitHistoryPage', historyPageOf(UNIT_AVAILABLE.id, HISTORY_EXCURSION)],
    ['a second page of the history, of two', 'UnitHistoryPage', historyPageOf(UNIT_AVAILABLE.id, HISTORY_EXCURSION, 1, 2)],
    ['an empty history', 'UnitHistoryPage', historyPageOf(UNIT_AVAILABLE.id, [])],
    ['INVENTORY_THRESHOLDS', 'Thresholds', INVENTORY_THRESHOLDS],
    ['THRESHOLDS_EMPTY', 'Thresholds', THRESHOLDS_EMPTY],
    ...INVENTORY_PROBLEMS.map(([label, payload]) => [label, 'Problem', payload] as [string, string, unknown]),
  ])('%s is a valid %s', (_label, schema, payload) => {
    expect(validateAgainstSchema(spec, schema, payload)).toEqual([]);
  });

  it.each(INVENTORY_UNITS.map((entry) => [`${entry.status} ${entry.bloodType ?? 'untyped'}`, entry] as const))('the unit «%s» is valid on its own', (_label, entry) => {
    expect(validateAgainstSchema(spec, 'Unit', entry)).toEqual([]);
  });

  it('accepts the nullable members of a unit as null and refuses them as anything else', () => {
    expect(UNIT_UNTYPED).toMatchObject({ bloodType: null, fridgeId: null, reservationId: null, discardReason: null, discardNote: null });
    expect(validateAgainstSchema(spec, 'Unit', { ...UNIT_UNTYPED, bloodType: 'O-' })).toEqual([expect.stringContaining('$.bloodType: "O-" is not one of')]);
    expect(validateAgainstSchema(spec, 'Unit', { ...UNIT_UNTYPED, fridgeId: 'nevera' })).toEqual(['$.fridgeId: not a uuid']);
    expect(validateAgainstSchema(spec, 'Unit', { ...UNIT_UNTYPED, discardReason: 'LOST' })).toEqual([expect.stringContaining('$.discardReason')]);
  });

  it('tells a consistent story: the order of the API, the eight types of the summary and the counts', () => {
    const expiries = INVENTORY_UNITS.map((entry) => Date.parse(entry.expiresAt));
    expect(expiries).toEqual([...expiries].sort((a, b) => a - b));
    expect(INVENTORY_SUMMARY.byBloodType.map((line) => line.bloodType)).toEqual([...BLOOD_TYPES]);
    expect(INVENTORY_SUMMARY.byBloodType.reduce((sum, line) => sum + line.available, 0)).toBe(INVENTORY_SUMMARY.available);
    expect(INVENTORY_SUMMARY.quarantined).toBe(INVENTORY_UNITS.filter((entry) => entry.status === 'QUARANTINE').length);
    expect(INVENTORY_STOCK.items.reduce((sum, line) => sum + line.available, 0)).toBe(INVENTORY_SUMMARY.available);
    // An expired unit never counts as stock: its combination is listed as run out.
    expect(INVENTORY_STOCK.items.find((line) => line.bloodType === 'O_POS')).toMatchObject({ available: 0 });
    expect(INVENTORY_SUMMARY.critical.length).toBeGreaterThan(0);
  });
});

describe('the lines of the stock', () => {
  const lineOf = (stock: Stock, bloodType: string, component: string) => stock.items.find((item) => item.bloodType === bloodType && item.component === component);

  it('marks a line below the minimum of its bank and blood type as critical, and one at its minimum as not', () => {
    // One unit of O- red cells in Quito, where the rule of the bank asks for 15.
    expect(lineOf(INVENTORY_STOCK, 'O_NEG', 'RBC')).toEqual({
      bankId: BANK_QUITO, bloodType: 'O_NEG', component: 'RBC', available: 1, earliestExpiry: UNIT_AVAILABLE.expiresAt, critical: true,
    });
    const atMinimum = stockOf(INVENTORY_UNITS, {}, INVENTORY_NOW, { defaultMinimum: 1, rules: [] });
    expect(lineOf(atMinimum, 'O_NEG', 'RBC')).toMatchObject({ available: 1, critical: false });
  });

  it('lists a combination that ran out with 0 available, critical and no expiry, while its minimum is above 0', () => {
    // The only A+ plasma of Espejo is reserved: nothing is available and the general minimum is 5.
    expect(lineOf(INVENTORY_STOCK, 'A_POS', 'PLASMA')).toEqual({
      bankId: BANK_ESPEJO, bloodType: 'A_POS', component: 'PLASMA', available: 0, earliestExpiry: null, critical: true,
    });
    expect(validateAgainstSchema(spec, 'StockItem', lineOf(INVENTORY_STOCK, 'A_POS', 'PLASMA'))).toEqual([]);
  });

  it('leaves out a combination that ran out when it has no minimum, and one never held with a blood type', () => {
    const noMinimum = stockOf(INVENTORY_UNITS, {}, INVENTORY_NOW, { defaultMinimum: 0, rules: [] });

    expect(noMinimum.items.map((item) => [item.bloodType, item.available, item.critical])).toEqual([['O_NEG', 1, false]]);
    // The untyped unit of Quito is whole blood: no line of whole blood there.
    expect(INVENTORY_STOCK.items.some((item) => item.bankId === BANK_QUITO && item.component === 'WHOLE_BLOOD')).toBe(false);
  });

  it('sorts the lines by bank, blood type and component, and filters the ones that ran out like the others', () => {
    expect(INVENTORY_STOCK.items.map((item) => `${item.bloodType} ${item.component} ${item.available}`)).toEqual([
      'O_NEG RBC 1', 'AB_NEG RBC 0', 'A_NEG WHOLE_BLOOD 0', 'A_POS PLASMA 0', 'B_POS PLATELETS 0', 'O_POS PLATELETS 0',
    ]);
    expect(stockOf(INVENTORY_UNITS, { bankId: BANK_ESPEJO, component: 'PLASMA' }).items.map((item) => `${item.bloodType} ${item.available}`)).toEqual(['A_POS 0']);
  });

  it('declares the flag as a boolean and the earliest expiry as a date-time or null', () => {
    expect(propertiesOf('StockItem')).toMatchObject({ critical: { type: 'boolean' }, earliestExpiry: { type: ['string', 'null'], format: 'date-time' } });
    expect(validateAgainstSchema(spec, 'StockItem', { ...INVENTORY_STOCK.items[0], critical: undefined })).not.toEqual([]);
  });
});

describe('the history of a unit', () => {
  it.each(INVENTORY_UNITS.map((entry) => [`${entry.status} ${entry.bloodType ?? 'untyped'}`, entry] as const))('the history of the unit «%s» is valid, oldest first, and ends in its status', (_label, entry) => {
    const changes = historyOf(entry);

    expect(validateAgainstSchema(spec, 'UnitHistoryPage', historyPageOf(entry.id, changes))).toEqual([]);
    expect(changes[0]).toMatchObject({ from: null, to: 'QUARANTINE', actor: 'system', at: entry.collectedAt });
    expect(changes.at(-1)?.to).toBe(entry.status);
    const instants = changes.map((change) => Date.parse(change.at));
    expect(instants).toEqual([...instants].sort((a, b) => a - b));
    // Every change starts where the one before ended.
    changes.slice(1).forEach((change, index) => expect(change.from).toBe(changes[index].to));
  });

  it('carries the reason and the note of a discard, and the excursion that quarantined and discarded a unit', () => {
    expect(historyOf(UNIT_DISCARDED).at(-1)).toMatchObject({ to: 'DISCARDED', reason: 'DAMAGED', note: UNIT_DISCARDED.discardNote });
    expect(HISTORY_EXCURSION.map((change) => [change.to, change.reason, change.actor === 'system', change.excursionId !== null])).toEqual([
      ['QUARANTINE', null, true, false],
      ['AVAILABLE', null, false, false],
      ['QUARANTINE', 'COLD_CHAIN_EXCURSION', true, true],
      ['DISCARDED', 'COLD_CHAIN_BREACH', true, true],
    ]);
  });

  it('pages the changes as the API does: the page asked for, the size and the totals', () => {
    expect(historyPageOf(UNIT_AVAILABLE.id, HISTORY_EXCURSION, 1, 3)).toEqual({
      unitId: UNIT_AVAILABLE.id, items: [HISTORY_EXCURSION[3]], page: 1, size: 3, totalItems: 4, totalPages: 2,
    });
  });

  it('refuses a reason and a status the contract does not list, and an actor that is missing', () => {
    const [first] = HISTORY_EXCURSION;

    expect(validateAgainstSchema(spec, 'UnitStatusChange', { ...first, reason: 'LOST' })).toEqual([expect.stringContaining('$.reason')]);
    expect(validateAgainstSchema(spec, 'UnitStatusChange', { ...first, to: 'EXPIRED' })).toEqual([expect.stringContaining('$.to')]);
    const withoutActor = Object.fromEntries(Object.entries(first).filter(([member]) => member !== 'actor'));
    expect(validateAgainstSchema(spec, 'UnitStatusChange', withoutActor)).toEqual(['$.actor: required but missing']);
  });
});

describe('what the client models', () => {
  it.each(Object.entries(MODELED))('the client models every member the contract declares of %s, and no other', (name, members) => {
    expect(membersOf(name), name).toEqual(Object.keys(members).sort());
  });

  it('types the instants as date-time, the ids as uuid and the counts as integers', () => {
    expect(propertiesOf('Unit')).toMatchObject({
      id: { format: 'uuid' }, donationId: { format: 'uuid' }, bankId: { format: 'uuid' }, collectedAt: { format: 'date-time' }, expiresAt: { format: 'date-time' },
      expired: { type: 'boolean' }, version: { type: 'integer' },
    });
    expect(propertiesOf('StockItem')).toMatchObject({ available: { type: 'integer' }, earliestExpiry: { format: 'date-time' }, critical: { type: 'boolean' } });
    expect(propertiesOf('Thresholds')).toMatchObject({ version: { type: 'integer' }, rules: { type: 'array' } });
  });

  it('never carries donor data in a unit: the donation id is the only link', () => {
    for (const member of membersOf('Unit')) expect(member).not.toMatch(/donor|name|document|email|phone/i);
  });
});

describe('a broken payload fails the contract', () => {
  it('fails an invented member, a status that is not documented and an instant that is not one', () => {
    const broken = { ...UNIT_AVAILABLE, bankName: 'Cruz Roja', status: 'EXPIRED', expiresAt: 'mañana' };

    expect(validateAgainstSchema(spec, 'Unit', broken)).toEqual(
      expect.arrayContaining(['$.bankName: not declared by the schema', expect.stringContaining('$.status: "EXPIRED" is not one of'), '$.expiresAt: not a date-time']),
    );
  });

  it('fails a page with the member names of another service (`total`) and a size the API would refuse', () => {
    expect(validateAgainstSchema(spec, 'UnitPage', { items: [], page: 0, size: 20, total: 0 })).toEqual(
      expect.arrayContaining(['$.total: not declared by the schema', '$.totalItems: required but missing']),
    );
    expect(validateSchema(spec, parameter(units, 'query', 'size').schema, 51)).not.toEqual([]);
  });
});
