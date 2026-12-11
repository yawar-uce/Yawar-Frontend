/**
 * A small validator of the subset of OpenAPI 3.1 schemas the Yawar services use, for the contract tests: `type` (also a
 * list such as ["string", "null"]), `properties`, `required`, `enum`, `format` (uuid, date, date-time, uri, int32, double),
 * `items`, `$ref` to #/components/schemas, minimum/maximum, minLength/maxLength, minItems/maxItems and `pattern`.
 *
 * It is strict on purpose: a property the schema does not declare is an error, so a field renamed by the backend (or in a
 * fixture) cannot slip through. Returns the list of problems, each prefixed with the path of the value ("$.items[0].name").
 */
export interface OpenApiSchema {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, OpenApiSchema>;
  required?: string[];
  additionalProperties?: boolean | OpenApiSchema;
  items?: OpenApiSchema;
  enum?: unknown[];
  format?: string;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
}

export interface OpenApiDocument {
  components?: { schemas?: Record<string, OpenApiSchema> };
}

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

/** Resolves a local reference such as "#/components/schemas/PointResponse". */
export function resolveSchema(document: OpenApiDocument, schema: OpenApiSchema): OpenApiSchema {
  if (schema.$ref === undefined) return schema;
  const match = /^#\/components\/schemas\/([A-Za-z0-9_.-]+)$/.exec(schema.$ref);
  const target = match ? document.components?.schemas?.[match[1]] : undefined;
  if (!target) throw new Error(`Unresolved reference ${schema.$ref}`);
  return resolveSchema(document, target);
}

/** Problems of `value` against `schema`; an empty list means it satisfies the contract. */
export function validateSchema(
  document: OpenApiDocument,
  schema: OpenApiSchema,
  value: unknown,
  path = '$',
): string[] {
  const resolved = resolveSchema(document, schema);
  const kind = kindOf(value);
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
