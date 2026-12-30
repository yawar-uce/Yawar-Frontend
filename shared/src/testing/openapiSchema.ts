/**
 * A small validator of the subset of OpenAPI 3.1 schemas the Yawar services use, for the contract tests: `type` (also a
 * list such as ["string", "null"]), `properties`, `required`, `additionalProperties`, `enum`, `format` (uuid, date,
 * date-time, uri, int32, int64, float, double), `items`, `$ref` to #/components/schemas, minimum/maximum,
 * minLength/maxLength, minItems/maxItems, `pattern` and `oneOf` (the value must satisfy exactly one branch; the usual
 * use is a nullable reference: `oneOf: [{ $ref }, { type: "null" }]`).
 *
 * It is strict on purpose:
 * - a property the schema does not declare is an error, so a field renamed by the backend (or in a fixture) cannot slip
 *   through;
 * - a keyword outside the lists below THROWS ("unsupported keyword"): an `anyOf`, `allOf`, `const`, `not`... that this
 *   validator would silently ignore must never make a contract test pass by doing nothing. Annotation keywords
 *   (description, example...) and `x-` extensions are known to change nothing;
 * - a `$ref` that cannot be resolved, or that loops back on itself, throws.
 *
 * `validateSchema` returns the list of problems, each prefixed with the path of the value ("$.items[0].name").
 */
export interface OpenApiSchema {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, OpenApiSchema>;
  required?: string[];
  additionalProperties?: boolean | OpenApiSchema;
  items?: OpenApiSchema;
  oneOf?: OpenApiSchema[];
  enum?: unknown[];
  format?: string;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  default?: unknown;
  description?: string;
}

export interface OpenApiParameter {
  name: string;
  in: string;
  required?: boolean;
  schema?: OpenApiSchema;
}

export interface OpenApiResponse {
  description?: string;
  content?: Record<string, { schema?: OpenApiSchema }>;
  headers?: Record<string, { schema?: OpenApiSchema }>;
}

export interface OpenApiOperation {
  operationId?: string;
  parameters?: OpenApiParameter[];
  requestBody?: { content?: Record<string, { schema?: OpenApiSchema }> };
  responses?: Record<string, OpenApiResponse>;
}

export interface OpenApiDocument {
  paths?: Record<string, Record<string, OpenApiOperation>>;
  components?: { schemas?: Record<string, OpenApiSchema> };
}

/** Keywords that constrain a value and that `validateSchema` checks. */
const VALIDATION_KEYWORDS: ReadonlySet<string> = new Set([
  '$ref',
  'type',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'oneOf',
  'enum',
  'format',
  'pattern',
  'minimum',
  'maximum',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
]);

/** Keywords that only describe: they never change which values are valid, so ignoring them is correct. */
const ANNOTATION_KEYWORDS: ReadonlySet<string> = new Set([
  'description',
  'example',
  'examples',
  'default',
  'title',
  'deprecated',
  'readOnly',
  'writeOnly',
]);

/** Formats the validator knows; the numeric ones need no check beyond `type`. */
/** `binary` is the body of a file: a string as far as the schema goes, its bytes are not looked at. */
const KNOWN_FORMATS: ReadonlySet<string> = new Set(['uuid', 'date', 'date-time', 'uri', 'int32', 'int64', 'float', 'double', 'binary']);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

function kindOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value;
}

function matchesType(wanted: string, kind: string): boolean {
  return wanted === kind || (wanted === 'number' && kind === 'integer');
}

