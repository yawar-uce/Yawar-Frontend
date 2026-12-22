/** RFC 9457 error body of the services. The edge in front of them does not send it: see `isEdgeBody`. */
export interface ProblemDetail {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  /** Path of the request. */
  instance?: string;
  /** `invalid-request` only: the names of the invalid fields or parameters. */
  fields?: string[];
  /** `invalid-point` only: the business rule that failed (English, for logs, not for users). */
  reason?: string;
  /** `not-eligible` only: first local day (yyyy-mm-dd) the donor can book for. */
  nextEligibleDate?: string;
}

/**
 * Whether a token the edge refused with 403 was the cause (R20 of the backend's ADR-051: with the authorizer cached, the
 * edge answers an expired token with 403, not 401). `valid`: it was good, so the 403 is about the role. `renewed`: it was
 * expired or about to expire and there is another. `ended`: there is none, the user has to sign in again.
 */
export type TokenRenewal = { kind: 'valid' } | { kind: 'renewed'; token: string } | { kind: 'ended' };

export interface ApiClientOptions {
  /** API Gateway origin. Clients never call a microservice directly. */
  baseUrl: string;
  getToken: () => Promise<string | undefined>;
  /** Asked once when the edge refuses a request with 403; without it every 403 is about the role. */
  renewToken?: (sent: string) => Promise<TokenRenewal>;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Extra headers, e.g. Idempotency-Key or If-Match. */
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export interface ApiResponse<T> {
  status: number;
  data: T;
  etag?: string;
  /** Present when the gateway serves degraded (cached) data. */
  dataAgeSeconds?: number;
  /**
   * The instant the server wrote in the `Date` header (ISO 8601, UTC), when the response has a usable one. A browser only
   * reads it when the gateway exposes it (CORS); a screen that needs "now" prefers it to the clock of the device.
   */
  serverTime?: string;
}

/** A response delivered as a file, named by the server. */
export interface ApiFile {
  blob: Blob;
  fileName: string;
}

export interface DownloadOptions {
  /** Used when the response carries no usable file name. */
  fallbackFileName: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/** Failed request; status 0 means the gateway could not be reached. */
export class ApiError extends Error {
  readonly status: number;
  readonly problem?: ProblemDetail;
  /** Seconds from the Retry-After header (409 donor-not-ready, 503 busy-try-again); undefined when absent. */
  readonly retryAfterSeconds?: number;

