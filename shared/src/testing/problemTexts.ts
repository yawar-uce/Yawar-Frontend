import { readFileSync } from 'node:fs';

/**
 * The words of the errors of the real services (contracts/problem-texts.json): by service and code, the status, title and detail
 * it answers (more than one entry when the detail depends on the case). The OpenAPI snapshots do not fix them, so every
 * simulated error is checked here, and web/e2e-real checks the file against the services. Test code only, in Node.
 */
const TEXTS = JSON.parse(readFileSync(new URL('../../../contracts/problem-texts.json', import.meta.url), 'utf8')) as Record<
  ProblemService,
  Record<string, ReadonlyArray<{ status: number; title: string; detail: string }>>
>;

export type ProblemService = 'ms-analytics' | 'ms-appointments' | 'ms-campaigns' | 'ms-cold-chain' | 'ms-distribution' | 'ms-donors' | 'ms-inventory' | 'ms-notifications' | 'ms-traceability';

/** Why `body` is not an error `service` answers; [] when it is one. */
export function problemTextErrors(service: ProblemService, body: unknown): string[] {
  const { type, status, title, detail } = (body ?? {}) as Partial<Record<'type' | 'status' | 'title' | 'detail', unknown>>;
  const code = String(type).split('/').pop()!;
  const known = TEXTS[service][code];
  if (!known) return [`${service} has no error "${code}"`];
  if (known.some((text) => text.status === status && text.title === title && text.detail === detail)) return [];
  return [`"${code}" is ${JSON.stringify({ status, title, detail })}, ${service} answers ${JSON.stringify(known)}`];
}
