import { describe, expect, it } from 'vitest';
import { appointmentReference, referenceLabel, referencesOf, REFERENCE_LENGTH } from './appointmentReference';

/** An appointment id whose last 12 characters are `tail`. */
const id = (tail: string) => `00000000-0000-4000-8000-${tail}`;

describe('appointmentReference', () => {
  it('is the last 6 characters of the id without hyphens, in lower case', () => {
    expect(REFERENCE_LENGTH).toBe(6);
    expect(appointmentReference(id('0123456a1b2c'))).toBe('6a1b2c');
    expect(appointmentReference(id('0123456A1B2C').toUpperCase())).toBe('6a1b2c');
  });

  it('can be longer, and skips the hyphens when it crosses one', () => {
    expect(appointmentReference(id('0123456a1b2c'), 8)).toBe('456a1b2c');
    expect(appointmentReference(id('0123456a1b2c'), 14)).toBe('00' + '0123456a1b2c');
  });

  it('does not fail on an id shorter than the code', () => {
    expect(appointmentReference('ab-c')).toBe('abc');
  });
});

describe('referenceLabel', () => {
  it('says «Cita …» and the code', () => {
    expect(referenceLabel(id('0123456a1b2c'))).toBe('Cita …6a1b2c');
    expect(referenceLabel(id('0123456a1b2c'), 8)).toBe('Cita …456a1b2c');
  });
});

describe('referencesOf', () => {
  it('gives every line the usual 6 characters when no two share them', () => {
    const codes = referencesOf([id('0000aaaa1111'), id('0000bbbb2222')]);

    expect(codes.get(id('0000aaaa1111'))).toBe('aa1111');
    expect(codes.get(id('0000bbbb2222'))).toBe('bb2222');
  });

  it('extends both lines that share the 6 characters to 8, and only them', () => {
    const one = id('0000ab123456');
    const two = id('0000cd123456');
    const other = id('0000ef654321');
    const codes = referencesOf([one, two, other]);

    expect(codes.get(one)).toBe('ab123456');
    expect(codes.get(two)).toBe('cd123456');
    expect(codes.get(other)).toBe('654321');
  });

  it('goes on to 10 when the first 8 are shared as well', () => {
    const one = id('0011abcdef12');
    const two = id('0022abcdef12');
    const codes = referencesOf([one, two]);

    expect(codes.get(one)).toBe('11abcdef12');
    expect(codes.get(two)).toBe('22abcdef12');
  });

  it('keeps extending two characters at a time until the codes differ', () => {
    const lines = [id('a13456789abc'), id('b23456789abc'), id('c33456789abc')];
    const codes = referencesOf(lines);

    expect(lines.map((line) => codes.get(line))).toEqual(['a13456789abc', 'b23456789abc', 'c33456789abc']);
  });

  it('never gives two different lines the same code', () => {
    const lines = ['0000ab123456', '0000cd123456', '00ffab123456', '11ffab123456', '0000aaaa1111'].map(id);
    const codes = [...referencesOf(lines).values()];

    expect(new Set(codes).size).toBe(lines.length);
  });

  it('makes the short code a donor reads the end of the longer code staff sees', () => {
    const lines = [id('0011abcdef12'), id('0022abcdef12')];
    const codes = referencesOf(lines);

    for (const line of lines) expect(codes.get(line)?.endsWith(appointmentReference(line))).toBe(true);
  });

  it('does not treat the same appointment listed twice as a collision', () => {
    const line = id('0000aaaa1111');
    const codes = referencesOf([line, line.toUpperCase(), id('0000bbbb2222')]);

    expect(codes.get(line)).toBe('aa1111');
    expect(codes.get(line.toUpperCase())).toBe('aa1111');
  });

  it('falls back to the whole id when only its first characters differ', () => {
    const p = `a${'0'.repeat(31)}`;
    const q = `b${'0'.repeat(31)}`;
    const codes = referencesOf([p, q]);

    expect(codes.get(p)).toBe(p);
    expect(codes.get(q)).toBe(q);
  });

  it('handles no lines and one line', () => {
    expect(referencesOf([]).size).toBe(0);
    expect(referencesOf([id('0000aaaa1111')]).get(id('0000aaaa1111'))).toBe('aa1111');
  });
});