  constructor(status: number, problem?: ProblemDetail, retryAfterSeconds?: number) {
    super(problem?.title ?? `API request failed with status ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.problem = problem;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * True for the body of an error the edge answers by itself, `{"message": "..."}` (ADR-051 of the backend): no request with
 * it reached a service. A problem of a service has a type, a title or a status.
 */
function isEdgeBody(body: unknown): boolean {
  if (body === null || typeof body !== 'object') return false;
  return 'message' in body && typeof body.message === 'string' && !('type' in body || 'title' in body || 'status' in body);
}

/** Retry-After as a number of seconds; the HTTP-date form and anything else unusable give undefined. */
function retryAfterOf(header: string | null): number | undefined {
  if (header === null || !/^\s*\d+\s*$/.test(header)) return undefined;
  return Number(header);
}

const EXTENDED_PARAMETER = 'FILENAME*';

/**
 * The still encoded value of the RFC 5987 form, `filename*=charset'language'value`: what follows the second quote, up to the
 * next `;`. Read with index searches instead of a regular expression, so a long hostile header costs linear time.
 */
function extendedFileName(header: string): string | undefined {
  for (let at = 0; at + EXTENDED_PARAMETER.length <= header.length; at += 1) {
    if (header.slice(at, at + EXTENDED_PARAMETER.length).toUpperCase() !== EXTENDED_PARAMETER) continue;
    let equals = at + EXTENDED_PARAMETER.length;
    while (equals < header.length && header[equals].trim() === '') equals += 1;
    if (header[equals] !== '=') continue;
    const charsetEnd = header.indexOf("'", equals + 1);
    const languageEnd = charsetEnd < 0 ? -1 : header.indexOf("'", charsetEnd + 1);
    if (languageEnd < 0) return undefined;
    const end = header.indexOf(';', languageEnd + 1);
    const value = header.slice(languageEnd + 1, end < 0 ? header.length : end);
    if (value !== '') return value;
  }
  return undefined;
}

/**
 * File name from a Content-Disposition header (RFC 6266), reduced to a safe base name: no directories,
 * no control characters. Returns undefined when the header gives nothing usable.
 */
export function fileNameFromContentDisposition(header: string | null): string | undefined {
  if (!header) return undefined;
  let raw: string | undefined;
  const extended = extendedFileName(header);
  if (extended !== undefined) {
    try {
      raw = decodeURIComponent(extended.trim());
    } catch {
      raw = undefined;
    }
  }
  if (raw === undefined) {
    const quoted = /filename\s*=\s*"((?:[^"\\]|\\.)*)"/i.exec(header);
    const plain = /filename\s*=\s*([^;"\s]+)/i.exec(header);
    raw = quoted ? quoted[1].replace(/\\(.)/g, '$1') : plain?.[1];
  }
  if (raw === undefined) return undefined;
  // eslint-disable-next-line no-control-regex
  const safe = (raw.split(/[\\/]/).pop() ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (safe === '' || safe === '.' || safe === '..') return undefined;
  return safe;
}

/**
 * The signal of a request: the caller's (to cancel it) together with the timeout, so a caller-provided signal never
 * removes the time limit. AbortSignal.any is missing before Chrome 116, Firefox 124 and Safari 17.4, so those get an
 * equivalent signal wired by hand.
 */
export function requestSignal(timeoutMs: number, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  if (signal === undefined) return timeout;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout]);

  const controller = new AbortController();
  for (const source of [signal, timeout]) {
    if (source.aborted) {
      controller.abort(source.reason);
      break;
    }
    source.addEventListener('abort', () => controller.abort(source.reason), { once: true });
  }
  return controller.signal;
}

/** `text` without the slashes at its end. A loop, not a regular expression: linear on any input. */
function withoutTrailingSlashes(text: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === '/') end -= 1;
  return text.slice(0, end);
}

export function createApiClient({
  baseUrl,
  getToken,
  renewToken,
  fetch: doFetch = (input, init) => fetch(input, init),
  timeoutMs = 10_000,
}: ApiClientOptions) {
  const root = withoutTrailingSlashes(baseUrl);

  /**
   * Sends the request and returns the response, or throws ApiError for a failure. `renewed` is the token of the only retry:
   * the edge refused the first one for being expired. The edge answered before any service, so repeating a write is safe.
   */
  async function send(
    path: string,
    accept: string,
    options: RequestOptions,
    renewed?: string,
  ): Promise<Response> {
    const { method = 'GET', body, signal, headers: extra } = options;
    const headers = new Headers(extra);
    headers.set('Accept', accept);
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    const token = renewed ?? (await getToken());
    if (token) headers.set('Authorization', `Bearer ${token}`);

    let response: Response;
    try {
      response = await doFetch(`${root}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: requestSignal(timeoutMs, signal),
      });
    } catch {
      throw new ApiError(0);
    }

    if (!response.ok) {
      const isJson = response.headers.get('Content-Type')?.includes('json') ?? false;
      const answer: unknown = isJson ? await response.json().catch(() => undefined) : undefined;
      const fromEdge = isEdgeBody(answer);
      if (fromEdge && response.status === 403 && token && renewed === undefined && renewToken) {
        const renewal = await renewToken(token);
        if (renewal.kind === 'renewed') return send(path, accept, options, renewal.token);
        if (renewal.kind === 'ended') throw new ApiError(401);
      }
      throw new ApiError(
        response.status,
        fromEdge ? undefined : (answer as ProblemDetail | undefined),
        retryAfterOf(response.headers.get('Retry-After')),
      );
    }
    return response;
  }

  return {
    async request<T>(path: `/${string}`, options: RequestOptions = {}): Promise<ApiResponse<T>> {
      const response = await send(path, 'application/json', options);
      const isJson = response.headers.get('Content-Type')?.includes('json') ?? false;
      const data: unknown =
        isJson && response.status !== 204 ? await response.json().catch(() => undefined) : undefined;

      const age = response.headers.get('X-Data-Age');
      const date = Date.parse(response.headers.get('Date') ?? '');
      return {
        status: response.status,
        data: data as T,
        etag: response.headers.get('ETag') ?? undefined,
        dataAgeSeconds: age === null ? undefined : Number(age),
        serverTime: Number.isNaN(date) ? undefined : new Date(date).toISOString(),
      };
    },

    /** GET a file. The bytes stay in memory; the caller decides what to do with them. */
    async download(path: `/${string}`, options: DownloadOptions): Promise<ApiFile> {
      const response = await send(path, 'application/json, */*', {
        headers: options.headers,
        signal: options.signal,
      });
      const blob = await response.blob();
      const fileName =
        fileNameFromContentDisposition(response.headers.get('Content-Disposition')) ??
        options.fallbackFileName;
      return { blob, fileName };
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
