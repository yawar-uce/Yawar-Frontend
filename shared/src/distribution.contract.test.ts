import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  MAX_QUANTITY,
  PENDING_STEPS,
  REQUEST_PAGE_SIZE,
  REQUEST_PRIORITIES,
  REQUEST_STATUSES,
  STATUS_REASONS,
  type BloodRequest,
  type BloodRequestPage,
  type CreateBloodRequest,
  type RequestHistoryPage,
  type RequestStatusChange,
  type RequestUnit,
} from './distribution';
import { BLOOD_TYPES, UNIT_COMPONENTS } from './inventory';
import { byQueue, DISTRIBUTION_PROBLEMS, DISTRIBUTION_REQUESTS, requestHistoryOf, requestHistoryPageOf, requestPageOf } from './testing/distributionFixtures';
import { assertSupportedDocument, validateAgainstSchema, type OpenApiDocument, type OpenApiSchema } from './testing/openapiSchema';

// Contract test of the blood requests against contracts/ms-distribution.openapi.yaml, a byte-equal copy of the backend's
// docs/openapi/ms-distribution.yaml: the fixtures, the lists and the types of the client must say what it says.
const { load } = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown };
interface Operation {
  operationId: string;
  parameters?: Array<{ $ref?: string; name?: string; in?: string; required?: boolean; schema?: OpenApiSchema }>;
  responses: Record<string, { $ref?: string; headers?: Record<string, unknown> }>;
}
const spec = load(readFileSync(process.env.CONTRACT_SNAPSHOT ?? new URL('../../contracts/ms-distribution.openapi.yaml', import.meta.url), 'utf8')) as OpenApiDocument & {
  info: { description: string };
  components: { schemas: Record<string, OpenApiSchema>; parameters: Record<string, { name: string; required: boolean }> };
  paths: Record<string, Record<string, Operation>>;
};
const { schemas } = spec.components;
const properties = (name: string) => schemas[name].properties!;
const BASE = '/api/v1/requests';
const operations = Object.entries(spec.paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, operation]) => ({ path, method, operation })));
const named = (id: string) => operations.find(({ operation }) => operation.operationId === id)!.operation;

/** Every member of the types of the client, as the compiler sees them. */
const MODELED = {
  Request: {
    id: true, hospitalCode: true, bloodType: true, component: true, quantity: true, priority: true, status: true, statusReason: true, pendingStep: true, attempts: true,
    reservationId: true, reservedUntil: true, reservationExpiringSoon: true, units: true, createdAt: true, updatedAt: true, version: true,
  } satisfies Record<keyof BloodRequest, true>,
  RequestUnit: { unitId: true, bankId: true, expiresAt: true } satisfies Record<keyof RequestUnit, true>,
  RequestPage: { items: true, page: true, size: true, totalItems: true, totalPages: true } satisfies Record<keyof BloodRequestPage, true>,
  RequestHistoryPage: { requestId: true, items: true, page: true, size: true, totalItems: true, totalPages: true } satisfies Record<keyof RequestHistoryPage, true>,
  RequestStatusChange: { from: true, to: true, reason: true, actor: true, at: true } satisfies Record<keyof RequestStatusChange, true>,
  CreateRequest: { hospitalCode: true, bloodType: true, component: true, quantity: true, priority: true } satisfies Record<keyof CreateBloodRequest, true>,
};

