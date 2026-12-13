/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '../../contrastRatio';

// The chart tokens of tokens.css (YAW-249): the colours of the series and of the status mark were validated with the dataviz
// palette script against the chart surface of each theme (the output is in docs/design-system.md). This pins the three blocks
// of the file to each other and the marks to 3:1 on the surface, so a change of a token cannot pass unnoticed.
const path = [`${process.cwd()}/web/src/tokens.css`, `${process.cwd()}/src/tokens.css`].find((candidate) => existsSync(candidate));
if (!path) throw new Error('tokens.css not found');
const css = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function blockOf(selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Selector not found: ${selector}`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  return new Map([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]));
}

const light = blockOf(':root');
const dark = blockOf(":root[data-theme='dark']");
const darkMedia = blockOf(":root:not([data-theme='light'])");

const CHART_TOKENS = ['--chart-line', '--chart-out', '--chart-band', '--chart-grid', '--chart-axis'] as const;

describe('chart tokens', () => {
  it.each(CHART_TOKENS)('%s is defined in the light theme and in both dark blocks, and the dark blocks agree', (token) => {
    expect(light.get(token), 'light').toMatch(/^#[0-9a-f]{6}$/);
    expect(dark.get(token), 'dark').toMatch(/^#[0-9a-f]{6}$/);
    expect(darkMedia.get(token), 'dark (system)').toBe(dark.get(token));
  });

  it.each([
    ['light', light],
    ['dark', dark],
  ])('the series and the status mark keep 3:1 against the chart surface, %s theme', (_name, theme) => {
    const surface = theme.get('--surface') ?? light.get('--surface') ?? '';

    expect(contrastRatio(theme.get('--chart-line') ?? '', surface)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(theme.get('--chart-out') ?? '', surface)).toBeGreaterThanOrEqual(3);
  });

  it('keeps the grid and the axis recessive: closer to the surface than the text, and the axis stronger than the grid', () => {
    for (const theme of [light, dark]) {
      const surface = theme.get('--surface') ?? light.get('--surface') ?? '';
      const grid = contrastRatio(theme.get('--chart-grid') ?? '', surface);
      const axis = contrastRatio(theme.get('--chart-axis') ?? '', surface);
      const text = contrastRatio(theme.get('--text-muted') ?? light.get('--text-muted') ?? '', surface);

      expect(grid).toBeLessThan(axis);
      expect(axis).toBeLessThan(text);
      expect(grid).toBeLessThan(1.5);
    }
  });

  it('draws the series and the status in different hues', () => {
    expect(light.get('--chart-line')).not.toBe(light.get('--chart-out'));
    expect(dark.get('--chart-line')).not.toBe(dark.get('--chart-out'));
  });

  it('uses the status red of the system in the light theme, so the mark and the text of an alert agree', () => {
    expect(light.get('--chart-out')).toBe(light.get('--danger'));
  });
});
