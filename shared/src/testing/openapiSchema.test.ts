import { describe, expect, it } from 'vitest';
import {
  assertSupportedDocument,
  assertSupportedKeywords,
  operationOf,
  parameterOf,
  requestSchemaOf,
  resolveSchema,
  responseHeaderNames,
  responseSchemaOf,
  validateAgainstSchema,
  validateSchema,
  type OpenApiDocument,
  type OpenApiSchema,
} from './openapiSchema';

const doc: OpenApiDocument = {
  paths: {
    '/things': {
      get: {
        parameters: [{ name: 'size', in: 'query', schema: { $ref: '#/components/schemas/Size' } }],
        responses: {
          '200': {
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Item' } } },
            headers: { ETag: { schema: { type: 'string' } } },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      Item: { type: 'object', properties: { n: { type: 'integer', minimum: 1, maximum: 3 } } },
      Size: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
    },
  },
};

describe('the validator', () => {
  it('accepts a null only where the type list allows it', () => {
    const nullable: OpenApiSchema = { type: ['string', 'null'] };

    expect(validateSchema(doc, nullable, null)).toEqual([]);
    expect(validateSchema(doc, { type: 'string' }, null)).toEqual(['$: expected string, got null']);
  });

  it('checks ranges, lengths, item counts, patterns, uris and date-times', () => {
    expect(validateSchema(doc, { $ref: '#/components/schemas/Item' }, { n: 4 })).toEqual(['$.n: above 3']);
    expect(validateSchema(doc, { $ref: '#/components/schemas/Item' }, { n: 0 })).toEqual(['$.n: below 1']);
    expect(validateSchema(doc, { type: 'string', minLength: 2, maxLength: 3 }, 'a')).toEqual(['$: shorter than 2']);
    expect(validateSchema(doc, { type: 'string', minLength: 2, maxLength: 3 }, 'abcd')).toEqual(['$: longer than 3']);
    expect(validateSchema(doc, { type: 'array', minItems: 1, items: { type: 'string' } }, [])).toEqual(['$: fewer than 1 items']);
    expect(validateSchema(doc, { type: 'array', maxItems: 1 }, [1, 2])).toEqual(['$: more than 1 items']);
    expect(validateSchema(doc, { type: 'string', pattern: '^a+$' }, 'b')).toEqual(['$: does not match ^a+$']);
    expect(validateSchema(doc, { type: 'string', pattern: '^a+$' }, 'aaa')).toEqual([]);
    expect(validateSchema(doc, { type: 'string', format: 'uri' }, 'no uri')).toEqual(['$: not a uri']);
    expect(validateSchema(doc, { type: 'string', format: 'uri' }, 'https://yawar.ec/p')).toEqual([]);
    expect(validateSchema(doc, { type: 'string', format: 'date-time' }, '2026-12-14 08:00')).toEqual(['$: not a date-time']);
    expect(validateSchema(doc, { type: 'string', format: 'date-time' }, '2026-12-14T08:00:00-05:00')).toEqual([]);
    expect(validateSchema(doc, { type: 'integer', format: 'int32' }, 2 ** 31)).toEqual(['$: not an int32']);
    expect(validateSchema(doc, { type: 'integer' }, 1.5)).toEqual(['$: expected integer, got number']);
    expect(validateSchema(doc, { type: 'number' }, 2)).toEqual([]);
  });

  it('allows extra members only when the schema says so', () => {
    expect(validateSchema(doc, { type: 'object', additionalProperties: true }, { x: 1 })).toEqual([]);
    expect(validateSchema(doc, { type: 'object', additionalProperties: { type: 'string' } }, { x: 1 })).toEqual([
      '$.x: expected string, got integer',
    ]);
    expect(validateSchema(doc, { type: 'object' }, { x: 1 })).toEqual(['$.x: not declared by the schema']);
  });

  it('validates by schema name', () => {
    expect(validateAgainstSchema(doc, 'Item', { n: 2 })).toEqual([]);
    expect(validateAgainstSchema(doc, 'Item', { n: 9 })).toEqual(['$.n: above 3']);
  });
});

describe('unsupported keywords', () => {
  it.each(['anyOf', 'allOf', 'not', 'const', 'multipleOf', 'uniqueItems', 'exclusiveMinimum', 'patternProperties', 'nullable'])(
    'throws on %s instead of ignoring it',
    (keyword) => {
      const schema = { type: 'object', [keyword]: [{ type: 'string' }] } as OpenApiSchema;

      expect(() => validateSchema(doc, schema, {})).toThrow(`unsupported keyword "${keyword}"`);
      expect(() => assertSupportedKeywords(schema)).toThrow('unsupported keyword');
    },
  );

  it('throws on a keyword wrapped around a property, naming where it is', () => {
    const wrapped: OpenApiDocument = {
      components: {
        schemas: {
          Wrapper: { type: 'object', properties: { name: { anyOf: [{ type: 'string' }, { type: 'null' }] } as OpenApiSchema } },
        },
      },
    };

    expect(() => validateAgainstSchema(wrapped, 'Wrapper', { name: 'x' })).toThrow('unsupported keyword "anyOf" in the schema at $.name');
  });

  it('throws on a keyword inside a $ref target as well as next to the reference', () => {
    const target: OpenApiDocument = { components: { schemas: { A: { type: 'string', const: 'a' } as OpenApiSchema } } };

    expect(() => validateAgainstSchema(target, 'A', 'a')).toThrow('unsupported keyword "const"');
    expect(() => validateSchema(doc, { $ref: '#/components/schemas/Item', type: 'string' }, {})).toThrow('next to $ref');
  });

  it('throws on a format it cannot check', () => {
    expect(() => validateSchema(doc, { type: 'string', format: 'email' }, 'a@b.ec')).toThrow('unsupported format "email"');
    expect(validateSchema(doc, { type: 'number', format: 'double' }, 1.5)).toEqual([]);
  });

  it('takes `binary` for the body of a file (a PDF): a string whose bytes it does not look at', () => {
    expect(validateSchema(doc, { type: 'string', format: 'binary' }, '%PDF-1.7')).toEqual([]);
    expect(validateSchema(doc, { type: 'string', format: 'binary' }, 7)).not.toEqual([]);
  });

  it('knows that annotations and x- extensions change nothing', () => {
    const annotated: OpenApiSchema = {
      type: 'string',
      description: 'd',
      title: 't',
      deprecated: true,
      readOnly: true,
      writeOnly: false,
      example: 'e',
      examples: ['e'],
      default: 'e',
      'x-internal': true,
    } as OpenApiSchema;

    expect(validateSchema(doc, annotated, 'x')).toEqual([]);
    expect(validateSchema(doc, annotated, 1)).toEqual(['$: expected string, got integer']);
  });

  it('assertSupportedDocument reaches schemas no value visits: components, parameters, bodies, responses and headers', () => {
    const bad = (patch: (document: OpenApiDocument) => void) => {
      const copy = structuredClone(doc);
      patch(copy);
      return () => assertSupportedDocument(copy);
    };

    expect(() => assertSupportedDocument(doc)).not.toThrow();
    expect(bad((d) => (d.components!.schemas!.Item.properties!.n = { anyOf: [] } as OpenApiSchema))).toThrow(
      'unsupported keyword "anyOf" in the schema at #/components/schemas/Item.n',
    );
    expect(bad((d) => (d.components!.schemas!.Item.properties!.list = { type: 'array', items: { not: {} } as OpenApiSchema }))).toThrow(
      'at #/components/schemas/Item.list[]',
    );
    expect(bad((d) => (d.components!.schemas!.Item.additionalProperties = { const: 1 } as OpenApiSchema))).toThrow('unsupported keyword "const"');
    expect(bad((d) => (d.paths!['/things'].get.parameters![0].schema = { oneOf: [] } as OpenApiSchema))).toThrow('GET /things parameter size');
    expect(bad((d) => (d.components!.schemas!.Item.properties!.n = { oneOf: [{ type: 'string' }, { anyOf: [] } as OpenApiSchema] } as OpenApiSchema))).toThrow(
      'unsupported keyword "anyOf" in the schema at #/components/schemas/Item.n.oneOf[1]',
    );
    expect(bad((d) => (d.paths!['/things'].get.responses!['200'].content!['application/json'].schema = { allOf: [] } as OpenApiSchema))).toThrow(
      'GET /things 200 application/json',
    );
    expect(bad((d) => (d.paths!['/things'].get.responses!['200'].headers!.ETag.schema = { not: {} } as OpenApiSchema))).toThrow('header ETag');
    expect(bad((d) => (d.paths!['/things'].get.requestBody = { content: { 'application/json': { schema: { not: {} } as OpenApiSchema } } }))).toThrow(
      'GET /things request application/json',
    );
  });
});

describe('oneOf', () => {
  const nullableItem: OpenApiDocument = {
    components: {
      schemas: {
        Reading: { type: 'object', properties: { value: { type: 'number' } }, required: ['value'] },
        Unit: {
          type: 'object',
          properties: {
            last: { description: 'Null until the first reading', oneOf: [{ $ref: '#/components/schemas/Reading' }, { type: 'null' }] },
          },
        },
      },
    },
  };

  it('accepts the object branch and the null branch of a nullable reference', () => {
    expect(validateAgainstSchema(nullableItem, 'Unit', { last: { value: 1.5 } })).toEqual([]);
    expect(validateAgainstSchema(nullableItem, 'Unit', { last: null })).toEqual([]);
    expect(validateAgainstSchema(nullableItem, 'Unit', {})).toEqual([]);
  });

  it('rejects a value that no branch accepts and tells what each branch said', () => {
    expect(validateAgainstSchema(nullableItem, 'Unit', { last: 'x' })).toEqual([
      '$.last: matches none of the oneOf branches ([0] $.last: expected object, got string; [1] $.last: expected null, got string)',
    ]);
    expect(validateAgainstSchema(nullableItem, 'Unit', { last: { value: 'x' } })).toEqual([
      '$.last: matches none of the oneOf branches ([0] $.last.value: expected number, got string; [1] $.last: expected null, got object)',
    ]);
    expect(validateAgainstSchema(nullableItem, 'Unit', { last: {} })[0]).toContain('$.last.value: required but missing');
    expect(validateAgainstSchema(nullableItem, 'Unit', { last: { value: 1, extra: true } })[0]).toContain('$.last.extra: not declared by the schema');
  });

  it('rejects a value that two branches accept: oneOf means exactly one', () => {
    const overlapping: OpenApiSchema = { oneOf: [{ type: 'number' }, { type: 'integer' }] };

    expect(validateSchema(doc, overlapping, 2)).toEqual(['$: matches 2 of the 2 oneOf branches, it must match exactly one']);
    expect(validateSchema(doc, overlapping, 2.5)).toEqual([]);
  });

  it('resolves a $ref to a schema that is a oneOf', () => {
    const referenced: OpenApiDocument = { components: { schemas: { Maybe: { oneOf: [{ type: 'string' }, { type: 'null' }] } } } };

    expect(validateAgainstSchema(referenced, 'Maybe', null)).toEqual([]);
    expect(validateAgainstSchema(referenced, 'Maybe', 3)).toHaveLength(1);
  });

  it('refuses a oneOf that is not a list of two branches or that has constraints beside it', () => {
    expect(() => validateSchema(doc, { oneOf: [] }, 1)).toThrow('unsupported oneOf in the schema at $');
    expect(() => validateSchema(doc, { oneOf: [{ type: 'string' }] }, 'x')).toThrow('at least two branches');
    expect(() => validateSchema(doc, { type: 'string', oneOf: [{ type: 'string' }, { type: 'null' }] }, 'x')).toThrow(
      'unsupported keyword "type" next to oneOf',
    );
    expect(() => validateSchema(doc, { oneOf: [{ type: 'string' }, { not: {} } as OpenApiSchema] }, 'x')).toThrow('unsupported keyword "not"');
  });

  it('assertSupportedDocument walks the branches of a oneOf', () => {
    expect(() => assertSupportedDocument(nullableItem)).not.toThrow();
  });
});

describe('references', () => {
  it('fails loudly on a reference it cannot resolve', () => {
    expect(() => validateSchema(doc, { $ref: '#/components/schemas/Missing' }, {})).toThrow('Unresolved reference');
    expect(() => validateSchema(doc, { $ref: 'http://elsewhere/x' }, {})).toThrow('Unresolved reference');
  });

  it('detects a reference that points at itself', () => {
    const loop: OpenApiDocument = { components: { schemas: { Self: { $ref: '#/components/schemas/Self' } } } };

    expect(() => resolveSchema(loop, { $ref: '#/components/schemas/Self' })).toThrow('Circular $ref: #/components/schemas/Self -> #/components/schemas/Self');
  });

  it('detects a cycle of references and names the chain', () => {
    const loop: OpenApiDocument = {
      components: {
        schemas: {
          A: { $ref: '#/components/schemas/B' },
          B: { $ref: '#/components/schemas/C' },
          C: { $ref: '#/components/schemas/A' },
        },
      },
    };

    expect(() => validateAgainstSchema(loop, 'A', {})).toThrow(
      'Circular $ref: #/components/schemas/A -> #/components/schemas/B -> #/components/schemas/C -> #/components/schemas/A',
    );
  });

  it('follows a chain of references that ends', () => {
    const chain: OpenApiDocument = {
      components: { schemas: { A: { $ref: '#/components/schemas/B' }, B: { $ref: '#/components/schemas/C' }, C: { type: 'string' } } },
    };

    expect(resolveSchema(chain, { $ref: '#/components/schemas/A' })).toEqual({ type: 'string' });
  });

  it('still validates a recursive structure through its properties (finite values)', () => {
    const tree: OpenApiDocument = {
      components: {
        schemas: {
          Node: { type: 'object', properties: { next: { $ref: '#/components/schemas/Node' }, n: { type: 'integer' } } },
        },
      },
    };

    expect(validateAgainstSchema(tree, 'Node', { n: 1, next: { n: 2, next: { n: 'x' } } })).toEqual([
      '$.next.next.n: expected integer, got string',
    ]);
    expect(() => assertSupportedDocument(tree)).not.toThrow();
  });
});

describe('operations of a document', () => {
  it('finds an operation, a parameter, a response schema and its headers', () => {
    const operation = operationOf(doc, 'GET', '/things');

    expect(parameterOf(doc, operation, 'query', 'size').schema).toMatchObject({ minimum: 1, maximum: 50, default: 20 });
    expect(responseSchemaOf(operation, '200', 'application/json')).toEqual({ $ref: '#/components/schemas/Item' });
    expect(responseHeaderNames(operation, '200')).toEqual(['etag']);
    expect(responseHeaderNames(operation, '404')).toEqual([]);
  });

  it('finds the schema of a request body, and says when the operation takes none', () => {
    const withBody: OpenApiDocument = {
      paths: {
        '/things': {
          post: { requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Item' } } } } },
          get: {},
        },
      },
    };

    expect(requestSchemaOf(operationOf(withBody, 'post', '/things'), 'application/json')).toEqual({ $ref: '#/components/schemas/Item' });
    expect(() => requestSchemaOf(operationOf(withBody, 'get', '/things'), 'application/json')).toThrow('request body');
    expect(() => requestSchemaOf(operationOf(withBody, 'post', '/things'), 'text/plain')).toThrow('text/plain');
  });

  it('reads whether a header parameter is required', () => {
    const withHeader: OpenApiDocument = {
      paths: { '/things': { put: { parameters: [{ name: 'If-Match', in: 'header', required: true, schema: { type: 'string' } }] } } },
    };

    expect(parameterOf(withHeader, operationOf(withHeader, 'put', '/things'), 'header', 'If-Match')).toMatchObject({ required: true });
  });

  it('throws when the path, the method, the parameter or the response is not documented', () => {
    expect(() => operationOf(doc, 'GET', '/other')).toThrow('does not document GET /other');
    expect(() => operationOf(doc, 'DELETE', '/things')).toThrow('does not document DELETE /things');
    expect(() => parameterOf(doc, operationOf(doc, 'GET', '/things'), 'query', 'page')).toThrow('"page"');
    expect(() => responseSchemaOf(operationOf(doc, 'GET', '/things'), '404', 'application/problem+json')).toThrow('404');
  });
});