describe('the ms-distribution snapshot', () => {
  it('uses only keywords the validator implements', () => {
    expect(() => assertSupportedDocument(spec)).not.toThrow();
  });

  it('documents exactly the seven operations the client calls', () => {
    expect(operations.map(({ method, path, operation }) => `${method} ${path} ${operation.operationId}`).sort()).toEqual(
      [
        `post ${BASE} createRequest`,
        `get ${BASE} listRequests`,
        `get ${BASE}/{id} getRequest`,
        `get ${BASE}/{id}/history getRequestHistory`,
        `post ${BASE}/{id}/cancel cancelRequest`,
        `post ${BASE}/{id}/dispatch dispatchRequest`,
        `post ${BASE}/{id}/deliver deliverRequest`,
      ].sort(),
    );
  });

  it('answers the statuses the client handles, so a new one is noticed', () => {
    const statuses = (id: string) => Object.keys(named(id).responses).sort();

    expect(statuses('createRequest')).toEqual(['202', '400', '401', '403', '409', '422']);
    expect(statuses('listRequests')).toEqual(['200', '400', '401', '403']);
    for (const id of ['getRequest', 'getRequestHistory']) expect(statuses(id)).toEqual(['200', '400', '401', '403', '404']);
    expect(statuses('cancelRequest')).toEqual(['200', '400', '401', '403', '404', '409', '412', '428']);
    for (const id of ['dispatchRequest', 'deliverRequest']) expect(statuses(id)).toEqual(['202', '400', '401', '403', '404', '409', '412', '428']);
  });

  it('requires the Idempotency-Key to create and the If-Match on the other writes', () => {
    expect(named('createRequest').parameters).toEqual([expect.objectContaining({ name: 'Idempotency-Key', in: 'header', required: true })]);
    for (const id of ['cancelRequest', 'dispatchRequest', 'deliverRequest']) {
      expect(named(id).parameters?.map((entry) => (entry as { $ref?: string }).$ref)).toContain('#/components/parameters/IfMatch');
    }
    expect(spec.components.parameters.IfMatch).toMatchObject({ name: 'If-Match', required: true });
  });

  it('declares exactly the members the client models', () => {
    for (const [name, members] of Object.entries(MODELED)) expect(Object.keys(properties(name)).sort(), name).toEqual(Object.keys(members).sort());
  });

  it('lists the values the client exports', () => {
    expect(schemas.BloodType.enum).toEqual([...BLOOD_TYPES]);
    expect(schemas.Component.enum).toEqual([...UNIT_COMPONENTS]);
    expect(schemas.Priority.enum).toEqual([...REQUEST_PRIORITIES]);
    expect(schemas.RequestStatus.enum).toEqual([...REQUEST_STATUSES]);
    expect(properties('Request').pendingStep.enum).toEqual([...PENDING_STEPS, null]);
    expect(properties('Request').statusReason.enum).toEqual([...STATUS_REASONS, null]);
    expect(properties('RequestStatusChange').reason.enum).toEqual([...STATUS_REASONS, null]);
  });

  it('bounds the quantity and the pages as the client does', () => {
    expect(properties('CreateRequest').quantity).toMatchObject({ minimum: 1, maximum: MAX_QUANTITY });
    expect(named('listRequests').parameters?.find((entry) => entry.name === 'size')?.schema).toMatchObject({ minimum: 1, maximum: 50, default: REQUEST_PAGE_SIZE });
  });

  it('names every error code the client branches on', () => {
    const codes = Object.values(DISTRIBUTION_PROBLEMS).map(({ type }) => type.split('/').pop());

    for (const code of codes) expect(spec.info.description, code).toContain(`\`${code}\``);
  });
});

describe('the fixtures', () => {
  it('are requests, pages and histories of the contract', () => {
    for (const request of DISTRIBUTION_REQUESTS) {
      expect(validateAgainstSchema(spec, 'Request', request), request.id).toEqual([]);
      expect(validateAgainstSchema(spec, 'RequestHistoryPage', requestHistoryPageOf(request.id, requestHistoryOf(request))), request.id).toEqual([]);
    }
    expect(validateAgainstSchema(spec, 'RequestPage', requestPageOf(byQueue(DISTRIBUTION_REQUESTS)))).toEqual([]);
  });

  it('are problems of the contract', () => {
    for (const problem of Object.values(DISTRIBUTION_PROBLEMS)) expect(validateAgainstSchema(spec, 'Problem', problem), problem.type).toEqual([]);
  });
});
