import type { BrowserContext, Page, Route } from '@playwright/test';
import type { PointPageResponse } from '../../shared/src/points';
import { POINTS_PAGE_FIRST, POINTS_PAGE_LAST } from '../../shared/src/testing/appointmentsFixtures';

/**
 * The backend of the web app without a backend (YAW-223): Keycloak and the API Gateway are answered by `page.route`, so
 * the scenarios run in every pull request. Keycloak answers the silent check-sso of keycloak-js with a code and the token
 * endpoint with unsigned JWTs (the app only reads them); the API keeps the donor profile in memory, with ETag and
 * If-Match like ms-donors.
 */
const KEYCLOAK = 'http://localhost:8080/realms/yawar-dev/protocol/openid-connect';
/** The Vite server of web; the desktop app (localhost:5180) and the mobile bundle pass their own origin. */
const ORIGIN = 'http://localhost:5173';

interface Consent {
  purpose: 'DATA_PROCESSING' | 'COMMUNICATIONS';
  policyVersion: string;
  grantedAt: string;
}

export interface Profile {
  id: string;
  birthDate: string | null;
  sex: 'FEMALE' | 'MALE' | null;
  weightKg: number | null;
  phone: string | null;
  telegramUsername: string | null;
  preferredChannel: string | null;
  preferredPointId: string | null;
  bloodType: string | null;
  bloodTypeConfirmed: boolean;
  profileComplete: boolean;
  missingFields: string[];
  consents: Consent[];
}

export interface ApiCall {
  method: string;
  path: string;
  authorization: string | undefined;
  ifMatch: string | undefined;
  body: unknown;
}

export interface Backend {
  /** Every request the app made to the API (preflights excluded), in order. */
  calls: ApiCall[];
  /** Another session saved the profile: the ETag the app holds is now stale. */
  changedElsewhere(): void;
  profile(): Profile;
  /** The pages GET /api/v1/donation-points serves, by page number (default: the two canonical pages). */
  servePoints(pages: PointPageResponse[]): void;
  /** The next `count` reads of the points answer `status` (problem+json, or an empty body for 401). */
  failPoints(status: number, count?: number): void;
  /** Adds X-Data-Age (seconds) to the points answers, like the gateway serving cached data. */
  pointsDataAge(seconds: number | undefined): void;
  deleted(): boolean;
  signedIn(): boolean;
}

const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** An unsigned JWT: keycloak-js decodes it and never checks the signature (the gateway does). */
function jwt(roles: string[], name: string): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    exp: now + 3600,
    iat: now,
    jti: 'e2e-mock',
    iss: 'http://localhost:8080/realms/yawar-dev',
    aud: 'yawar-web',
    sub: 'e2e-mock-user',
    typ: 'Bearer',
    azp: 'yawar-web',
    session_state: 'e2e-session',
    name,
    preferred_username: 'ana.prueba',
    email: 'ana.prueba@example.test',
    realm_access: { roles },
  };
  return `${base64url({ alg: 'none', typ: 'JWT' })}.${base64url(claims)}.`;
}

function completeness(profile: Profile) {
  const missing = [profile.birthDate ? '' : 'birthDate', profile.sex ? '' : 'sex'].filter(Boolean);
  profile.missingFields = missing;
  profile.profileComplete = missing.length === 0;
}

/**
 * Routes Keycloak and the API of a page, or of a whole browser context (the window of the Electron app). The user starts
 * signed in with `roles` (or signed out with `startSignedIn: false`, for the pages a visitor sees); `origin` is where the
 * app is served, which the CORS headers and the redirects must name.
 */
