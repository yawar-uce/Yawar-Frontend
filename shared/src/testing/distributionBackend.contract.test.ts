import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { createDistributionService, type Answer, type Caller, type DistributionCall } from './distributionBackend';
import { HOSPITAL_QUITO, REQUEST_DISPATCHED, REQUEST_EXPIRING, REQUEST_PENDING, REQUEST_RESERVED } from './distributionFixtures';
import { validateAgainstSchema, type OpenApiDocument } from './openapiSchema';

// The simulated service must itself follow the contract: every body it serves is validated against the snapshot.
const { load } = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown };
const spec = load(readFileSync(new URL('../../../contracts/ms-distribution.openapi.yaml', import.meta.url), 'utf8')) as OpenApiDocument;
const HOSPITAL: Caller = { roles: ['hospital'], site: HOSPITAL_QUITO };
const LOGISTICS: Caller = { roles: ['logistics'] };
const BODY = { bloodType: 'O_NEG', component: 'RBC', quantity: 2, priority: 'URGENT' };

function open(options?: Parameters<typeof createDistributionService>[0]) {
  const service = createDistributionService(options);
  const call = (caller: Caller, method: string, path: string, more: Partial<DistributionCall> = {}): Answer => {
    const url = new URL(`/api/v1/requests${path}`, 'http://gateway');
    const answer = service.handle({ method, path: url.pathname, query: url.searchParams, body: undefined, ifMatch: null, idempotencyKey: null, ...more }, caller);
    if (answer.schema) expect(validateAgainstSchema(spec, answer.schema, answer.body), `${method} ${path}`).toEqual([]);
    return answer;
  };
  return { service, call };
}
const codeOf = (answer: Answer) => (answer.body as { type: string }).type.split('/').pop();
const ids = (answer: Answer) => (answer.body as { items: { id: string }[] }).items.map((item) => item.id);

describe('the simulated ms-distribution', () => {
  it('gives a hospital only its own requests, the newest first, and the staff the work queue', () => {
    const { call } = open();

    expect(ids(call(HOSPITAL, 'GET', '')).slice(0, 2)).toEqual([REQUEST_PENDING.id, REQUEST_RESERVED.id]);
    expect(ids(call(HOSPITAL, 'GET', ''))).not.toContain(REQUEST_EXPIRING.id);
    expect(ids(call(LOGISTICS, 'GET', '')).slice(0, 3)).toEqual([REQUEST_EXPIRING.id, REQUEST_RESERVED.id, REQUEST_PENDING.id]);
    expect(ids(call(LOGISTICS, 'GET', '?status=PENDING&status=DISPATCHED'))).toEqual([REQUEST_PENDING.id, REQUEST_DISPATCHED.id]);
    expect(codeOf(call(HOSPITAL, 'GET', `/${REQUEST_EXPIRING.id}`))).toBe('request-not-found');
    expect(call(LOGISTICS, 'GET', '?size=51&page=x').body).toMatchObject({ fields: ['page', 'size'] });
  });

  it('creates once per Idempotency-Key and reserves in two reads', () => {
    const { service, call } = open();
    const before = service.all().length;
    const first = call(HOSPITAL, 'POST', '', { body: BODY, idempotencyKey: 'key-00001' });

    expect(first).toMatchObject({ status: 202, body: { status: 'PENDING', pendingStep: null, hospitalCode: HOSPITAL_QUITO } });
    expect(call(HOSPITAL, 'POST', '', { body: BODY, idempotencyKey: 'key-00001' }).body).toEqual(first.body);
    expect(service.all()).toHaveLength(before + 1);
    expect(codeOf(call(HOSPITAL, 'POST', '', { body: { ...BODY, quantity: 3 }, idempotencyKey: 'key-00001' }))).toBe('idempotency-key-reused');
    const { id } = first.body as { id: string };
    expect(call(HOSPITAL, 'GET', `/${id}`).body).toMatchObject({ status: 'PENDING', pendingStep: 'RESERVE' });
    expect(call(HOSPITAL, 'GET', `/${id}`).body).toMatchObject({ status: 'RESERVED', pendingStep: null });
    expect((call(HOSPITAL, 'GET', `/${id}/history`).body as { items: unknown[] }).items).toHaveLength(2);
  });

  it('checks the hospital logistics names and the fields', () => {
    const { call } = open();
    const post = (body: unknown) => call(LOGISTICS, 'POST', '', { body, idempotencyKey: 'key-00002' });

    expect(post(BODY).body).toMatchObject({ fields: ['hospitalCode'] });
    expect(post({ ...BODY, hospitalCode: 'otro' }).body).toMatchObject({ code: 'unknown-hospital' });
    expect(post({ ...BODY, quantity: 51, hospitalCode: 'quito-hcam' }).body).toMatchObject({ fields: ['quantity'] });
    expect(codeOf(call(HOSPITAL, 'POST', '', { body: BODY }))).toBe('idempotency-key-required');
    // The real service reads the body before the key (web/e2e-real/problems.real.spec.ts).
    expect(codeOf(call(HOSPITAL, 'POST', '', { body: { ...BODY, quantity: 0 } }))).toBe('invalid-request');
  });

  it('checks the role, the version, the step in progress and the transition of a write', () => {
    const { call } = open({ saga: 'silent' });
    const dispatch = (ifMatch: string | null, id = REQUEST_RESERVED.id) => call(LOGISTICS, 'POST', `/${id}/dispatch`, { ifMatch });

    expect(call({ roles: ['auditor'] }, 'POST', `/${REQUEST_RESERVED.id}/dispatch`).status).toBe(403);
    expect([dispatch(null), dispatch('"1"'), dispatch('"0"', REQUEST_PENDING.id)].map(codeOf)).toEqual(['if-match-required', 'stale-request', 'invalid-request-transition']);
    expect(dispatch('"2"')).toMatchObject({ status: 202, body: { status: 'RESERVED', pendingStep: 'DISPATCH' }, headers: { ETag: '"3"' } });
    expect(codeOf(dispatch('"3"'))).toBe('saga-step-in-progress');
    expect(codeOf(call(HOSPITAL, 'POST', `/${REQUEST_RESERVED.id}/cancel`, { ifMatch: '"3"' }))).toBe('saga-step-in-progress');
  });
});
