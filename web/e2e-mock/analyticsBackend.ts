import type { BrowserContext, Page, Route } from '@playwright/test';
import { createAnalyticsService, type AnalyticsCall, type AnalyticsData } from '@yawar/shared/testing/analyticsBackend';
import { readContract } from '../../shared/src/testing/contractDocument';
import { validateAgainstSchema } from '../../shared/src/testing/openapiSchema';
import { checkProblemText, reportViolation } from './contractGuard';

// contracts/ms-analytics.openapi.yaml is a byte-equal copy of the backend's docs/openapi/ms-analytics.yaml.
const CONTRACT = readContract('ms-analytics');
const BASE = '/api/v1/analytics';

/** The roles of the token, read the way a gateway does: the payload only, the signature is not the mock's business. */
function rolesOf(authorization: string): string[] {
  const payload = authorization.slice('Bearer '.length).split('.')[1];
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { realm_access?: { roles?: string[] } };
  return claims.realm_access?.roles ?? [];
}

/**
 * The simulated ms-analytics (@yawar/shared/testing/analyticsBackend, the same the unit tests use) behind the gateway of a test:
 * the roles come from the token. Every JSON body it serves is checked against the contract (contractGuard.ts); a report is a
 * file and goes out as it is. Add it AFTER `mockBackend`. `log()` gives the calls, in order, as «METHOD /path?query» under
 * /api/v1/analytics.
 */
export async function analyticsBackend(page: Page | BrowserContext, { origin = 'http://localhost:5173', ...data }: AnalyticsData & { origin?: string } = {}) {
  const CORS = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization,content-type,accept,idempotency-key',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Expose-Headers': 'Location,X-Data-Age,Retry-After,Content-Disposition',
  };
  const service = createAnalyticsService(data);
  const calls: AnalyticsCall[] = [];

  await page.route(/^http:\/\/localhost:8000\/api\/v1\/analytics(?=[/?]|$)/, async (route: Route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const headers = request.headers();
    if (!headers.authorization) return route.fulfill({ status: 401, headers: CORS });

    const url = new URL(request.url());
    const text = request.postData();
    const call: AnalyticsCall = { method: request.method(), path: url.pathname, query: url.searchParams, body: text ? JSON.parse(text) : undefined, idempotencyKey: headers['idempotency-key'] ?? null };
    calls.push(call);
    const where = `${call.method} ${call.path}`;
    const { status, body, schema, headers: extra, file } = service.handle(call, rolesOf(headers.authorization));
    if (file) return route.fulfill({ status, headers: { ...CORS, ...extra }, body: String(body) });
    if (schema) for (const problem of validateAgainstSchema(CONTRACT, schema, body)) reportViolation('ms-analytics', where, problem);
    if (schema === 'Problem') checkProblemText('ms-analytics', where, body);
    return route.fulfill({
      status,
      headers: { ...CORS, ...(body !== undefined && { 'Content-Type': status < 400 ? 'application/json' : 'application/problem+json' }), ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  });

  const log = () => calls.map(({ method, path, query }) => `${method} ${path.slice(BASE.length)}${query.size > 0 ? `?${query.toString()}` : ''}`);
  return { ...service, calls, log, writes: () => calls.filter(({ method }) => method !== 'GET') };
}