export async function mockBackend(
  page: Page | BrowserContext,
  roles: string[] = ['donor'],
  origin: string = ORIGIN,
  { startSignedIn = true, name = 'Ana Prueba' }: { startSignedIn?: boolean; name?: string } = {},
): Promise<Backend> {
  const CORS = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization,content-type,if-match,accept,idempotency-key',
    'Access-Control-Allow-Methods': 'GET,PUT,POST,DELETE,OPTIONS',
    'Access-Control-Expose-Headers': 'ETag,Content-Disposition,X-Data-Age,Retry-After',
  };
  let signedIn = startSignedIn;
  let deleted = false;
  let version = 1;
  const calls: ApiCall[] = [];
  const profile: Profile = {
    id: '4d6c1f0e-5b1a-4c43-9d5c-0a6f0f6f2a11',
    birthDate: null,
    sex: null,
    weightKg: null,
    phone: null,
    telegramUsername: null,
    preferredChannel: null,
    preferredPointId: null,
    bloodType: null,
    bloodTypeConfirmed: false,
    profileComplete: false,
    missingFields: ['birthDate', 'sex'],
    consents: [{ purpose: 'DATA_PROCESSING', policyVersion: '1.0', grantedAt: '2026-12-01T10:00:00Z' }],
  };
  const etag = () => `"${version}"`;
  // ms-appointments: the canonical payloads of @yawar/shared/testing, checked against the OpenAPI snapshot by its contract test.
  let pointPages: PointPageResponse[] = [POINTS_PAGE_FIRST, POINTS_PAGE_LAST];
  let pointFailures: { status: number; left: number } = { status: 0, left: 0 };
  let pointsAge: number | undefined;

  // keycloak-js first asks an iframe of Keycloak whether the browser allows third-party cookies.
  await page.route(`${KEYCLOAK}/3p-cookies/step1.html`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<script>parent.postMessage("supported", "*")</script>' }),
  );

  // Silent check-sso: the iframe asks with prompt=none and gets the code back in the fragment of its redirect.
  await page.route(/\/protocol\/openid-connect\/auth\?/, (route) => {
    const url = new URL(route.request().url());
    const redirect = url.searchParams.get('redirect_uri') ?? `${origin}/`;
    const state = url.searchParams.get('state') ?? '';
    const fragment = signedIn
      ? `state=${state}&session_state=e2e-session&iss=${encodeURIComponent('http://localhost:8080/realms/yawar-dev')}&code=e2e-code`
      : `error=login_required&state=${state}`;
    return route.fulfill({ status: 302, headers: { Location: `${redirect}#${fragment}` } });
  });

  await page.route(`${KEYCLOAK}/token`, (route) => {
    const token = jwt(roles, name);
    return route.fulfill({
      json: {
        access_token: token,
        refresh_token: token,
        id_token: undefined,
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_expires_in: 3600,
        session_state: 'e2e-session',
        scope: 'openid',
      },
    });
  });

  await page.route(/\/protocol\/openid-connect\/logout/, (route) => {
    signedIn = false;
    const url = new URL(route.request().url());
    const back = url.searchParams.get('post_logout_redirect_uri') ?? url.searchParams.get('redirect_uri') ?? `${origin}/`;
    return route.fulfill({ status: 302, headers: { Location: back } });
  });

  const problem = (route: Route, status: number, title: string) =>
    route.fulfill({
      status,
      headers: { ...CORS, 'Content-Type': 'application/problem+json' },
      body: JSON.stringify({ title, status }),
    });

  await page.route('http://localhost:8000/**', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });

    const path = new URL(request.url()).pathname;
    const body = request.postDataJSON() as Record<string, unknown> | null;
    const headers = request.headers();
    calls.push({ method: request.method(), path, authorization: headers.authorization, ifMatch: headers['if-match'], body });
    const json = (status: number, payload: unknown, extra: Record<string, string> = {}) =>
      route.fulfill({ status, headers: { ...CORS, 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(payload) });

    if (!headers.authorization?.startsWith('Bearer ')) return problem(route, 401, 'Unauthorized');
    // ms-appointments: any signed-in user reads the points (HU-06), whatever the role.
    if (path === '/api/v1/donation-points' && request.method() === 'GET') {
      if (pointFailures.left > 0) {
        pointFailures.left -= 1;
        if (pointFailures.status === 401) return route.fulfill({ status: 401, headers: CORS });
        return route.fulfill({
          status: pointFailures.status,
          headers: { ...CORS, 'Content-Type': 'application/problem+json', 'Retry-After': '1' },
          body: JSON.stringify({
            type: 'https://yawar.ec/problems/busy-try-again',
            title: 'Servicio ocupado',
            status: pointFailures.status,
            detail: 'Inténtalo de nuevo en unos segundos.',
          }),
        });
      }
      const requested = Number(new URL(request.url()).searchParams.get('page') ?? 0);
      const page = pointPages[requested] ?? { page: requested, size: 20, hasNext: false, items: [] };
      return json(200, page, pointsAge === undefined ? {} : { 'X-Data-Age': String(pointsAge) });
    }
    // Donor endpoints reject any token with a staff role, like ms-donors.
    if (roles.some((role) => role !== 'donor')) return problem(route, 403, 'Forbidden');
    if (deleted) return problem(route, 410, 'Gone');

    if (path === '/api/v1/donors/me' && request.method() === 'GET') return json(200, profile, { ETag: etag() });

    if (path === '/api/v1/donors/me' && request.method() === 'PUT') {
      if (headers['if-match'] !== etag()) return problem(route, 412, 'Precondition Failed');
      Object.assign(profile, body);
      completeness(profile);
      version += 1;
      return json(200, profile, { ETag: etag() });
    }

    if (path === '/api/v1/donors/me/consents' && request.method() === 'POST') {
      const { purpose, granted } = body as { purpose: Consent['purpose']; granted: boolean };
      profile.consents = profile.consents.filter((consent) => consent.purpose !== purpose);
      if (granted) profile.consents.push({ purpose, policyVersion: '1.0', grantedAt: '2026-12-09T12:00:00Z' });
      version += 1;
      return json(200, profile, { ETag: etag() });
    }

    if (path === '/api/v1/donors/me/export' && request.method() === 'GET') {
      return route.fulfill({
        status: 200,
        headers: { ...CORS, 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="yawar-my-data-20261209.json"' },
        body: JSON.stringify({ profile, consents: profile.consents }),
      });
    }

    if (path === '/api/v1/donors/me' && request.method() === 'DELETE') {
      const typed = String((body as { email?: string } | null)?.email ?? '').toLowerCase();
      if (typed !== 'ana.prueba@example.test') return problem(route, 422, 'Email does not match');
      deleted = true;
      return route.fulfill({ status: 204, headers: CORS });
    }

    return problem(route, 404, 'Not Found');
  });

  return {
    calls,
    changedElsewhere: () => {
      version += 1;
    },
    profile: () => profile,
    servePoints: (pages) => {
      pointPages = pages;
    },
    failPoints: (status, count = 1) => {
      pointFailures = { status, left: count };
    },
    pointsDataAge: (seconds) => {
      pointsAge = seconds;
    },
    deleted: () => deleted,
    signedIn: () => signedIn,
  };
}
