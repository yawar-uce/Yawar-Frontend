/* eslint-disable @typescript-eslint/no-unused-vars -- skeleton: the next commit fills it */
/**
 * A simulated ms-analytics written by hand from contracts/ms-analytics.openapi.yaml, in memory. Test code only (subpath
 * "./testing/analyticsBackend").
 */
export interface AnalyticsCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body?: unknown;
  idempotencyKey?: string | null;
}

export interface AnalyticsAnswer {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** The schema of the contract the body must follow. */
  schema?: string;
  /** The body is a file: text sent as it is. */
  file?: boolean;
}

export interface AnalyticsData {
  /** A service that has heard nothing yet. */
  empty?: boolean;
  /** How many reads of a run see it QUEUED and then RUNNING before it ends: 1 is one of each. */
  runReads?: number;
  /** How the next training ends. */
  outcome?: 'PROMOTED' | 'KEPT_CURRENT' | 'NO_DATA' | 'FAILED';
}

export function createAnalyticsService(_data: AnalyticsData = {}) {
  return {
    handle: (_call: AnalyticsCall, _roles: readonly string[]): AnalyticsAnswer => ({ status: 500, body: {} }),
    down: (_seconds: number) => {},
  };
}

export interface ServeAnalytics extends AnalyticsData {
  roles: readonly string[];
  intercept?: (call: AnalyticsCall) => Response | undefined | Promise<Response | undefined>;
  next?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

export function createAnalyticsBackend({ roles: _roles, intercept: _intercept, next: _next, ...data }: ServeAnalytics) {
  const calls: AnalyticsCall[] = [];
  return {
    ...createAnalyticsService(data),
    fetch: async (_input: RequestInfo | URL, _init?: RequestInit): Promise<Response> => new Response(null, { status: 500 }),
    calls,
    log: (): string[] => [],
    writes: (): AnalyticsCall[] => [],
  };
}
