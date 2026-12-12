/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrastRatio';
import { THEME_COLORS } from './theme';

// Read the real file at test time; vitest runs from the repo root (or from web/).
const tokensPath = [`${process.cwd()}/web/src/tokens.css`, `${process.cwd()}/src/tokens.css`].find((p) =>
  existsSync(p),
);
if (!tokensPath) throw new Error('tokens.css not found');
const css = readFileSync(tokensPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Returns the body of the first rule whose selector is exactly `selector`. */
function ruleBody(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Selector not found: ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

function parseProperties(body: string): Map<string, string> {
  const props = new Map<string, string>();
  for (const match of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    props.set(match[1], match[2].trim().replace(/\s+/g, ' '));
  }
  return props;
}

/** Resolves var(--x) references against the same theme (falling back to the light one). */
function resolve(props: Map<string, string>, name: string, fallback?: Map<string, string>): string {
  let value = props.get(name) ?? fallback?.get(name);
  if (value === undefined) throw new Error(`Missing token ${name}`);
  for (let depth = 0; depth < 10; depth++) {
    const ref = /^var\((--[\w-]+)\)$/.exec(value);
    if (!ref) return value;
    const next: string | undefined = props.get(ref[1]) ?? fallback?.get(ref[1]);
    if (next === undefined) throw new Error(`Missing token ${ref[1]} referenced by ${name}`);
    value = next;
  }
  throw new Error(`Circular token reference at ${name}`);
}

const light = parseProperties(ruleBody(':root'));
const darkAttr = parseProperties(ruleBody(":root[data-theme='dark']"));
const darkMedia = parseProperties(ruleBody(":root:not([data-theme='light'])"));

const themes: Array<[string, Map<string, string>]> = [
  ['light', light],
  ['dark', darkAttr],
];

const statuses = ['success', 'warning', 'danger', 'info'];

describe('token sanity', () => {
  it('light --text is #221b33', () => {
    expect(light.get('--text')).toBe('#221b33');
  });

  it('parses the three blocks with colour tokens', () => {
    expect(light.size).toBeGreaterThan(30);
    expect(darkAttr.size).toBeGreaterThan(20);
    expect(darkMedia.size).toBeGreaterThan(20);
  });
});

describe.each(themes)('WCAG AA contrast, %s theme', (_name, props) => {
  const get = (token: string) => resolve(props, token, light);
  const ratio = (fg: string, bg: string) => contrastRatio(get(fg), get(bg));

  const textPairs: Array<[string, string]> = [
    ...['--text', '--text-muted'].flatMap((fg) =>
      ['--bg', '--surface', '--surface-raised'].map((bg): [string, string] => [fg, bg]),
    ),
    ['--accent-text', '--bg'],
    ['--accent-text', '--surface'],
    ['--on-accent', '--accent'],
    ['--on-accent', '--accent-hover'],
    ['--accent-text-hover', '--bg'],
    ['--accent-text-hover', '--surface'],
    ['--text', '--warning-bg'],
    ['--accent-text', '--surface-raised'],
    ...statuses.map((s): [string, string] => [`--${s}-fg`, `--${s}-bg`]),
  ];

  it.each(textPairs)('%s on %s is at least 4.5:1', (fg, bg) => {
    expect(ratio(fg, bg), `${fg} ${get(fg)} on ${bg} ${get(bg)}`).toBeGreaterThanOrEqual(4.5);
  });

  const uiPairs: Array<[string, string]> = [
    ['--border-strong', '--surface'],
    ['--border-strong', '--bg'],
    ['--border-strong', '--surface-raised'],
    ['--focus', '--bg'],
    ['--focus', '--surface'],
  ];

  it.each(uiPairs)('%s on %s is at least 3:1', (fg, bg) => {
    expect(ratio(fg, bg), `${fg} ${get(fg)} on ${bg} ${get(bg)}`).toBeGreaterThanOrEqual(3);
  });
});

describe('dark theme blocks cannot drift', () => {
  it('@media and [data-theme=dark] define the same properties', () => {
    expect([...darkMedia.keys()].sort()).toEqual([...darkAttr.keys()].sort());
  });

  it('@media and [data-theme=dark] have the same values', () => {
    expect(Object.fromEntries(darkMedia)).toEqual(Object.fromEntries(darkAttr));
  });
});

describe('brand colours cannot drift from the tokens', () => {
  const webRoot = tokensPath.replace(/[\\/]src[\\/]tokens\.css$/, '');
  const read = (file: string) => readFileSync(`${webRoot}/${file}`, 'utf8');
  const hexes = (text: string) => [...text.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0].toLowerCase());

  it('favicon.svg uses --accent-text of each theme', () => {
    const svg = read('public/favicon.svg');
    expect(svg).toMatch(new RegExp(`\\.drop \\{ fill: ${light.get('--accent-text')}; \\}`, 'i'));
    expect(svg).toMatch(
      new RegExp(`prefers-color-scheme: dark\\)[\\s\\S]*\\.drop \\{ fill: ${darkAttr.get('--accent-text')}; \\}`, 'i'),
    );
  });

  it('icon-maskable.svg uses --accent as background and --on-accent for the drop', () => {
    const svg = read('public/icon-maskable.svg');
    expect(svg).toContain(`<rect width="512" height="512" fill="${light.get('--accent')}"/>`);
    // The mask uses white/black keywords, so the only literal hexes are the background and the drop.
    expect(hexes(svg).sort()).toEqual([light.get('--accent'), light.get('--on-accent')].sort());
  });

  it('theme-color metas of index.html are the --surface tokens', () => {
    const html = read('index.html');
    const metaFor = (scheme: string) =>
      new RegExp(
        `<meta name="theme-color" content="(#[0-9a-fA-F]{6})" media="\\(prefers-color-scheme: ${scheme}\\)"`,
      ).exec(html)?.[1];
    expect(metaFor('light')).toBe(light.get('--surface'));
    expect(metaFor('dark')).toBe(darkAttr.get('--surface'));
  });

  it('THEME_COLORS are the --surface tokens', () => {
    expect(THEME_COLORS.light).toBe(light.get('--surface'));
    expect(THEME_COLORS.dark).toBe(darkAttr.get('--surface'));
  });
});
