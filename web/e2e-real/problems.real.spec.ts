import { expect, test, type APIResponse } from '@playwright/test';
import { problemTextErrors, type ProblemService } from '@yawar/shared/testing/problemTexts';
import { API, COLD_CHAIN, signIn, SPRING_GATEWAY, staff, tokenOf } from './support';

// The words of contracts/problem-texts.json, which the simulated backends use, against what the services really answer. Only
// requests that are refused before anything is written.

const NONE = '00000000-0000-4000-8000-000000000000';
const JSON_BODY = { 'content-type': 'application/json' };

test('the services answer the errors of contracts/problem-texts.json', async ({ page, browser }) => {
  const tokens = {
    recruitment: await tokenOf(page, () => signIn(page, staff('yw.recruit02'), '/staff/points')),
    admin: '',
    hospital: '',
    logistics: '',
  };
  for (const [name, user, path] of [['admin', 'yw.admin01', '/staff/inventory'], ['hospital', 'yw.hospital02', '/staff/stock'], ['logistics', 'yw.logistics02', '/staff/inventory']] as const) {
    const other = await (await browser.newContext()).newPage();
    tokens[name] = await tokenOf(other, () => signIn(other, staff(user), path));
  }
  const ask = (as: keyof typeof tokens, method: string, path: string, options: { headers?: Record<string, string>; data?: unknown } = {}) =>
    page.request.fetch(`${API}/api/v1${path}`, { method, data: options.data as object, headers: { ...JSON_BODY, authorization: tokens[as], ...options.headers } });

  const refusals: Array<[ProblemService, number, string, Parameters<typeof ask>]> = [
    ['ms-appointments', 404, 'point-not-found', ['recruitment', 'GET', `/donation-points/${NONE}`]],
    ['ms-appointments', 400, 'invalid-request', ['recruitment', 'GET', '/donation-points?size=51']],
    ['ms-appointments', 400, 'idempotency-key-required', ['recruitment', 'POST', `/appointments/${NONE}/donation`]],
    ['ms-appointments', 400, 'idempotency-key-invalid', ['recruitment', 'POST', `/appointments/${NONE}/donation`, { headers: { 'idempotency-key': 'x' } }]],
    ['ms-appointments', 404, 'appointment-not-found', ['recruitment', 'POST', `/appointments/${NONE}/donation`, { headers: { 'idempotency-key': crypto.randomUUID() } }]],
    ['ms-inventory', 404, 'unit-not-found', ['admin', 'GET', `/units/${NONE}`]],
    ['ms-inventory', 400, 'invalid-request', ['admin', 'GET', '/units?size=51']],
    ['ms-inventory', 428, 'if-match-required', ['admin', 'PUT', '/thresholds', { data: { defaultMinimum: 5, rules: [] } }]],
    ['ms-inventory', 412, 'stale-thresholds', ['admin', 'PUT', '/thresholds', { data: { defaultMinimum: 5, rules: [] }, headers: { 'if-match': '"99999"' } }]],
    ['ms-distribution', 404, 'request-not-found', ['hospital', 'GET', `/requests/${NONE}`]],
    ['ms-distribution', 400, 'invalid-request', ['hospital', 'GET', '/requests?size=51']],
    ['ms-distribution', 400, 'idempotency-key-required', ['hospital', 'POST', '/requests', { data: { bloodType: 'O_NEG', component: 'WHOLE_BLOOD', quantity: 1, priority: 'ROUTINE' } }]],
    // The body is read before the key.
    ['ms-distribution', 400, 'invalid-request', ['hospital', 'POST', '/requests', { data: { bloodType: 'O_NEG', component: 'WHOLE_BLOOD', quantity: 1, priority: 'NONE' } }]],
    ['ms-cold-chain', 404, 'fridge-not-found', ['logistics', 'GET', `/fridges/${NONE}`]],
    ['ms-cold-chain', 400, 'invalid-request', ['logistics', 'GET', '/fridges?size=51']],
  ];
  for (const [service, status, code, request] of refusals.filter(([service]) => COLD_CHAIN || service !== 'ms-cold-chain')) {
    await test.step(`${service} ${status} ${code}`, async () => {
      const answer = await ask(...request);
      expect.soft(answer.status(), `${request[1]} ${request[2]}`).toBe(status);
      const body = await answer.json().catch(() => undefined);
      expect.soft(body?.type).toBe(`https://yawar.ec/problems/${code}`);
      expect.soft(problemTextErrors(service, body)).toEqual([]);
    });
  }

  // Without the role, or without a token, the edge proxy answers with no body; the Spring gateway, with a problem of no type.
  const refusal = async (answer: APIResponse) => [answer.status(), SPRING_GATEWAY ? (await answer.json()).type : await answer.text()];
  const nothing = SPRING_GATEWAY ? 'about:blank' : '';
  const forbidden = await ask('hospital', 'PUT', '/thresholds', { data: { defaultMinimum: 5, rules: [] }, headers: { 'if-match': '"1"' } });
  expect(await refusal(forbidden)).toEqual([403, nothing]);
  const anonymous = await page.request.get(`${API}/api/v1/units`);
  expect(await refusal(anonymous)).toEqual([401, nothing]);
});
