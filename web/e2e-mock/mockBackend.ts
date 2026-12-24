import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { BrowserContext, Page, Route } from '@playwright/test';
import {
  ecuadorDayKey,
  type CreatePointRequest,
  type PointPageResponse,
  type PointResponse,
  type UpdatePointRequest,
} from '@yawar/shared';
import {
  POINT_FIXED,
  POINT_NO_SLOTS,
  POINT_SECOND_PAGE,
  POINT_TEMPORARY,
  POINTS_PAGE_FIRST,
  POINTS_PAGE_LAST,
  PROBLEM_BUSY,
  PROBLEM_CONCURRENT_CHANGE,
  PROBLEM_IF_MATCH_REQUIRED,
  PROBLEM_INVALID_POINT,
  PROBLEM_INVALID_POINT_REQUEST,
  PROBLEM_INVALID_REQUEST,
  PROBLEM_POINT_CLOSED,
  PROBLEM_POINT_NOT_FOUND,
  PROBLEM_STALE_POINT,
} from '@yawar/shared/testing';
import { validateAgainstSchema, type OpenApiDocument } from '../../shared/src/testing/openapiSchema';
import { checkProblemText, reportViolation } from './contractGuard';

// The simulated API checks every body it receives against the OpenAPI snapshot of ms-appointments, like the real one: a
// field the contract does not know, or a value out of its limits, answers 400 invalid-request with the fields named.
const { load } = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown };
const CONTRACT = load(readFileSync(new URL('../../contracts/ms-appointments.openapi.yaml', import.meta.url), 'utf8')) as OpenApiDocument;

// The donor profile is checked against the snapshot of ms-donors the same way (YAW-248): the PUT body against
// `UpdateDonorRequest`, what the service answers against `DonorResponse`, its problems against `ProblemDetail`.
const DONORS_CONTRACT = load(readFileSync(new URL('../../contracts/ms-donors.openapi.yaml', import.meta.url), 'utf8')) as OpenApiDocument;

/** The names of the fields a validation of the contract complains about ("$.schedules[0].opens: ..." gives "schedules[0].opens"). */
const fieldsOf = (problems: string[]) => [...new Set(problems.map((entry) => entry.slice(2, entry.indexOf(':'))))].sort();

/**
 * The backend of the web app without a backend (YAW-223): Keycloak and the API Gateway are answered by `page.route`, so
 * the scenarios run in every pull request. Keycloak answers the silent check-sso of keycloak-js with a code and the token
 * endpoint with unsigned JWTs (the app only reads them); the API keeps the donor profile in memory, with ETag and
 * If-Match like ms-donors.
 */
const KEYCLOAK = 'http://localhost:8080/realms/yawar-dev/protocol/openid-connect';
/**
 * The instant the mock takes as "now" to expire a drive: a fixed one, so the scenarios do not start to fail the day after
 * the canonical drive (14 to 18 December 2026) ends. It is 10:00 in Ecuador on the first day of that drive.
 */
export const MOCK_NOW = '2026-12-14T15:00:00Z';
/**
 * The calls to the API, wherever it is: the local gateway, the execute-api address of the edge or, with the edge off, the
 * origin of the app itself (YAW-332; edge.ts says which one the app uses).
 */
export const API_CALLS = /^(http:\/\/localhost:8000\/|https?:\/\/[^/]+\/api\/v1\/)/;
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
  nextEligibleDate: string | null;
  consents: Consent[];
}

export interface ApiCall {
  method: string;
  path: string;
  authorization: string | undefined;
  ifMatch: string | undefined;
  body: unknown;
}

/**
 * The donation points of a test, kept in memory like ms-appointments keeps them: each with a version (its strong ETag
 * `"<version>"`). Switched on by `managePoints`; the list and the single point read from it.
 */
export type SaveFailureStatus = 400 | 409 | 412 | 422 | 403 | 503 | 502 | 504 | 'network';