function validDate(text: string): boolean {
  const match = DATE.exec(text);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

function validUri(text: string): boolean {
  try {
    new URL(text);
    return true;
  } catch {
    return false;
  }
}

const isAnnotation = (keyword: string) => ANNOTATION_KEYWORDS.has(keyword) || keyword.startsWith('x-');

/**
 * Throws when `schema` uses a keyword the validator does not implement (or an unknown format). Looks at this schema only;
 * `assertSupportedDocument` walks a whole document.
 */
export function assertSupportedKeywords(schema: OpenApiSchema, where = '$'): void {
  for (const keyword of Object.keys(schema)) {
    if (VALIDATION_KEYWORDS.has(keyword) || isAnnotation(keyword)) continue;
    throw new Error(`unsupported keyword "${keyword}" in the schema at ${where}`);
  }
  if (schema.$ref !== undefined) {
    const sibling = Object.keys(schema).find((keyword) => keyword !== '$ref' && !isAnnotation(keyword));
    if (sibling !== undefined) throw new Error(`unsupported keyword "${sibling}" next to $ref in the schema at ${where}`);
  }
  if (schema.oneOf !== undefined) {
    if (!Array.isArray(schema.oneOf) || schema.oneOf.length < 2) {
      throw new Error(`unsupported oneOf in the schema at ${where}: it needs a list of at least two branches`);
    }
    const sibling = Object.keys(schema).find((keyword) => keyword !== 'oneOf' && !isAnnotation(keyword));
    if (sibling !== undefined) throw new Error(`unsupported keyword "${sibling}" next to oneOf in the schema at ${where}`);
  }
  if (schema.format !== undefined && !KNOWN_FORMATS.has(schema.format)) {
    throw new Error(`unsupported format "${schema.format}" in the schema at ${where}`);
  }
}

/** Checks one schema and everything nested in it (properties, items, additionalProperties) without following references. */
function assertSupportedTree(schema: OpenApiSchema, where: string): void {
  assertSupportedKeywords(schema, where);
  for (const [name, member] of Object.entries(schema.properties ?? {})) assertSupportedTree(member, `${where}.${name}`);
  if (schema.items) assertSupportedTree(schema.items, `${where}[]`);
  (Array.isArray(schema.oneOf) ? schema.oneOf : []).forEach((branch, index) => assertSupportedTree(branch, `${where}.oneOf[${index}]`));
  if (typeof schema.additionalProperties === 'object') assertSupportedTree(schema.additionalProperties, `${where}{}`);
}

/**
 * Throws when any schema of the document (components, parameters, request bodies, responses) uses a keyword that is not
 * supported, even in a branch no fixture reaches, so a snapshot refresh that introduces `anyOf` fails at once.
 */
export function assertSupportedDocument(document: OpenApiDocument): void {
  for (const [name, schema] of Object.entries(document.components?.schemas ?? {})) {
    assertSupportedTree(schema, `#/components/schemas/${name}`);
  }
  for (const [path, operations] of Object.entries(document.paths ?? {})) {
    for (const [method, operation] of Object.entries(operations)) {
      const where = `${method.toUpperCase()} ${path}`;
      for (const parameter of operation.parameters ?? []) {
        if (parameter.schema) assertSupportedTree(parameter.schema, `${where} parameter ${parameter.name}`);
      }
      for (const [media, body] of Object.entries(operation.requestBody?.content ?? {})) {
        if (body.schema) assertSupportedTree(body.schema, `${where} request ${media}`);
      }
      for (const [status, response] of Object.entries(operation.responses ?? {})) {
        for (const [media, body] of Object.entries(response.content ?? {})) {
          if (body.schema) assertSupportedTree(body.schema, `${where} ${status} ${media}`);
        }
        for (const [header, definition] of Object.entries(response.headers ?? {})) {
          if (definition.schema) assertSupportedTree(definition.schema, `${where} ${status} header ${header}`);
        }
      }
    }
  }
}

/** Resolves a local reference such as "#/components/schemas/PointResponse"; a chain of references that loops throws. */
export function resolveSchema(document: OpenApiDocument, schema: OpenApiSchema): OpenApiSchema {
  const visited: string[] = [];
  let current = schema;
  while (current.$ref !== undefined) {
    const reference = current.$ref;
    if (visited.includes(reference)) throw new Error(`Circular $ref: ${[...visited, reference].join(' -> ')}`);
    visited.push(reference);
    const match = /^#\/components\/schemas\/([A-Za-z0-9_.-]+)$/.exec(reference);
    const target = match ? document.components?.schemas?.[match[1]] : undefined;
    if (!target) throw new Error(`Unresolved reference ${reference}`);
    current = target;
  }
  return current;
}

/** `oneOf`: exactly one branch must accept the value; zero or several is a problem that lists what each branch said. */
function validateOneOf(document: OpenApiDocument, branches: OpenApiSchema[], value: unknown, path: string): string[] {
  const outcomes = branches.map((branch) => validateSchema(document, branch, value, path));
  const accepted = outcomes.filter((problems) => problems.length === 0).length;
  if (accepted === 1) return [];
  if (accepted > 1) return [`${path}: matches ${accepted} of the ${branches.length} oneOf branches, it must match exactly one`];
  return [`${path}: matches none of the oneOf branches (${outcomes.map((problems, index) => `[${index}] ${problems.join(', ')}`).join('; ')})`];
}

/** Problems of `value` against `schema`; an empty list means it satisfies the contract. */
export function validateSchema(
  document: OpenApiDocument,
  schema: OpenApiSchema,
  value: unknown,
  path = '$',
): string[] {
  assertSupportedKeywords(schema, path);
  const resolved = resolveSchema(document, schema);
  assertSupportedKeywords(resolved, path);
  const kind = kindOf(value);
  if (resolved.oneOf) return validateOneOf(document, resolved.oneOf, value, path);
  const wanted = resolved.type === undefined ? undefined : Array.isArray(resolved.type) ? resolved.type : [resolved.type];

  if (wanted && !wanted.some((type) => matchesType(type, kind))) {
    return [`${path}: expected ${wanted.join(' or ')}, got ${kind}`];
  }

  const problems: string[] = [];
  if (resolved.enum && !resolved.enum.includes(value)) {
    problems.push(`${path}: ${JSON.stringify(value)} is not one of ${resolved.enum.map((entry) => JSON.stringify(entry)).join(', ')}`);
  }

  if (typeof value === 'string') {
    if (resolved.format === 'uuid' && !UUID.test(value)) problems.push(`${path}: not a uuid`);
    if (resolved.format === 'date' && !validDate(value)) problems.push(`${path}: not a date (yyyy-mm-dd)`);
    if (resolved.format === 'date-time' && (!DATE_TIME.test(value) || Number.isNaN(Date.parse(value)))) {
      problems.push(`${path}: not a date-time`);
    }
    if (resolved.format === 'uri' && !validUri(value)) problems.push(`${path}: not a uri`);
    if (resolved.pattern !== undefined && !new RegExp(resolved.pattern).test(value)) {
      problems.push(`${path}: does not match ${resolved.pattern}`);
    }
    if (resolved.minLength !== undefined && value.length < resolved.minLength) problems.push(`${path}: shorter than ${resolved.minLength}`);
    if (resolved.maxLength !== undefined && value.length > resolved.maxLength) problems.push(`${path}: longer than ${resolved.maxLength}`);
  }

  if (typeof value === 'number') {
    if (resolved.format === 'int32' && (!Number.isInteger(value) || Math.abs(value) > 2 ** 31 - 1)) {
      problems.push(`${path}: not an int32`);
    }
    if (resolved.minimum !== undefined && value < resolved.minimum) problems.push(`${path}: below ${resolved.minimum}`);
    if (resolved.maximum !== undefined && value > resolved.maximum) problems.push(`${path}: above ${resolved.maximum}`);
  }

  if (Array.isArray(value)) {
    if (resolved.minItems !== undefined && value.length < resolved.minItems) problems.push(`${path}: fewer than ${resolved.minItems} items`);
    if (resolved.maxItems !== undefined && value.length > resolved.maxItems) problems.push(`${path}: more than ${resolved.maxItems} items`);
    const items = resolved.items;
    if (items) value.forEach((item, index) => problems.push(...validateSchema(document, items, item, `${path}[${index}]`)));
  }

  if (kind === 'object') {
    const object = value as Record<string, unknown>;
    const declared = resolved.properties ?? {};
    for (const name of resolved.required ?? []) {
      if (!(name in object)) problems.push(`${path}.${name}: required but missing`);
    }
    for (const [name, member] of Object.entries(object)) {
      const memberSchema = declared[name];
      if (memberSchema) {
        problems.push(...validateSchema(document, memberSchema, member, `${path}.${name}`));
      } else if (resolved.additionalProperties === true) {
        continue;
      } else if (typeof resolved.additionalProperties === 'object') {
        problems.push(...validateSchema(document, resolved.additionalProperties, member, `${path}.${name}`));
      } else {
        problems.push(`${path}.${name}: not declared by the schema`);
      }
    }
  }

  return problems;
}

/** Validates against a schema of #/components/schemas by name. */
export function validateAgainstSchema(document: OpenApiDocument, schemaName: string, value: unknown): string[] {
  return validateSchema(document, { $ref: `#/components/schemas/${schemaName}` }, value);
}

/** The operation `method path` of the document; throws when the path or the method is not documented. */
export function operationOf(document: OpenApiDocument, method: string, path: string): OpenApiOperation {
  const operation = document.paths?.[path]?.[method.toLowerCase()];
  if (!operation) throw new Error(`The document does not document ${method.toUpperCase()} ${path}`);
  return operation;
}

/** The parameter `name` of the operation, in the given place ("query", "path", "header"), with its schema resolved. */
export function parameterOf(
  document: OpenApiDocument,
  operation: OpenApiOperation,
  place: string,
  name: string,
): OpenApiParameter & { schema: OpenApiSchema } {
  const parameter = operation.parameters?.find((entry) => entry.in === place && entry.name === name);
  if (!parameter?.schema) throw new Error(`The operation does not declare the ${place} parameter "${name}"`);
  return { ...parameter, schema: resolveSchema(document, parameter.schema) };
}

/** The schema of a response of the operation for a media type, as written (a $ref stays a $ref); throws when absent. */
export function responseSchemaOf(operation: OpenApiOperation, status: string, mediaType: string): OpenApiSchema {
  const schema = operation.responses?.[status]?.content?.[mediaType]?.schema;
  if (!schema) throw new Error(`The operation does not declare a ${mediaType} schema for ${status}`);
  return schema;
}

/** The schema of the request body of the operation for a media type, as written; throws when the operation takes none. */
export function requestSchemaOf(operation: OpenApiOperation, mediaType: string): OpenApiSchema {
  const schema = operation.requestBody?.content?.[mediaType]?.schema;
  if (!schema) throw new Error(`The operation does not declare a ${mediaType} request body`);
  return schema;
}

/** The names of the headers a response declares (compared without case, as HTTP does). */
export function responseHeaderNames(operation: OpenApiOperation, status: string): string[] {
  return Object.keys(operation.responses?.[status]?.headers ?? {}).map((name) => name.toLowerCase());
}
