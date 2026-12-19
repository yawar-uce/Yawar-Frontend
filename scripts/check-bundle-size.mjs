#!/usr/bin/env node
// Bundle-size budget of the web build (YAW-247). Reads the build (web/dist), measures each JS and CSS file gzipped, the
// fonts the home page loads and what each lazy route needs as a whole (from the Vite manifest), and fails when a budget is
// exceeded, so a dependency, a page or a font that makes a load heavier is seen in the pull request.
//
// Usage: node scripts/check-bundle-size.mjs [dist-folder]      (default web/dist; `npm run size` in web)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const KB = 1000;

/**
 * Limits in bytes. JS and CSS are gzip (level 9); fonts are woff2, already compressed, so their raw size. The measured
 * values and the headroom of each are in docs/performance.md.
 *
 * What the visitor downloads is what is budgeted, not the sum of the parts: a page is a lazy JS chunk, the chunks it
 * shares with other pages and its stylesheets, so a new screen cannot be hidden by splitting it in files.
 * - entryJs: the entry script.
 * - initialCss: the stylesheets index.html loads (render-blocking).
 * - initial: entry + modulepreloads + stylesheets of index.html.
 * - fonts: the woff2 of the latin subsets that "/" loads on its first paint.
 * - lazyChunk: any lazy JS file. Deliberately 10 kB: a normal page can double, a chunk that swallows a library is caught.
 * - lazyCssChunk: any stylesheet that is not in index.html (the CSS of a page or of a group of pages).
 * - route: a lazy route as a whole: its chunk, the chunks it imports statically and the stylesheets of all of them, without
 *   what the initial load already has, each file counted once. A chunk two routes import counts for both.
 * - chartChunk: chunks named `vendor-chart-*` (the chart library of the dashboards, not in the build yet) may weigh more;
 *   a route that imports one gets that allowance on top of `route`.
 * - staffCore: the chunk named `staff-core-*`, the code the staff screens share (web/src/build/staffCore.ts). It is downloaded
 *   once and cached, so the route of a staff page (STAFF_PAGE) is measured without its JS; any other route that imported it
 *   would count it whole.
 * - lazyTotal: a tripwire for all the lazy JS together, high on purpose: nobody downloads it whole, it grows with every screen
 *   by design, and each one has its own budgets (docs/performance.md, "The deferred total"). Total CSS has no limit; it is only reported.
 */
export const BUDGET = {
  entryJs: 130 * KB,
  initialCss: 7 * KB,
  initial: 135 * KB,
  fonts: 182 * KB,
  lazyChunk: 10 * KB,
  lazyCssChunk: 2 * KB,
  route: 20 * KB,
  chartChunk: 40 * KB,
  staffCore: 20 * KB,
  lazyTotal: 140 * KB,
};

const CHART_CHUNK = /(^|\/)vendor-chart-[^/]*\.js$/;
const STAFF_CORE_CHUNK = /(^|\/)staff-core-[^/]*\.js$/;
const STAFF_PAGE = /\/(Staff|Hospital)[^/]*\.tsx$/;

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
      ? [Number.parseInt(from.replaceAll('?', '0'), 16), Number.parseInt(from.replaceAll('?', 'F'), 16)]
      : [Number.parseInt(from, 16), Number.parseInt(to ?? from, 16)],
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
 * The lazy routes of the build, from Vite's manifest (`build.manifest`): each direct dynamic import of the entry, with the
 * files it needs. Static imports are followed all the way down; a file the initial load has (the entry, its preloads and
 * its stylesheets) is not counted, and a file reached twice is counted once.
 * @param {Record<string, {file?: string, isEntry?: boolean, imports?: string[], dynamicImports?: string[], css?: string[]}>} manifest
 * @param {Iterable<string>} initialFiles files of the initial load, by path from the dist folder
 * @returns {{ route: string, files: string[] }[]}
 */
export function routesOf(manifest, initialFiles) {
  const initial = new Set(initialFiles);
  const entry = Object.values(manifest).find((chunk) => chunk.isEntry);
  if (!entry) throw new Error('The manifest has no entry chunk.');
  return [...new Set(entry.dynamicImports ?? [])].filter((key) => manifest[key]?.file).map((key) => {
    const files = new Set();
    const seen = new Set();
    const visit = (chunkKey) => {
      const chunk = manifest[chunkKey];
      if (!chunk || seen.has(chunkKey)) return;
      seen.add(chunkKey);
      for (const file of [chunk.file, ...(chunk.css ?? [])]) if (file && !initial.has(file)) files.add(file);
      (chunk.imports ?? []).forEach(visit);
    };
    visit(key);
    return { route: key, files: [...files] };
  });
}

