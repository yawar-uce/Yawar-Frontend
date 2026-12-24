import type { OpenApiDocument } from './openapiSchema';

export function nullableAsOneOf(node: unknown): unknown {
  return node;
}

export function readContract(service: string): OpenApiDocument {
  return { info: service } as OpenApiDocument;
}
