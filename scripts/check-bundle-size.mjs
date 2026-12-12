#!/usr/bin/env node
// Bundle-size budget of the web build (YAW-247). Reads the build (web/dist), measures each JS and CSS file gzipped and the
// fonts the home page loads, and fails when a budget is exceeded, so a dependency, a page or a font that makes the first
// load heavier is seen in the pull request.
//
// Usage: node scripts/check-bundle-size.mjs [dist-folder]      (default web/dist; `npm run size` in web)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const KB = 1000;

/**
 * Limits in bytes. JS and CSS are gzip (level 9); fonts are woff2, already compressed, so their raw size. Measured on
 * 2026-12-11 (see docs/performance.md): entry 109.8 kB, largest lazy chunk 4.5 kB, all lazy JS 32.7 kB, all CSS 8.3 kB,
 * initial load (entry + the CSS of index.html) 115.7 kB, fonts of the first paint of "/" 165.5 kB.
 *
 * By class:
 * - entryJs: the entry script, with 18 % of headroom.
 * - lazyChunk: any other chunk (a page, a shared piece). Deliberately 10 kB, not 20 % over the largest (4.5 kB): a normal
 *   page can double, a chunk that swallows a library is caught.
 * - chartChunk: chunks named `vendor-chart-*` (the chart library of the dashboards, not in the build yet) may weigh more.
 * - lazyTotal: all the lazy JS together, measured + 50 % of headroom, because pages are added every sprint.
 * - totalCss and initial: about 15 % of headroom (14 % and 17 %).
 * - fonts: the woff2 of the latin subsets that "/" loads on its first paint, measured + 10 %.
 */
export const BUDGET = {
  entryJs: 130 * KB,
  lazyChunk: 10 * KB,
  chartChunk: 40 * KB,
  lazyTotal: 50 * KB,
  totalCss: 9.5 * KB,
  initial: 135 * KB,
  fonts: 182 * KB,
};

const CHART_CHUNK = /(^|\/)vendor-chart-[^/]*\.js$/;

export const gzipBytes = (buffer) => gzipSync(buffer, { level: 9 }).length;