/**
 * @param {string} indexHtml the built index.html
 * @param {Record<string, number>} sizes gzip bytes of each JS and CSS file, by path from the dist folder (assets/index-x.js)
 * @param {typeof BUDGET} budget
 * @param {Record<string, number>} fonts bytes of each font the first paint of "/" loads (woff2, not compressed again)
 * @param {Record<string, object>} [manifest] Vite's manifest; without it the routes are not checked
 * @returns {{ rows: { name: string, bytes: number, limit?: number, ok: boolean }[], violations: string[] }}
 *   a row without `limit` is only reported
 */
export function evaluate(indexHtml, sizes, budget = BUDGET, fonts = {}, manifest = undefined) {
  const { entry, stylesheets, preloads } = initialAssets(indexHtml);
  if (!entry || !(entry in sizes)) throw new Error(`The entry script of index.html (${entry ?? 'none'}) is not in the build.`);
  const sum = (names) => names.reduce((total, name) => total + (sizes[name] ?? 0), 0);
  const js = Object.keys(sizes).filter((name) => name.endsWith('.js'));
  const css = Object.keys(sizes).filter((name) => name.endsWith('.css'));
  const eager = new Set([entry, ...preloads]);
  const initialFiles = new Set([...eager, ...stylesheets]);
  const lazy = js.filter((name) => !eager.has(name));
  const lazyCss = css.filter((name) => !stylesheets.includes(name));
  const fontNames = Object.keys(fonts);
  const isChart = (name) => CHART_CHUNK.test(name);
  const classOf = (name) => {
    if (isChart(name)) return ['chart chunk', budget.chartChunk];
    return STAFF_CORE_CHUNK.test(name) ? ['staff core chunk', budget.staffCore] : ['lazy chunk', budget.lazyChunk];
  };

  const routes = manifest
    ? routesOf(manifest, initialFiles).map(({ route, files: needed }) => {
        const files = STAFF_PAGE.test(route) ? needed.filter((name) => !STAFF_CORE_CHUNK.test(name)) : needed;
        const charts = files.filter(isChart).length;
        return {
          name: `route ${route} (${files.length} files)`,
          bytes: sum(files),
          limit: budget.route + charts * budget.chartChunk,
        };
      })
    : [];

  const rows = [
    { name: `entry JS (${entry})`, bytes: sizes[entry], limit: budget.entryJs },
    { name: `initial CSS (${stylesheets.length} stylesheets of index.html)`, bytes: sum(stylesheets), limit: budget.initialCss },
    { name: 'initial load (entry + preloads + stylesheets of index.html)', bytes: sum([...initialFiles]), limit: budget.initial },
    { name: 'initial JS (entry + preloads; its limits are the two rows above)', bytes: sum([...eager]) },
    { name: `all lazy JS (${lazy.length} chunks)`, bytes: sum(lazy), limit: budget.lazyTotal },
    ...(fontNames.length > 0
      ? [{ name: `fonts of the first paint of "/" (${fontNames.length} woff2)`, bytes: fontNames.reduce((total, name) => total + fonts[name], 0), limit: budget.fonts }]
      : []),
    ...lazy.map((name) => {
      const [label, limit] = classOf(name);
      return { name: `${label} ${name}`, bytes: sizes[name], limit };
    }),
    ...lazyCss.map((name) => ({ name: `lazy CSS ${name}`, bytes: sizes[name], limit: budget.lazyCssChunk })),
    ...routes,
    { name: 'total CSS (reported, no limit)', bytes: sum(css) },
  ].map((row) => ({ ...row, ok: row.limit === undefined || row.bytes <= row.limit }));

  return { rows, violations: rows.filter((row) => !row.ok).map((row) => `${row.name}: ${row.bytes} B > ${row.limit} B`) };
}

const kb = (bytes) => `${(bytes / KB).toFixed(1)} kB`;

/** Runs the check on a build folder. Returns the exit code: 0 inside the budget, 1 over it, 2 no build or no manifest. */
export function main(dist, budget = BUDGET) {
  const indexPath = join(dist, 'index.html');
  const assets = join(dist, 'assets');
  if (!existsSync(indexPath) || !existsSync(assets)) {
    console.error(`No build in ${dist}: run "npm run build" first.`);
    return 2;
  }
  const manifestPath = join(dist, '.vite', 'manifest.json');
  if (!existsSync(manifestPath)) {
    console.error(`No ${manifestPath}: the routes cannot be budgeted without it (build.manifest of web/vite.config.ts).`);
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
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const { rows, violations } = evaluate(indexHtml, sizes, budget, fonts, manifest);
  for (const row of rows) {
    console.log(row.limit === undefined ? `info ${row.name}: ${kb(row.bytes)}` : `${row.ok ? 'ok  ' : 'FAIL'} ${row.name}: ${kb(row.bytes)} of ${kb(row.limit)}`);
  }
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