export interface ManagedPoints {
  /** Every point of the store, closed ones included, in the order they were added. */
  all(): PointResponse[];
  /** The ETag the API holds for the point now, or undefined when there is no such point. */
  etagOf(id: string): string | undefined;
  /** Moves the clock the mock expires drives with (an instant, like '2026-12-19T06:00:00Z'). */
  setNow(instant: string): void;
  /** Another session edited the point: its version moves on, so the ETag the app holds is stale. */
  editElsewhere(id: string, changes?: Partial<Pick<PointResponse, 'name' | 'address'>>): void;
  /**
   * The next save (POST or PUT) of a staff user answers with this problem instead of saving: 400 invalid-request (naming
   * `fields`, "name" by default), 409 concurrent-change, 412 stale-point, 422 invalid-point (with a Spanish detail and an
   * English reason), 403, 502 or 504 (empty body, like the gateway), 503
   * busy-try-again, or `network` (the connection drops: nothing is answered).
   */
  failNextSave(status: SaveFailureStatus, fields?: string[]): void;
  /**
   * The next save (POST or PUT) is applied, but its answer never reaches the app (the connection drops after the service
   * committed): what a create without Idempotency-Key must be careful about.
   */
  loseNextAnswer(): void;
}

/** What Keycloak does with the tokens of the app. */
export interface TokenControls {
  /** How long the tokens issued from now on last, in seconds. */
  lifetime(seconds: number): void;
  /** What a refresh gets: a new token (default), no answer (`down`, 503) or a rejected refresh token (`ended`, 400). */
  refresh(mode: 'ok' | 'down' | 'ended'): void;
  /** The access tokens issued so far. */
  issued(): string[];
}

export interface Backend {
  tokens: TokenControls;
  /** Every request the app made to the API (preflights excluded), in order. */
  calls: ApiCall[];
  /** Another session saved the profile: the ETag the app holds is now stale. */
  changedElsewhere(): void;
  profile(): Profile;
  /**
   * The pages GET /api/v1/donation-points serves for the canonical size (default: the two canonical pages). Like the API,
   * the mock reads `page` and `size`: another size cuts the same points into pages of that size, and a size outside 1..50
   * or a page outside 0..10000 answers 400 invalid-request.
   */
  servePoints(pages: PointPageResponse[]): void;
  /** The next `count` reads of the points answer `status` (problem+json of the shared fixtures, or an empty body for 401). */
  failPoints(status: number, count?: number): void;
  /** Adds X-Data-Age (seconds) to the points answers, like the gateway serving cached data. */
  pointsDataAge(seconds: number | undefined): void;
  /**
   * Keeps the points in memory for this test (default: the four canonical points, three of them open). The list serves
   * the open ones ordered by name, a closed one is never listed, and the staff read any point by its id; a donor gets 404
   * for a closed one. Like the API, the list leaves out a drive whose `validTo` is before today in America/Guayaquil; "now"
   * is `MOCK_NOW` unless `now` says otherwise, never the real clock.
   */
  managePoints(initial?: PointResponse[], options?: { now?: string }): ManagedPoints;
  /**
   * The service refuses this point (400 invalid-request naming `preferredPointId`) whenever a PUT of the profile carries it, as
   * a service that checks the point would. The contract documents no such check (contracts/README.md, ms-donors question 1);
   * it only allows a 400 "a value is not valid", so this is a scenario, not a rule of the contract.
   */
  refusePreferredPoint(id: string): void;
  /** Answers of the profile that did not match the ms-donors snapshot (a bug of the mock or of the contract): a test expects none. */
  donorViolations(): string[];
  deleted(): boolean;
  signedIn(): boolean;
}