/** The files of index.html that the first load needs: its module script (the entry) and its stylesheets. */
export function initialAssets(indexHtml) {
  const names = (pattern) => [...indexHtml.matchAll(pattern)].map((match) => match[1].replace(/^\//, ''));
  return {
    entry: names(/<script[^>]*type="module"[^>]*src="([^"]+)"/g)[0] ?? null,
    stylesheets: names(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g),
    preloads: names(/<link[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g),
  };
}

/**
 * True when a CSS unicode-range covers the letters of Spanish text: A and the n with tilde. Handles the three forms of a
 * range: `U+41`, `U+0-7F` and the wildcard `U+??` (minified CSS writes the latin subset as `U+??`, that is U+00-FF).
 */
function coversSpanish(unicodeRange) {
  const ranges = [...unicodeRange.matchAll(/U\+([0-9A-Fa-f?]+)(?:-([0-9A-Fa-f]+))?/gi)].map(([, from, to]) =>
    from.includes('?')
      ? [parseInt(from.replaceAll('?', '0'), 16), parseInt(from.replaceAll('?', 'F'), 16)]
      : [parseInt(from, 16), parseInt(to ?? from, 16)],
  );
  const covers = (codePoint) => ranges.some(([first, last]) => codePoint >= first && codePoint <= last);
  return covers(0x41) && covers(0xf1);
}

/**
 * The fonts the home page downloads on its first paint, from the CSS the entry loads: browsers fetch a @font-face only
 * for the characters on the page, and the text is Spanish, so that is the subset whose unicode-range covers A and n with
 * tilde (the "latin" subset of fontsource; "latin-ext" and "vietnamese" are never fetched). A @font-face without a
 * unicode-range covers everything, so it counts. Returns paths from the dist folder (assets/x.woff2).
 */
export function firstPaintFonts(css) {
  const found = new Set();
  for (const [, body] of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const range = body.match(/unicode-range\s*:\s*([^;]+)/)?.[1];
    if (range && !coversSpanish(range)) continue;
    for (const [, url] of body.matchAll(/url\(\s*["']?([^"')]+\.woff2)["']?\s*\)/g)) found.add(`assets/${basename(url)}`);
  }
  return [...found];
}

/**
 * @param {string} indexHtml the built index.html
 * @param {Record<string, number>} sizes gzip bytes of each JS and CSS file, by path from the dist folder (assets/index-x.js)
 * @param {typeof BUDGET} budget
 * @param {Record<string, number>} fonts bytes of each font the first paint of "/" loads (woff2, not compressed again)
 * @returns {{ rows: { name: string, bytes: number, limit: number, ok: boolean }[], violations: string[] }}
 */
export function evaluate(indexHtml, sizes, budget = BUDGET, fonts = {}) {
  const { entry, stylesheets, preloads } = initialAssets(indexHtml);
  if (!entry || !(entry in sizes)) throw new Error(`The entry script of index.html (${entry ?? 'none'}) is not in the build.`);
  const sum = (names) => names.reduce((total, name) => total + (sizes[name] ?? 0), 0);
  const js = Object.keys(sizes).filter((name) => name.endsWith('.js'));
  const css = Object.keys(sizes).filter((name) => name.endsWith('.css'));
  const eager = new Set([entry, ...preloads]);
  const lazy = js.filter((name) => !eager.has(name));
  const fontNames = Object.keys(fonts);

  const rows = [
    { name: `entry JS (${entry})`, bytes: sizes[entry], limit: budget.entryJs },
    { name: 'total CSS', bytes: sum(css), limit: budget.totalCss },
    { name: 'initial load (entry + preloads + stylesheets of index.html)', bytes: sum([...eager, ...stylesheets]), limit: budget.initial },
    { name: `all lazy JS (${lazy.length} chunks)`, bytes: sum(lazy), limit: budget.lazyTotal },
    ...(fontNames.length > 0
      ? [{ name: `fonts of the first paint of "/" (${fontNames.length} woff2)`, bytes: fontNames.reduce((total, name) => total + fonts[name], 0), limit: budget.fonts }]
      : []),
    ...lazy.map((name) => ({
      name: `${CHART_CHUNK.test(name) ? 'chart chunk' : 'lazy chunk'} ${name}`,
      bytes: sizes[name],
      limit: CHART_CHUNK.test(name) ? budget.chartChunk : budget.lazyChunk,
    })),
  ].map((row) => ({ ...row, ok: row.bytes <= row.limit }));

  return { rows, violations: rows.filter((row) => !row.ok).map((row) => `${row.name}: ${row.bytes} B > ${row.limit} B`) };
}

const kb = (bytes) => `${(bytes / KB).toFixed(1)} kB`;

/** Runs the check on a build folder. Returns the exit code: 0 inside the budget, 1 over it, 2 no build. */
export function main(dist, budget = BUDGET) {
  const indexPath = join(dist, 'index.html');
  const assets = join(dist, 'assets');
  if (!existsSync(indexPath) || !existsSync(assets)) {
    console.error(`No build in ${dist}: run "npm run build" first.`);
    return 2;
  }
  const sizes = {};
  for (const file of readdirSync(assets)) {
    if (/\.(js|css)$/.test(file)) sizes[`assets/${file}`] = gzipBytes(readFileSync(join(assets, file)));
  }
  const indexHtml = readFileSync(indexPath, 'utf8');
  const fonts = {};
  for (const stylesheet of initialAssets(indexHtml).stylesheets) {
    const path = join(dist, stylesheet);
    if (!existsSync(path)) continue;
    for (const font of firstPaintFonts(readFileSync(path, 'utf8'))) {
      if (existsSync(join(dist, font))) fonts[font] = statSync(join(dist, font)).size;
    }
  }
  const { rows, violations } = evaluate(indexHtml, sizes, budget, fonts);
  for (const row of rows) console.log(`${row.ok ? 'ok  ' : 'FAIL'} ${row.name}: ${kb(row.bytes)} of ${kb(row.limit)}`);
  if (violations.length > 0) {
    console.error(`::error::Bundle budget exceeded:\n${violations.join('\n')}`);
    return 1;
  }
  console.log('Bundle budget respected.');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(process.argv[2] ?? 'web/dist'));
}
