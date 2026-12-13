import { describe, expect, it } from 'vitest';
import { contrastRatio, parseHexColor, relativeLuminance } from './contrastRatio';

describe('parseHexColor', () => {
  it('parses six and three digit hex, case-insensitively', () => {
    expect(parseHexColor('#221b33')).toEqual([34, 27, 51]);
    expect(parseHexColor('#FFF')).toEqual([255, 255, 255]);
  });

  it('rejects values that are not hex colours', () => {
    expect(() => parseHexColor('red')).toThrow();
    expect(() => parseHexColor('#12345')).toThrow();
  });
});

describe('relativeLuminance', () => {
  it('is 0 for black and 1 for white', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 10);
  });

  it('uses the linear branch for very dark channels', () => {
    expect(relativeLuminance('#010101')).toBeCloseTo(1 / 255 / 12.92, 6);
  });
});

describe('contrastRatio', () => {
  it('is 21 for black on white and 1 for identical colours', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#7a7390', '#7a7390')).toBeCloseTo(1, 10);
  });

  it('is symmetric', () => {
    expect(contrastRatio('#a3132b', '#ffffff')).toBeCloseTo(contrastRatio('#ffffff', '#a3132b'), 10);
  });

  it('matches a known reference value (#777 on white is about 4.48)', () => {
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });
});
