import { describe, expect, it } from 'vitest';
import { readContract } from './contractDocument';
import { validateAgainstSchema } from './openapiSchema';
import { problemTextErrors } from './problemTexts';
import { createTraceabilityBackend, createTraceabilityService } from './traceabilityBackend';
import { CHAIN_DELIVERED, CHAIN_DISCARDED, CHAIN_INCOMPLETE, DONATION_ID, DONOR_ID, INTEGRITY_BROKEN, TRACE_REQUEST_ID } from './traceabilityFixtures';

// The simulated ms-traceability answers what the contract says: the roles, the filters, the errors and every body.
const spec = readContract('ms-traceability');
const BASE = '/api/v1/traceability';
const ROLES = ['donor', 'recruitment', 'logistics', 'hospital', 'administrator', 'auditor'];
const service = createTraceabilityService();
const ask = (path: string, role = 'auditor') => {
  const url = new URL(`http://gateway${BASE}${path}`);
  return service.handle(url.pathname, url.searchParams, [role]);
};
type Items = { items: Array<{ unitId: string }> };
const units = (path: string, role?: string) => (ask(path, role).body as Items).items.map(({ unitId }) => unitId);

describe('the simulated ms-traceability', () => {
  it.each([
    ['/units', ['logistics', 'administrator', 'auditor']],
    [`/units?donorId=${DONOR_ID}`, ['administrator', 'auditor']],
    [`/units/${CHAIN_DELIVERED.unitId}`, ['logistics', 'administrator', 'auditor']],
    ['/events', ['administrator', 'auditor']],
    ['/integrity', ['administrator', 'auditor']],
    ['/events/export?from=2026-12-01&to=2026-12-14', ['administrator', 'auditor']],
  ])('%s answers 200 to %j and 403 to the rest', (path, allowed) => {
    expect(ROLES.filter((role) => ask(path, role).status === 200)).toEqual(allowed);
    expect(ROLES.filter((role) => ask(path, role).status === 403)).toEqual(ROLES.filter((role) => !allowed.includes(role)));
  });

  it('serves bodies of the contract, errors with their words included', () => {
    const paths = ['/units', '/units?size=99', '/units?unitId=x', `/units/${CHAIN_INCOMPLETE.unitId}`, `/units/${DONOR_ID}`, '/events', '/events?from=x', '/integrity', '/events/export', '/events/export?from=2026-01-01&to=2026-12-14'];
    for (const path of paths) {
      const { schema, body } = ask(path);
      expect(schema, path).toBeDefined();
      expect(validateAgainstSchema(spec, schema!, body), path).toEqual([]);
      if (schema === 'Problem') expect(problemTextErrors('ms-traceability', body), path).toEqual([]);
    }
    expect(paths.map((path) => ask(path).status)).toEqual([200, 400, 400, 200, 404, 200, 400, 200, 400, 400]);
  });

  it('leaves the donor out of every answer to logistics, and refuses their search by donor with a reason', () => {
    for (const path of ['/units', `/units/${CHAIN_DELIVERED.unitId}`]) {
      expect(JSON.stringify(ask(path).body)).toContain(DONOR_ID);
      expect(JSON.stringify(ask(path, 'logistics').body)).not.toContain('donorId');
    }
    expect(ask(`/units?donorId=${DONOR_ID}`, 'logistics').body).toMatchObject({ type: 'https://yawar.ec/problems/donor-filter-not-allowed' });
  });

  it('filters by unit, donation, request (also a released one) and donor', () => {
    expect(units(`/units?unitId=${CHAIN_INCOMPLETE.unitId}`)).toEqual([CHAIN_INCOMPLETE.unitId]);
    expect(units(`/units?donationId=${DONATION_ID}`)).toEqual([CHAIN_DISCARDED.unitId, CHAIN_DELIVERED.unitId]);
    expect(units(`/units?requestId=${TRACE_REQUEST_ID}`)).toEqual([CHAIN_DELIVERED.unitId]);
    expect(units(`/units?requestId=${CHAIN_DELIVERED.reservations[0].requestId}`)).toEqual([CHAIN_DELIVERED.unitId]);
    expect(units(`/units?donorId=${DONOR_ID}`)).toHaveLength(2);
    expect(units(`/units?unitId=${DONOR_ID}`)).toEqual([]);
  });

  it('filters the ledger by type, aggregate and local dates, and checks it in parts', () => {
    const positions = (path: string) => (ask(path).body as { items: Array<{ position: number }> }).items.map(({ position }) => position);
    expect(positions('/events')).toEqual([141, 140, 132, 101]);
    expect(positions('/events?eventType=inventory.unit.discarded')).toEqual([141]);
    expect(positions(`/events?aggregateId=${CHAIN_INCOMPLETE.unitId}`)).toEqual([140]);
    expect(positions('/events?from=2026-12-11&to=2026-12-12')).toEqual([132]);
    expect(ask('/integrity').body).toMatchObject({ finished: false, nextPosition: 101 });
    expect(ask('/integrity?fromPosition=101').body).toMatchObject({ finished: true, valid: true, checkedRows: 41 });
    expect(createTraceabilityService({ broken: true }).handle(`${BASE}/integrity`, new URLSearchParams('fromPosition=101'), ['auditor']).body).toMatchObject({
      valid: false,
      firstBrokenPosition: INTEGRITY_BROKEN.firstBrokenPosition,
    });
  });

  it('is a fetch for the real client, and a test can answer a call itself', async () => {
    const backend = createTraceabilityBackend({ roles: ['auditor'], intercept: (path) => (path.endsWith('/events') ? new Response(null, { status: 503 }) : undefined) });

    expect((await backend.fetch(`http://gateway${BASE}/units?page=0`)).status).toBe(200);
    expect((await backend.fetch(`http://gateway${BASE}/events`)).status).toBe(503);
    expect((await backend.fetch(`http://gateway/api/v1/donation-points`)).status).toBe(200);
    const csv = await backend.fetch(`http://gateway${BASE}/events/export?from=2026-12-01&to=2026-12-14`);
    expect(csv.headers.get('Content-Disposition')).toBe('attachment; filename="yawar-events-2026-12-01-2026-12-14.csv"');
    expect(csv.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect((await csv.text()).split('\n')[0]).toContain('"position","eventId"');
    expect(backend.log()).toEqual(['/units?page=0', '/events', '/events/export?from=2026-12-01&to=2026-12-14']);
  });
});
