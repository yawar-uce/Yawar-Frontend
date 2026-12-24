import type { BrowserContext, Page, Route } from '@playwright/test';
import { createTraceabilityService, type TraceData } from '@yawar/shared/testing/traceabilityBackend';
import { readContract } from '../../shared/src/testing/contractDocument';
import { validateAgainstSchema } from '../../shared/src/testing/openapiSchema';
import { checkProblemText, reportViolation } from './contractGuard';

// contracts/ms-traceability.openapi.yaml is a byte-equal copy of the backend's docs/openapi/ms-traceability.yaml.
const CONTRACT = readContract('ms-traceability');

/** The roles of the token, read the way a gateway does: the payload only, the signature is not the mock's business. */
function rolesOf(authorization: string): string[] {
  const payload = authorization.slice('Bearer '.length).split('.')[1];
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { realm_access?: { roles?: string[] } };
  return claims.realm_access?.roles ?? [];
}

/**
 * The simulated ms-traceability (@yawar/shared/testing/traceabilityBackend, the same the unit tests use) behind the gateway of a
 * test. Every body it serves is checked against the contract (contractGuard.ts). Add it AFTER `mockBackend`. `calls` holds the
 * calls, in order, as «/path?query» under /api/v1/traceability.
 */
export async function traceabilityBackend(page: Page | BrowserContext, { origin = 'http://localhost:5173', ...data }: TraceData & { origin?: string } = {}) {
  const CORS = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization,content-type,accept',
    'Access-Control-Allow-Methods': 'GET,OPTIONS',
    'Access-Control-Expose-Headers': 'ETag,X-Data-Age,Retry-After,Content-Disposition',
  };
  const service = createTraceabilityService(data);
  const calls: string[] = [];

  await page.route(/^http:\/\/localhost:8000\/api\/v1\/traceability\//, async (route: Route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const { authorization } = request.headers();
    if (!authorization) return route.fulfill({ status: 401, headers: CORS });

    const url = new URL(request.url());
    const where = `GET ${url.pathname}`;
    calls.push(url.pathname.slice('/api/v1/traceability'.length) + url.search);
    const { status, body, schema, headers } = service.handle(url.pathname, url.searchParams, rolesOf(authorization));
    if (schema) for (const problem of validateAgainstSchema(CONTRACT, schema, body)) reportViolation('ms-traceability', where, problem);
    if (schema === 'Problem') checkProblemText('ms-traceability', where, body);
    return route.fulfill({
      status,
      headers: { ...CORS, 'Content-Type': status < 400 ? 'application/json' : 'application/problem+json', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
  });

  return { calls };
}
