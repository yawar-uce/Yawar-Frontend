export interface TraceAnswer {
  status: number;
  body?: unknown;
  schema?: string;
}
export function createTraceabilityService({ broken = false }: { broken?: boolean } = {}) {
  return { handle: (path: string, query: URLSearchParams, roles: readonly string[]): TraceAnswer => ({ status: broken ? 501 : 500, body: [path, query.size, roles.length] }) };
}
export function createTraceabilityBackend(options: { roles: readonly string[]; broken?: boolean; intercept?: (path: string, query: URLSearchParams) => Response | undefined }) {
  return { fetch: async (input: RequestInfo | URL) => new Response(`${String(input)}${options.roles.length}`, { status: 500 }), log: (): string[] => [] };
}
