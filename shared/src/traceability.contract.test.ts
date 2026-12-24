import { describe, expect, it } from 'vitest';
import {
  BROKEN_REASONS,
  MISSING_LINKS,
  RESERVATION_STATUSES,
  TRACE_PAGE_MAX,
  TRACE_PAGE_SIZE,
  TRACE_PAGE_SIZE_MAX,
  UNIT_STATES,
  type Destination,
  type Donation,
  type Excursion,
  type IntegrityReport,
  type LedgerEvent,
  type Page,
  type TimelineEvent,
  type UnitChain,
  type UnitReservation,
  type UnitSummary,
} from './traceability';
import { LEDGER_ROLES, TRACE_ROLES } from './traceabilityAccess';
import { readContract } from './testing/contractDocument';
import { assertSupportedDocument, validateAgainstSchema, type OpenApiParameter } from './testing/openapiSchema';
import {
  INTEGRITY_BROKEN,
  INTEGRITY_PARTIAL,
  INTEGRITY_VALID,
  LEDGER_EVENTS,
  summaryOfChain,
  TRACE_CHAINS,
  TRACEABILITY_PROBLEMS,
  tracePageOf,
  withoutDonor,
} from './testing/traceabilityFixtures';
import { problemTextErrors } from './testing/problemTexts';

// Contract test of the traceability against contracts/ms-traceability.openapi.yaml, a byte-equal copy of the backend's
// docs/openapi/ms-traceability.yaml: the fixtures, the lists, the roles and the types of the client must say what it says.
const spec = readContract('ms-traceability');
const { info, components } = spec as unknown as { info: { description: string }; components: { parameters: Record<string, OpenApiParameter> } };
const schemas = spec.components!.schemas!;
const BASE = '/api/v1/traceability';
const operations = Object.entries(spec.paths!).flatMap(([path, methods]) => Object.entries(methods).map(([method, operation]) => ({ call: `${method} ${path.replace(BASE, '')}`, operation })));
const named = (id: string) => operations.find(({ operation }) => operation.operationId === id)!.operation;
/** The names of the query parameters of an operation, the shared ones included. */
const parametersOf = (id: string) =>
  (named(id).parameters ?? []).map((entry) => ('$ref' in entry ? components.parameters[String(entry.$ref).split('/').pop()!].name : entry.name));

/** Every member of the types of the client, as the compiler sees them. */
const MODELED = {
  UnitSummary: {
    unitId: true, donationId: true, donorId: true, component: true, bloodType: true, state: true, stateReason: true, hospitalCode: true, requestId: true, complete: true,
    missingLinks: true, lastEventAt: true,
  } satisfies Record<keyof UnitSummary, true>,
  UnitPage: { items: true, page: true, size: true, totalItems: true, totalPages: true } satisfies Record<keyof Page<UnitSummary>, true>,
  EventPage: { items: true, page: true, size: true, totalItems: true, totalPages: true } satisfies Record<keyof Page<LedgerEvent>, true>,
  UnitChain: {
    unitId: true, component: true, bloodType: true, state: true, stateReason: true, bankId: true, fridgeId: true, collectedAt: true, expiresAt: true, complete: true,
    missingLinks: true, donation: true, excursions: true, reservations: true, destination: true, timeline: true,
  } satisfies Record<keyof UnitChain, true>,
  Donation: { donationId: true, donorId: true, appointmentId: true, pointId: true, donatedAt: true } satisfies Record<keyof Donation, true>,
  Excursion: {
    excursionId: true, fridgeId: true, fridgeLabel: true, startedAt: true, endedAt: true, exceededAllowedTime: true, minTemperature: true, maxTemperature: true, affectedUnit: true,
    demo: true,
  } satisfies Record<keyof Excursion, true>,
  UnitReservation: {
    reservationId: true, requestId: true, hospitalCode: true, status: true, reservedAt: true, dispatchedAt: true, deliveredAt: true, releasedAt: true, releaseReason: true,
  } satisfies Record<keyof UnitReservation, true>,
  Destination: { hospitalCode: true, requestId: true, reservationId: true, dispatchedAt: true, deliveredAt: true } satisfies Record<keyof Destination, true>,
  TimelineEvent: { position: true, eventId: true, eventType: true, producer: true, occurredAt: true } satisfies Record<keyof TimelineEvent, true>,
  LedgerEvent: {
    position: true, eventId: true, eventType: true, aggregateId: true, aggregateVersion: true, occurredAt: true, recordedAt: true, producer: true, correlationId: true, payload: true,
    previousHash: true, hash: true,
  } satisfies Record<keyof LedgerEvent, true>,
  IntegrityReport: {
    valid: true, finished: true, checkedRows: true, lastPosition: true, nextPosition: true, firstBrokenPosition: true, reason: true, checkedAt: true,
  } satisfies Record<keyof IntegrityReport, true>,
};

