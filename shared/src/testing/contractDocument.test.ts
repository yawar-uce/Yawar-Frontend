import { describe, expect, it } from 'vitest';
import { nullableAsOneOf, readContract } from './contractDocument';
import { assertSupportedDocument, validateSchema } from './openapiSchema';

describe('nullableAsOneOf', () => {
  it('reads a nullable reference written with anyOf as the oneOf the validator knows, at any depth', () => {
    const written = { properties: { donation: { description: 'x', anyOf: [{ $ref: '#/components/schemas/Donation' }, { type: 'null' }] } } };

    expect(nullableAsOneOf(written)).toEqual({ properties: { donation: { description: 'x', oneOf: [{ $ref: '#/components/schemas/Donation' }, { type: 'null' }] } } });
  });

  it('leaves any other anyOf as it is, so the validator still refuses it', () => {
    const written = { anyOf: [{ type: 'string' }, { type: 'integer' }] };

    expect(nullableAsOneOf(written)).toEqual(written);
    expect(() => validateSchema({}, nullableAsOneOf(written) as object, 'x')).toThrow('unsupported keyword "anyOf"');
  });
});

describe('readContract', () => {
  it('reads the snapshot of a service, ready for the validator', () => {
    const contract = readContract('ms-traceability');

    expect(Object.keys(contract.paths ?? {})).toContain('/api/v1/traceability/units/{id}');
    expect(() => assertSupportedDocument(contract)).not.toThrow();
  });
});
