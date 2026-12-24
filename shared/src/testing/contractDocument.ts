import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { OpenApiDocument } from './openapiSchema';

const { load } = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown };

const isNullBranch = (branch: unknown) => typeof branch === 'object' && branch !== null && (branch as { type?: unknown }).type === 'null';

/**
 * ms-traceability writes a nullable reference as `anyOf: [{ $ref }, { type: "null" }]` and the other services as `oneOf`. An
 * object is never null, so both accept the same values: this one is read as the `oneOf` the validator implements. Any other
 * `anyOf` stays, and the validator still refuses it.
 */
export function nullableAsOneOf(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(nullableAsOneOf);
  if (typeof node !== 'object' || node === null) return node;
  const nullable = 'anyOf' in node && Array.isArray(node.anyOf) && node.anyOf.length === 2 && '$ref' in node.anyOf[0] && isNullBranch(node.anyOf[1]);
  return Object.fromEntries(Object.entries(node).map(([key, value]) => [nullable && key === 'anyOf' ? 'oneOf' : key, nullableAsOneOf(value)]));
}

/** The snapshot contracts/<service>.openapi.yaml, or the copy CONTRACT_SNAPSHOT names. Test code only, in Node. */
export function readContract(service: string): OpenApiDocument {
  const file = process.env.CONTRACT_SNAPSHOT ?? new URL(`../../../contracts/${service}.openapi.yaml`, import.meta.url);
  return nullableAsOneOf(load(readFileSync(file, 'utf8'))) as OpenApiDocument;
}