const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** An unsigned JWT: keycloak-js decodes it and never checks the signature (the gateway does). */
function jwt(roles: string[], name: string, lifetime?: number): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    // Valid at least until 01:00 UTC on 17 December 2026, so a test that fixes the clock of the page on 12 December (the
    // booking scenarios), on the 14th (the intake ones) or just after the midnight of Ecuador on the 15th (the day change)
    // or the 16th (a device ahead of the service) still holds a live token, and an hour after the real clock once that date
    // has passed.
    exp: lifetime === undefined ? Math.max(now, Date.UTC(2026, 11, 17) / 1000) + 3600 : now + lifetime,
    iat: now,
    jti: crypto.randomUUID(),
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
  {
    startSignedIn = true,
    name = 'Ana Prueba',
    scriptRedirect = false,
  }: {
    startSignedIn?: boolean;
    name?: string;
    /** Comes back from the sign-in page with a script and not with a 302, whose target Playwright does not intercept. */
    scriptRedirect?: boolean;
  } = {},
): Promise<Backend> {
  const CORS = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization,content-type,if-match,accept,idempotency-key',
    'Access-Control-Allow-Methods': 'GET,PUT,POST,DELETE,OPTIONS',
    'Access-Control-Expose-Headers': 'ETag,Content-Disposition,X-Data-Age,Retry-After',
  };
  let signedIn = startSignedIn;
  let tokenLifetime: number | undefined;
  let refreshMode: 'ok' | 'down' | 'ended' = 'ok';
  const issuedTokens: string[] = [];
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
    nextEligibleDate: null,
    consents: [{ purpose: 'DATA_PROCESSING', policyVersion: '1.0', grantedAt: '2026-12-01T10:00:00Z' }],
  };
  const etag = () => `"${version}"`;
  // ms-appointments: the canonical payloads of @yawar/shared/testing, checked against the OpenAPI snapshot by its contract test.
  let pointPages: PointPageResponse[] = [POINTS_PAGE_FIRST, POINTS_PAGE_LAST];
  let pointFailures: { status: number; left: number } = { status: 0, left: 0 };
  let pointsAge: number | undefined;
  // Set by managePoints: the stateful store the staff screens change.
  let store: Map<string, { point: PointResponse; version: number }> | null = null;
  let mockNow = MOCK_NOW;
  let nextSaveFailure: SaveFailureStatus | null = null;
  let answerLost = false;
  let nextSaveFields: string[] = ['name'];
  const refusedPoints = new Set<string>();
  const donorViolations: string[] = [];
  const isPointStaff = roles.some((role) => role === 'recruitment' || role === 'administrator');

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
    const location = `${redirect}#${fragment}`;
    if (scriptRedirect && route.request().frame().parentFrame() === null) {
      return route.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(location)})</script>` });
    }
    return route.fulfill({ status: 302, headers: { Location: location } });
  });

  await page.route(`${KEYCLOAK}/token`, (route) => {
    const refreshing = route.request().postData()?.includes('grant_type=refresh_token');
    if (refreshing && refreshMode === 'down') return route.fulfill({ status: 503 });
    if (refreshing && refreshMode === 'ended') return route.fulfill({ status: 400, json: { error: 'invalid_grant' } });
    const token = jwt(roles, name, tokenLifetime);
    issuedTokens.push(token);
    return route.fulfill({
      json: {
        access_token: token,
        refresh_token: token,
        id_token: undefined,
        token_type: 'Bearer',
        expires_in: tokenLifetime ?? 3600,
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

  /** A staff save in the mock fails, by what the test asked for. */
  const takeSaveFailureWith = (route: Route) => {
    const status = nextSaveFailure;
    nextSaveFailure = null;
    if (status === null) return undefined;
    if (status === 'network') return route.abort('failed');
    if (status === 403 || status === 502 || status === 504) return route.fulfill({ status, headers: CORS });
    const body =
      status === 400
        ? { ...PROBLEM_INVALID_POINT_REQUEST, fields: nextSaveFields }
        : status === 409
          ? PROBLEM_CONCURRENT_CHANGE
          : status === 412
            ? PROBLEM_STALE_POINT
            : status === 422
              ? PROBLEM_INVALID_POINT
              : { ...PROBLEM_BUSY, status };
    return route.fulfill({
      status,
      headers: { ...CORS, 'Content-Type': 'application/problem+json', ...(status === 503 ? { 'Retry-After': '1' } : {}) },
      body: JSON.stringify(body),
    });
  };

  const withSeconds = (time: string) => (/^\d{2}:\d{2}$/.test(time) ? `${time}:00` : time);
  const normalizeSchedule = (window: PointResponse['schedules'][number]) => ({
    ...window,
    opens: withSeconds(window.opens),
    closes: withSeconds(window.closes),
  });

  /**
   * The rules of ms-appointments that the OpenAPI snapshot does not express as a schema, written by hand from its
   * descriptions and from what the service answers, NOT by calling the validation of the client (the end-to-end test
   * would then check the client against itself):
   * - 400 invalid-request, with the fields: no schedules at all, or a window without slotMinutes or capacity (the
   *   snapshot says `minItems: 1` and requires both: contracts/README.md, question 8).
   * - 422 invalid-point: a FIXED point with validity dates; a TEMPORARY one without them, with validTo before validFrom or
   *   before today (Ecuador, on the clock of the mock); a window that closes at or before it opens, that is not a multiple
   *   of slotMinutes, or that overlaps another of the same day.
   */
  const missingFields = (data: { schedules?: PointResponse['schedules'] }): string[] => {
    const windows = Array.isArray(data.schedules) ? data.schedules : [];
    return [
      ...(windows.length === 0 ? ['schedules'] : []),
      ...windows.flatMap((window, index) => [
        ...(window.slotMinutes === undefined ? [`schedules[${index}].slotMinutes`] : []),
        ...(window.capacity === undefined ? [`schedules[${index}].capacity`] : []),
      ]),
    ];
  };
  const seconds = (time: string) => {
    const [hours, minutes, rest = '0'] = time.split(':');
    return Number(hours) * 3600 + Number(minutes) * 60 + Number(rest);
  };
  const businessReason = (data: CreatePointRequest | UpdatePointRequest, type: 'FIXED' | 'TEMPORARY'): string | undefined => {
    if (type === 'FIXED' && (data.validFrom !== undefined || data.validTo !== undefined)) {
      return 'a FIXED point must not have validity dates';
    }
    if (type === 'TEMPORARY') {
      if (!data.validFrom || !data.validTo) return 'a TEMPORARY point needs validFrom and validTo';
      if (data.validTo < data.validFrom) return 'validTo is before validFrom';
      if (data.validTo < ecuadorDayKey(mockNow)) return 'validTo is before today';
    }
    const taken = new Map<string, Array<[number, number]>>();
    for (const window of data.schedules) {
      const opens = seconds(window.opens);
      const closes = seconds(window.closes);
      if (closes <= opens) return 'closes must be after opens';
      if ((closes - opens) % ((window.slotMinutes ?? 1) * 60) !== 0) return 'the window must be a multiple of slotMinutes';
      const day = taken.get(window.dayOfWeek) ?? [];
      if (day.some(([from, to]) => opens < to && from < closes)) return 'windows of the same day must not overlap';
      taken.set(window.dayOfWeek, [...day, [opens, closes]]);
    }
    return undefined;
  };
  /** The 400 of a body: what the snapshot's schema rejects plus the rules above, with the fields named. */
  const invalidFields = (schema: 'CreatePointRequest' | 'UpdatePointRequest', body: unknown) =>
    [
      ...new Set([...fieldsOf(validateAgainstSchema(CONTRACT, schema, body)), ...missingFields((body ?? {}) as { schedules?: PointResponse['schedules'] })]),
    ].sort();

  // The WebSocket of the messages accepts and says nothing; notificationsBackend.ts plays the service.
  await page.routeWebSocket(/^wss?:\/\/[^/]+\/ws$/, () => {});
  await page.route(API_CALLS, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });

    const path = new URL(request.url()).pathname;
    // The bell of the header asks on every page of a signed-in person; it is not a call of the screen (notificationsBackend.ts serves more).
    if (path === '/api/v1/notifications/unread-count') return route.fulfill({ json: { unread: 0 }, headers: CORS });
    const body = request.postDataJSON() as Record<string, unknown> | null;
    const headers = request.headers();
    calls.push({ method: request.method(), path, authorization: headers.authorization, ifMatch: headers['if-match'], body });
    const answerProblem = (status: number, payload: unknown) =>
      route.fulfill({ status, headers: { ...CORS, 'Content-Type': 'application/problem+json' }, body: JSON.stringify(payload) });
    /** An error of ms-appointments about the points, with the words of the real one. */
    const refuse = (status: number, payload: unknown) => {
      checkProblemText('ms-appointments', `${request.method()} ${path} ${status}`, payload);
      return answerProblem(status, payload);
    };
    const json = (status: number, payload: unknown, extra: Record<string, string> = {}) =>
      route.fulfill({ status, headers: { ...CORS, 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(payload) });

    /** What ms-appointments answers for the points, checked against its snapshot before it is served (see contractGuard.ts). */
    const servedPoints = (schema: 'PointPageResponse' | 'PointResponse', payload: unknown, where: string, extra: Record<string, string> = {}) => {
      for (const found of validateAgainstSchema(CONTRACT, schema, payload)) reportViolation('ms-appointments', where, found);
      return json(200, payload, extra);
    };

    if (!headers.authorization?.startsWith('Bearer ')) return problem(route, 401, 'Unauthorized');
    // ms-appointments: any signed-in user reads the points (HU-06), whatever the role.
    if (path === '/api/v1/donation-points' && request.method() === 'GET') {
      const problemJson = (status: number, body: unknown, extra: Record<string, string> = {}) =>
        route.fulfill({ status, headers: { ...CORS, 'Content-Type': 'application/problem+json', ...extra }, body: JSON.stringify(body) });

      if (pointFailures.left > 0) {
        pointFailures.left -= 1;
        const { status } = pointFailures;
        if (status === 401) return route.fulfill({ status, headers: CORS });
        if (status === 400) return problemJson(status, PROBLEM_INVALID_REQUEST);
        return problemJson(status, { ...PROBLEM_BUSY, status }, { 'Retry-After': '1' });
      }

      const query = new URL(request.url()).searchParams;
      const requested = Number(query.get('page') ?? 0);
      const size = Number(query.get('size') ?? 20);
      const invalid = [
        ...(Number.isInteger(requested) && requested >= 0 && requested <= 10_000 ? [] : ['page']),
        ...(Number.isInteger(size) && size >= 1 && size <= 50 ? [] : ['size']),
      ];
      if (invalid.length > 0) return problemJson(400, { ...PROBLEM_INVALID_REQUEST, fields: invalid });

      if (store) {
        // Like the API: the points open for booking (active, and for a drive its last day not yet over in Ecuador), by name,
        // cut in pages of the size asked for.
        const today = ecuadorDayKey(mockNow);
        const open = [...store.values()]
          .map((entry) => entry.point)
          .filter((point) => point.status === 'ACTIVE' && !(point.validTo && point.validTo < today))
          .sort((a, b) => a.name.localeCompare(b.name, 'es'));
        const slice = { page: requested, size, hasNext: (requested + 1) * size < open.length, items: open.slice(requested * size, (requested + 1) * size) };
        return servedPoints('PointPageResponse', slice, 'GET /donation-points', pointsAge === undefined ? {} : { 'X-Data-Age': String(pointsAge) });
      }

      const canonicalSize = pointPages[0]?.size ?? 20;
      if (size === canonicalSize) {
        const served = pointPages[requested] ?? { page: requested, size, hasNext: false, items: [] };
        return servedPoints('PointPageResponse', served, 'GET /donation-points', pointsAge === undefined ? {} : { 'X-Data-Age': String(pointsAge) });
      }
      const items = pointPages.flatMap((entry) => entry.items);
      const slice = { page: requested, size, hasNext: (requested + 1) * size < items.length, items: items.slice(requested * size, (requested + 1) * size) };
      return servedPoints('PointPageResponse', slice, 'GET /donation-points', pointsAge === undefined ? {} : { 'X-Data-Age': String(pointsAge) });
    }
    const pointId = /^\/api\/v1\/donation-points\/([^/]+)$/.exec(path)?.[1];
    if (store && pointId !== undefined && request.method() === 'GET') {
      const entry = store.get(decodeURIComponent(pointId));
      // Staff also read the closed ones; for everybody else those answer 404, like "not visible".
      if (!entry || (entry.point.status !== 'ACTIVE' && !isPointStaff)) {
        return route.fulfill({
          status: 404,
          headers: { ...CORS, 'Content-Type': 'application/problem+json' },
          body: JSON.stringify(PROBLEM_POINT_NOT_FOUND),
        });
      }
      return servedPoints('PointResponse', entry.point, 'GET /donation-points/{id}', { ETag: `"${entry.version}"` });
    }
    // Without a managed store the points are the pages served with servePoints: one of them is read by its id (the read view of
    // the profile names the preferred point so), and a point that is not in them answers 404, like a closed one.
    if (!store && pointId !== undefined && request.method() === 'GET') {
      const found = pointPages.flatMap((entry) => entry.items).find((point) => point.id === decodeURIComponent(pointId));
      if (!found) return refuse(404, PROBLEM_POINT_NOT_FOUND);
      return servedPoints('PointResponse', found, 'GET /donation-points/{id}', { ETag: '"0"' });
    }
    // ms-appointments: staff create and edit points. Every body is checked against the contract; If-Match is required.
    if (store && path === '/api/v1/donation-points' && request.method() === 'POST') {
      if (!isPointStaff) return route.fulfill({ status: 403, headers: CORS });
      const failure = takeSaveFailureWith(route);
      if (failure) return failure;
      const wrong = invalidFields('CreatePointRequest', body);
      if (wrong.length > 0) return refuse(400, { ...PROBLEM_INVALID_POINT_REQUEST, fields: wrong });
      const create = body as unknown as CreatePointRequest;
      const reason = businessReason(create, create.type);
      if (reason) return refuse(422, { ...PROBLEM_INVALID_POINT, reason });
      const point: PointResponse = {
        id: crypto.randomUUID(),
        name: create.name,
        address: create.address,
        lat: create.lat,
        lon: create.lon,
        type: create.type,
        status: 'ACTIVE',
        ...(create.type === 'TEMPORARY' ? { validFrom: create.validFrom, validTo: create.validTo } : { validFrom: null, validTo: null }),
        schedules: create.schedules.map(normalizeSchedule),
        freeSlots: [],
      };
      store.set(point.id, { point, version: 0 });
      if (answerLost) {
        answerLost = false;
        return route.abort('failed');
      }
      return json(201, point, { ETag: '"0"', Location: `/api/v1/donation-points/${point.id}` });
    }

    if (store && pointId !== undefined && request.method() === 'PUT') {
      if (!isPointStaff) return route.fulfill({ status: 403, headers: CORS });
      const entry = store.get(decodeURIComponent(pointId));
      if (!entry) return refuse(404, PROBLEM_POINT_NOT_FOUND);
      const failure = takeSaveFailureWith(route);
      if (failure) return failure;
      // The order of the checks, as the service does them: the body (400), then a closed point (422 point-closed, which
      // never looks at If-Match), then If-Match (428 absent, 412 stale), then the business rules (422 invalid-point).
      const wrong = invalidFields('UpdatePointRequest', body);
      if (wrong.length > 0) return refuse(400, { ...PROBLEM_INVALID_POINT_REQUEST, fields: wrong });
      const update = body as unknown as UpdatePointRequest;
      if (entry.point.status === 'CLOSED') {
        // Closing a point that is already closed is idempotent: 200 and the point as it is, whatever If-Match says.
        if (update.status === 'CLOSED') return json(200, entry.point, { ETag: `"${entry.version}"` });
        return refuse(422, PROBLEM_POINT_CLOSED);
      }
      const ifMatch = headers['if-match'];
      if (ifMatch === undefined) return refuse(428, PROBLEM_IF_MATCH_REQUIRED);
      if (ifMatch !== `"${entry.version}"`) return refuse(412, PROBLEM_STALE_POINT);
      const closing = update.status === 'CLOSED';
      if (!closing) {
        const reason = businessReason(update, entry.point.type);
        if (reason) return refuse(422, { ...PROBLEM_INVALID_POINT, reason });
      }
      Object.assign(entry.point, {
        name: update.name,
        address: update.address,
        lat: update.lat,
        lon: update.lon,
        status: closing ? 'CLOSED' : 'ACTIVE',
        schedules: update.schedules.map(normalizeSchedule),
        freeSlots: closing ? [] : entry.point.freeSlots,
      });
      if (entry.point.type === 'TEMPORARY') Object.assign(entry.point, { validFrom: update.validFrom, validTo: update.validTo });
      entry.version += 1;
      if (answerLost) {
        answerLost = false;
        return route.abort('failed');
      }
      return json(200, entry.point, { ETag: `"${entry.version}"` });
    }

    // Donor endpoints reject any token with a staff role, like ms-donors.
    if (roles.some((role) => role !== 'donor')) return problem(route, 403, 'Forbidden');
    if (deleted) return problem(route, 410, 'Gone');

    /** What the service answers, checked against the snapshot of ms-donors before it is served. */
    const checked = (schema: string, payload: unknown, where: string) => {
      for (const found of validateAgainstSchema(DONORS_CONTRACT, schema, payload)) {
        donorViolations.push(`${where}: ${found}`);
        reportViolation('ms-donors', where, found);
      }
    };
    /** 400 invalid-profile as the schema of ms-donors describes it: the invalid fields under `properties` (no values). */
    const refuseDonor = (status: number, code: string, title: string, detail: string, fields?: string[]) => {
      const payload = {
        type: `https://yawar.ec/problems/${code}`,
        title,
        status,
        detail,
        // format uri in the schema: an absolute one (the gateway's address in the mock).
        instance: 'http://localhost:8000/api/v1/donors/me',
        ...(fields ? { properties: { fields } } : {}),
      };
      checked('ProblemDetail', payload, `PUT /donors/me ${status}`);
      checkProblemText('ms-donors', `PUT /donors/me ${status}`, payload);
      return answerProblem(status, payload);
    };

    if (path === '/api/v1/donors/me' && request.method() === 'GET') {
      checked('DonorResponse', profile, 'GET /donors/me');
      return json(200, profile, { ETag: etag() });
    }

    if (path === '/api/v1/donors/me' && request.method() === 'PUT') {
      // The rules, from the descriptions of updateMyDonorProfile: 428 without If-Match, 412 when it is not the current version,
      // 400 when a value is not valid (the fields named, never the values). The body replaces the editable profile: a member left
      // out or null is cleared.
      if (headers['if-match'] === undefined) return refuseDonor(428, 'if-match-required', 'Falta If-Match', 'Envía en If-Match la versión que estás editando.');
      if (headers['if-match'] !== etag()) return problem(route, 412, 'Precondition Failed');
      const wrong = fieldsOf(validateAgainstSchema(DONORS_CONTRACT, 'UpdateDonorRequest', body));
      const refused = typeof body?.preferredPointId === 'string' && refusedPoints.has(body.preferredPointId) ? ['preferredPointId'] : [];
      const invalid = [...new Set([...wrong, ...refused])].sort();
      if (invalid.length > 0) return refuseDonor(400, 'invalid-profile', 'Datos no válidos', 'Revisa los datos del perfil.', invalid);
      const editable = ['birthDate', 'sex', 'weightKg', 'phone', 'telegramUsername', 'preferredChannel', 'preferredPointId', 'bloodType'] as const;
      for (const key of editable) Object.assign(profile, { [key]: body?.[key] ?? null });
      completeness(profile);
      version += 1;
      checked('DonorResponse', profile, 'PUT /donors/me 200');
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
    tokens: {
      lifetime: (seconds) => {
        tokenLifetime = seconds;
      },
      refresh: (mode) => {
        refreshMode = mode;
      },
      issued: () => [...issuedTokens],
    },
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
    managePoints: (initial = [POINT_FIXED, POINT_TEMPORARY, POINT_NO_SLOTS, POINT_SECOND_PAGE], { now = MOCK_NOW } = {}) => {
      mockNow = now;
      store = new Map(initial.map((point) => [point.id, { point: structuredClone(point), version: 0 }]));
      const entries = store;
      return {
        all: () => [...entries.values()].map((entry) => entry.point),
        setNow: (instant) => {
          mockNow = instant;
        },
        etagOf: (id) => (entries.has(id) ? `"${entries.get(id)!.version}"` : undefined),
        editElsewhere: (id, changes = {}) => {
          const entry = entries.get(id);
          if (!entry) throw new Error(`No point ${id} in the mock`);
          Object.assign(entry.point, changes);
          entry.version += 1;
        },
        failNextSave: (status, fields = ['name']) => {
          nextSaveFailure = status;
          nextSaveFields = fields;
        },
        loseNextAnswer: () => {
          answerLost = true;
        },
      };
    },
    refusePreferredPoint: (id) => {
      refusedPoints.add(id);
    },
    donorViolations: () => donorViolations,
    deleted: () => deleted,
    signedIn: () => signedIn,
  };
}
