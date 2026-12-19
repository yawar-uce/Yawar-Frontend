import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { BrowserContext, Page, Route } from '@playwright/test';
import type { BloodRequest } from '@yawar/shared/distribution';
import { HOSPITAL_QUITO } from '@yawar/shared/testing/distribution';
import { createDistributionService, type DistributionCall, type Saga } from '@yawar/shared/testing/distributionBackend';
import { validateAgainstSchema, type OpenApiDocument } from '../../shared/src/testing/openapiSchema';
import { checkProblemText, reportViolation } from './contractGuard';

const { load } = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown };

// contracts/ms-distribution.openapi.yaml is a byte-equal copy of the backend's docs/openapi/ms-distribution.yaml.
const CONTRACT = load(readFileSync(new URL('../../contracts/ms-distribution.openapi.yaml', import.meta.url), 'utf8')) as OpenApiDocument;

export interface DistributionBackend {
  calls: DistributionCall[];
  /** The calls that change something. */
  writes(): DistributionCall[];
  request(id: string): BloodRequest | undefined;
  /** Somebody else changes the request behind the back of the screen: its version moves on. */
  change(id: string, fields: Partial<BloodRequest>): void;
  /** The next write is done, but its answer is lost: the gateway says 504. */
  loseNextAnswer(): void;
}

/** The claims of the token, read the way a gateway does: the payload only, the signature is not the mock's business. */
function claimsOf(authorization: string | undefined): { sub?: string; realm_access?: { roles?: string[] } } {
  const payload = authorization?.slice('Bearer '.length).split('.')[1];
  return payload ? JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) : {};
}

/**
 * The simulated ms-distribution (@yawar/shared/testing/distributionBackend, the same the unit tests use) behind the gateway of a
 * test: the roles come from the token and `site` is the hospital of the account. Every body it serves is checked against the
 * contract (contractGuard.ts). Add it AFTER `mockBackend`: its routes take priority for /api/v1/requests.
 */
export async function distributionBackend(
  page: Page | BrowserContext,
  { origin = 'http://localhost:5173', site = HOSPITAL_QUITO, saga }: { origin?: string; site?: string; saga?: Saga } = {},
): Promise<DistributionBackend> {
  const CORS = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization,content-type,if-match,accept,idempotency-key',
    'Access-Control-Allow-Methods': 'GET,PUT,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Expose-Headers': 'ETag,Location,X-Data-Age,Retry-After',
  };
  const service = createDistributionService({ saga });
  const calls: DistributionCall[] = [];
  let lose = false;

  await page.route(/^http:\/\/localhost:8000\/api\/v1\/requests(?=[/?]|$)/, async (route: Route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(request.url());
    const headers = request.headers();
    const gateway = (status: number) =>
      route.fulfill({ status, headers: { ...CORS, 'Content-Type': 'application/problem+json' }, body: JSON.stringify({ type: 'about:blank', status }) });
    if (!headers.authorization) return route.fulfill({ status: 401, headers: CORS });

    const text = request.postData();
    const call: DistributionCall = {
      method: request.method(),
      path: url.pathname,
      query: url.searchParams,
      body: text ? JSON.parse(text) : undefined,
      ifMatch: headers['if-match'] ?? null,
      idempotencyKey: headers['idempotency-key'] ?? null,
    };
    calls.push(call);
    const { sub, realm_access: realm } = claimsOf(headers.authorization);
    const answer = service.handle(call, { roles: realm?.roles ?? [], site, sub });
    if (answer.schema) {
      for (const problem of validateAgainstSchema(CONTRACT, answer.schema, answer.body)) reportViolation('ms-distribution', `${call.method} ${call.path}`, problem);
    }
    if (answer.schema === 'Problem') checkProblemText('ms-distribution', `${call.method} ${call.path}`, answer.body);
    if (lose && call.method !== 'GET') {
      lose = false;
      return gateway(504);
    }
    return route.fulfill({
      status: answer.status,
      headers: { ...CORS, 'Content-Type': answer.status < 400 ? 'application/json' : 'application/problem+json', ...answer.headers },
      body: JSON.stringify(answer.body),
    });
  });

  return {
    calls,
    writes: () => calls.filter(({ method }) => method !== 'GET'),
    request: service.request,
    change: (id, fields) => void service.change(id, fields),
    loseNextAnswer: () => {
      lose = true;
    },
  };
}