describe('the ms-traceability snapshot', () => {
  it('uses only keywords the validator implements', () => {
    expect(() => assertSupportedDocument(spec)).not.toThrow();
  });

  it('documents exactly the five operations the client calls', () => {
    expect(operations.map(({ call, operation }) => `${call} ${operation.operationId}`).sort()).toEqual(
      ['get /units searchUnits', 'get /units/{id} getUnitChain', 'get /events listEvents', 'get /events/export exportEvents', 'get /integrity verifyIntegrity'].sort(),
    );
  });

  it('takes the parameters the client sends', () => {
    expect(parametersOf('searchUnits')).toEqual(['unitId', 'donationId', 'requestId', 'donorId', 'page', 'size']);
    expect(parametersOf('listEvents')).toEqual(['eventType', 'aggregateId', 'from', 'to', 'page', 'size']);
    expect(parametersOf('exportEvents')).toEqual(['eventType', 'aggregateId', 'from', 'to']);
    expect(parametersOf('verifyIntegrity')).toEqual(['fromPosition']);
  });

  it('answers the statuses the client handles, so a new one is noticed', () => {
    for (const { operation } of operations) {
      const statuses = operation.operationId === 'getUnitChain' ? ['200', '400', '401', '403', '404'] : ['200', '400', '401', '403'];
      expect(Object.keys(operation.responses ?? {}).sort(), operation.operationId).toEqual(statuses);
    }
  });

  it('gives each operation to the roles of the client', () => {
    const rolesOf = (operation: string) => {
      const row = info.description.split('\n').find((line) => line.startsWith(`| \`GET ${BASE}${operation}\` |`))!;
      return row.split('|')[2].split(',').map((role) => role.trim()).sort();
    };
    for (const operation of ['/units', '/units/{id}']) expect(rolesOf(operation), operation).toEqual([...TRACE_ROLES].sort());
    for (const operation of ['/units?donorId=', '/events', '/integrity', '/events/export']) expect(rolesOf(operation), operation).toEqual([...LEDGER_ROLES].sort());
  });

  it('declares exactly the members the client models', () => {
    for (const [name, members] of Object.entries(MODELED)) expect(Object.keys(schemas[name].properties!).sort(), name).toEqual(Object.keys(members).sort());
  });

  it('lists the values the client exports', () => {
    expect(schemas.UnitState.enum).toEqual([...UNIT_STATES]);
    expect(schemas.MissingLink.enum).toEqual([...MISSING_LINKS]);
    expect(schemas.UnitReservation.properties!.status.enum).toEqual([...RESERVATION_STATUSES]);
    expect(schemas.IntegrityReport.properties!.reason.enum).toEqual([...BROKEN_REASONS, null]);
  });

  it('bounds the pages as the client does', () => {
    expect(components.parameters.page.schema).toMatchObject({ minimum: 0, maximum: TRACE_PAGE_MAX, default: 0 });
    expect(components.parameters.size.schema).toMatchObject({ minimum: 1, maximum: TRACE_PAGE_SIZE_MAX, default: TRACE_PAGE_SIZE });
  });
});

describe('the fixtures', () => {
  it('are chains, pages, events and reports of the contract, with the donor and without', () => {
    for (const chain of TRACE_CHAINS) {
      expect(validateAgainstSchema(spec, 'UnitChain', chain), chain.unitId).toEqual([]);
      expect(validateAgainstSchema(spec, 'UnitChain', withoutDonor(chain)), chain.unitId).toEqual([]);
    }
    const page = tracePageOf(TRACE_CHAINS.map(summaryOfChain));
    expect(validateAgainstSchema(spec, 'UnitPage', page)).toEqual([]);
    expect(validateAgainstSchema(spec, 'UnitPage', withoutDonor(page))).toEqual([]);
    expect(validateAgainstSchema(spec, 'EventPage', tracePageOf(LEDGER_EVENTS))).toEqual([]);
    for (const report of [INTEGRITY_VALID, INTEGRITY_PARTIAL, INTEGRITY_BROKEN]) expect(validateAgainstSchema(spec, 'IntegrityReport', report)).toEqual([]);
  });

  it('leave no trace of the donor for logistics', () => {
    expect(JSON.stringify(TRACE_CHAINS)).toContain('donorId');
    expect(JSON.stringify(withoutDonor(TRACE_CHAINS))).not.toContain('donorId');
  });

  it('are problems of the contract, with the words the service answers', () => {
    for (const problem of Object.values(TRACEABILITY_PROBLEMS)) {
      expect(validateAgainstSchema(spec, 'Problem', problem), problem.type).toEqual([]);
      expect(problemTextErrors('ms-traceability', problem), problem.type).toEqual([]);
      expect(info.description).toContain(`\`${problem.type!.split('/').pop()}\``);
    }
  });
});
