import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUDGET, evaluate, firstPaintFonts, gzipBytes, initialAssets, main, routesOf } from './check-bundle-size.mjs';

const INDEX = `<!doctype html><html><head>
<script type="module" crossorigin src="/assets/index-A.js"></script>
<link rel="modulepreload" crossorigin href="/assets/vendor-B.js">
<link rel="stylesheet" crossorigin href="/assets/index-C.css">
</head><body></body></html>`;

const within = {
  'assets/index-A.js': 100_000,
  'assets/vendor-B.js': 10_000,
  'assets/index-C.css': 5_000,
  'assets/Page-D.js': 3_000,
  'assets/Page-E.css': 1_000,
};
const budget = {
  entryJs: 120_000,
  initialCss: 6_000,
  initial: 130_000,
  fonts: 100_000,
  lazyChunk: 8_000,
  lazyCssChunk: 2_000,
  route: 12_000,
  chartChunk: 30_000,
  staffCore: 9_000,
  lazyTotal: 20_000,
};

/**
 * What Vite writes to dist/.vite/manifest.json, reduced to what the check reads. Two routes (A and B) share the chunk
 * "_shared" and the stylesheet of "_shared"; B also has a stylesheet of its own; "_deep" is imported by "_shared" only.
 * `index.html` is the entry: the routes import it, and it is part of the initial load.
 */
const MANIFEST = {
  'index.html': { file: 'assets/index-A.js', isEntry: true, css: ['assets/index-C.css'], dynamicImports: ['src/A.tsx', 'src/B.tsx', 'src/Gone.tsx'] },
  '_vendor-B.js': { file: 'assets/vendor-B.js', imports: ['index.html'] },
  '_shared-S.js': { file: 'assets/shared-S.js', imports: ['index.html', '_vendor-B.js', '_deep-T.js'], css: ['assets/shared-S.css'] },
  '_deep-T.js': { file: 'assets/deep-T.js' },
  'src/A.tsx': { file: 'assets/A-1.js', isDynamicEntry: true, imports: ['index.html', '_shared-S.js'], css: ['assets/A-1.css'] },
  'src/B.tsx': { file: 'assets/B-2.js', isDynamicEntry: true, imports: ['_shared-S.js', '_deep-T.js'], css: ['assets/shared-S.css'] },
};
const lazySizes = {
  ...within,
  'assets/shared-S.js': 3_000,
  'assets/shared-S.css': 1_000,
  'assets/deep-T.js': 500,
  'assets/A-1.js': 2_000,
  'assets/A-1.css': 700,
  'assets/B-2.js': 1_500,
};

describe('initialAssets', () => {
  it('finds the entry script, the stylesheets and the preloads of index.html', () => {
    expect(initialAssets(INDEX)).toEqual({ entry: 'assets/index-A.js', stylesheets: ['assets/index-C.css'], preloads: ['assets/vendor-B.js'] });
  });

  it('does not take the preload of a font for a module preload: fonts have their own budget', () => {
    const withFont = INDEX.replace(
      '</head>',
      '<link rel="preload" as="font" type="font/woff2" crossorigin href="/assets/bricolage-latin-C.woff2"></head>',
    );

    expect(initialAssets(withFont)).toEqual(initialAssets(INDEX));
  });

  it('has no entry when index.html has no module script', () => {
    expect(initialAssets('<html></html>').entry).toBeNull();
  });
});

describe('firstPaintFonts', () => {
  // The forms of range of the real build: a wildcard (latin), a list of ranges (latin-ext) and an explicit span.
  const face = (file, range) => `@font-face{font-family:X;src:url(/assets/${file})format("woff2-variations");${range ? `unicode-range:${range}` : ''}}`;
  const css = [
    face('x-latin-ext.woff2', 'U+100-2BA,U+2BD-2C5,U+1E00-1E9F'),
    face('x-latin.woff2', 'U+??,U+131,U+152-153'),
    face('x-vietnamese.woff2', 'U+102-103,U+110-111,U+1EA0-1EF9'),
  ].join('');

  it('keeps only the subset that covers Spanish text', () => {
    expect(firstPaintFonts(css)).toEqual(['assets/x-latin.woff2']);
  });

  it('understands an explicit span and lower case', () => {
    expect(firstPaintFonts(face('x.woff2', 'u+0000-00ff,u+0131'))).toEqual(['assets/x.woff2']);
    expect(firstPaintFonts(face('x.woff2', 'U+20-7E'))).toEqual([]);
    expect(firstPaintFonts(face('x.woff2', 'U+4??,U+0041'))).toEqual([]);
  });

  it('counts a face without unicode-range, which covers everything, once', () => {
    expect(firstPaintFonts(face('all.woff2') + face('all.woff2'))).toEqual(['assets/all.woff2']);
  });

  it('ignores a face that is not woff2 and css without fonts', () => {
    expect(firstPaintFonts('@font-face{src:url(/a.ttf)}body{color:red}')).toEqual([]);
  });
});

describe('evaluate', () => {
  it('accepts a build inside the budget and counts the preload as initial, not as a lazy chunk', () => {
    const { rows, violations } = evaluate(INDEX, within, budget);
    expect(violations).toEqual([]);
    expect(rows.find((row) => row.name.startsWith('initial load'))?.bytes).toBe(115_000);
    expect(rows.filter((row) => row.name.startsWith('lazy chunk')).map((row) => row.name)).toEqual(['lazy chunk assets/Page-D.js']);
    expect(rows.find((row) => row.name.startsWith('initial CSS'))?.bytes).toBe(5_000);
  });

  it('reports the initial JS, the entry and its preloads, apart from the stylesheets', () => {
    const row = evaluate(INDEX, within, budget).rows.find(({ name }) => name.startsWith('initial JS'));

    expect(row).toMatchObject({ name: 'initial JS (entry + preloads; its limits are the two rows above)', bytes: 110_000, ok: true });
    expect(row.limit).toBeUndefined();
  });

  it('fails when the entry is over its limit', () => {
    const { violations } = evaluate(INDEX, { ...within, 'assets/index-A.js': 121_000 }, budget);
    expect(violations).toContain('entry JS (assets/index-A.js): 121000 B > 120000 B');
  });

  it('fails when a lazy chunk is over its limit', () => {
    const { violations } = evaluate(INDEX, { ...within, 'assets/Page-D.js': 8_001 }, budget);
    expect(violations).toEqual(['lazy chunk assets/Page-D.js: 8001 B > 8000 B']);
  });

  it('gives a chart chunk its own, larger limit', () => {
    const chart = { ...within, 'assets/vendor-chart-F.js': 25_000 };
    expect(evaluate(INDEX, chart, { ...budget, lazyTotal: 40_000 }).violations).toEqual([]);
    const over = evaluate(INDEX, { ...chart, 'assets/vendor-chart-F.js': 30_001 }, { ...budget, lazyTotal: 40_000 });
    expect(over.violations).toEqual(['chart chunk assets/vendor-chart-F.js: 30001 B > 30000 B']);
  });

  it('fails when all the lazy JS is over its limit even if every chunk is small', () => {
    const many = Object.fromEntries(Array.from({ length: 5 }, (_, index) => [`assets/P${index}.js`, 5_000]));
    const { violations } = evaluate(INDEX, { ...within, ...many }, budget);
    expect(violations).toEqual(['all lazy JS (6 chunks): 28000 B > 20000 B']);
  });

  it('fails when the CSS of index.html is over its limit, and when a lazy stylesheet is', () => {
    expect(evaluate(INDEX, { ...within, 'assets/index-C.css': 6_001 }, budget).violations).toEqual([
      'initial CSS (1 stylesheets of index.html): 6001 B > 6000 B',
    ]);
    expect(evaluate(INDEX, { ...within, 'assets/Page-E.css': 2_001 }, budget).violations).toEqual(['lazy CSS assets/Page-E.css: 2001 B > 2000 B']);
  });

  it('only reports the total CSS: it has no limit', () => {
    const { rows, violations } = evaluate(INDEX, { ...within, 'assets/Page-E.css': 1_999, 'assets/Page2-E.css': 1_999 }, budget);
    const total = rows.find((row) => row.name.startsWith('total CSS'));

    expect(violations).toEqual([]);
    expect(total).toMatchObject({ bytes: 5_000 + 1_999 + 1_999, ok: true });
    expect(total.limit).toBeUndefined();
  });

  it('fails when the initial load is over its limit while each part is inside its own', () => {
    const { violations } = evaluate(INDEX, { ...within, 'assets/vendor-B.js': 26_000 }, budget);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatch(/^initial load/);
  });

  it('budgets the fonts of the first paint, and only when there are some', () => {
    expect(evaluate(INDEX, within, budget, { 'assets/a.woff2': 60_000, 'assets/b.woff2': 40_000 }).violations).toEqual([]);
    const over = evaluate(INDEX, within, budget, { 'assets/a.woff2': 60_000, 'assets/b.woff2': 40_001 });
    expect(over.violations).toEqual(['fonts of the first paint of "/" (2 woff2): 100001 B > 100000 B']);
    expect(evaluate(INDEX, within, budget).rows.some((row) => row.name.startsWith('fonts'))).toBe(false);
  });

  it('accepts a value exactly at the limit', () => {
    expect(evaluate(INDEX, { ...within, 'assets/Page-D.js': 8_000 }, budget).violations).toEqual([]);
  });

  it('refuses a build whose entry script is missing', () => {
    expect(() => evaluate(INDEX, { 'assets/other.js': 1 }, budget)).toThrow(/entry script/);
  });
});

describe('routesOf', () => {
  const initial = ['assets/index-A.js', 'assets/vendor-B.js', 'assets/index-C.css'];
  const filesOf = (route) => routesOf(MANIFEST, initial).find((entry) => entry.route === route)?.files.sort();

  it('lists the direct dynamic imports of the entry, with their chunk, static imports and stylesheets', () => {
    expect(routesOf(MANIFEST, initial).map((entry) => entry.route)).toEqual(['src/A.tsx', 'src/B.tsx']);
    expect(filesOf('src/A.tsx')).toEqual(['assets/A-1.css', 'assets/A-1.js', 'assets/deep-T.js', 'assets/shared-S.css', 'assets/shared-S.js']);
  });

  it('follows static imports all the way down, and not the files of the initial load', () => {
    expect(filesOf('src/A.tsx')).not.toContain('assets/index-A.js');
    expect(filesOf('src/A.tsx')).not.toContain('assets/vendor-B.js');
    expect(filesOf('src/A.tsx')).toContain('assets/deep-T.js');
  });

  it('lists a file once for a route that reaches it by two paths', () => {
    const files = routesOf(MANIFEST, initial).find((entry) => entry.route === 'src/B.tsx').files;

    expect(files.filter((file) => file === 'assets/deep-T.js')).toHaveLength(1);
    expect(files.filter((file) => file === 'assets/shared-S.css')).toHaveLength(1);
  });

  it('counts a chunk that two routes import for both of them', () => {
    expect(filesOf('src/A.tsx')).toContain('assets/shared-S.js');
    expect(filesOf('src/B.tsx')).toContain('assets/shared-S.js');
  });

  it('survives a loop of static imports and ignores a dynamic import that is not in the manifest', () => {
    const loop = {
      ...MANIFEST,
      '_deep-T.js': { file: 'assets/deep-T.js', imports: ['_shared-S.js'] },
    };

    expect(routesOf(loop, initial).map((entry) => entry.route)).toEqual(['src/A.tsx', 'src/B.tsx']);
  });

  it('needs an entry chunk', () => {
    expect(() => routesOf({ 'src/A.tsx': { file: 'assets/A-1.js' } }, [])).toThrow(/no entry chunk/);
  });
});

describe('evaluate with the manifest', () => {
  const rowOf = (rows, route) => rows.find((row) => row.name.startsWith(`route ${route} `));
  // Sizes of several chunks add up here, so the tripwire of all the lazy JS is out of the way.
  const wide = { ...budget, lazyTotal: 100_000 };

  it('budgets each route as a whole: its chunk, shared chunks and stylesheets, shared ones once', () => {
    const { rows, violations } = evaluate(INDEX, lazySizes, budget, {}, MANIFEST);

    // A: A-1.js 2000 + A-1.css 700 + shared-S.js 3000 + shared-S.css 1000 + deep-T.js 500
    expect(rowOf(rows, 'src/A.tsx')).toMatchObject({ bytes: 7_200, limit: 12_000, ok: true });
    // B: B-2.js 1500 + the same shared chunk, stylesheet and deep chunk
    expect(rowOf(rows, 'src/B.tsx')).toMatchObject({ bytes: 6_000, ok: true });
    expect(violations).toEqual([]);
  });

  it('fails a route that is over its limit although every file is inside its own', () => {
    const sizes = { ...lazySizes, 'assets/A-1.js': 7_900, 'assets/shared-S.js': 7_900 };

    expect(evaluate(INDEX, sizes, wide, {}, MANIFEST).violations).toEqual(['route src/A.tsx (5 files): 18000 B > 12000 B']);
  });

  it('fails both routes when the chunk they share grows', () => {
    const sizes = { ...lazySizes, 'assets/shared-S.js': 8_000, 'assets/B-2.js': 3_000 };

    expect(evaluate(INDEX, sizes, wide, {}, MANIFEST).violations).toEqual([
      'route src/A.tsx (5 files): 12200 B > 12000 B',
      'route src/B.tsx (4 files): 12500 B > 12000 B',
    ]);
  });

  it('gives a route that imports a chart chunk the allowance of the chart chunk', () => {
    const chart = {
      ...MANIFEST,
      '_vendor-chart-X.js': { file: 'assets/vendor-chart-X.js' },
      'src/A.tsx': { ...MANIFEST['src/A.tsx'], imports: ['index.html', '_shared-S.js', '_vendor-chart-X.js'] },
    };
    const sizes = { ...lazySizes, 'assets/vendor-chart-X.js': 25_000 };
    const { rows, violations } = evaluate(INDEX, sizes, wide, {}, chart);

    expect(rowOf(rows, 'src/A.tsx')).toMatchObject({ bytes: 32_200, limit: 12_000 + 30_000 });
    expect(violations).toEqual([]);
  });

  describe('the chunk the staff screens share (staff-core)', () => {
    const manifest = {
      'index.html': { ...MANIFEST['index.html'], dynamicImports: ['src/pages/StaffUnits.tsx', 'src/pages/HospitalStock.tsx', 'src/pages/DonorHome.tsx'] },
      '_staff-core-K.js': { file: 'assets/staff-core-K.js', imports: ['index.html', '_deep-T.js'], css: ['assets/staff-core-K.css'] },
      '_deep-T.js': { file: 'assets/deep-T.js' },
      'src/pages/StaffUnits.tsx': { file: 'assets/StaffUnits-1.js', imports: ['_staff-core-K.js'] },
      'src/pages/HospitalStock.tsx': { file: 'assets/HospitalStock-2.js', imports: ['_staff-core-K.js'] },
      'src/pages/DonorHome.tsx': { file: 'assets/DonorHome-3.js', imports: ['_staff-core-K.js'] },
    };
    const sizes = {
      ...within,
      'assets/staff-core-K.js': 8_500,
      'assets/staff-core-K.css': 900,
      'assets/deep-T.js': 500,
      'assets/StaffUnits-1.js': 2_000,
      'assets/HospitalStock-2.js': 1_000,
      'assets/DonorHome-3.js': 1_000,
    };

    it('is not counted in a staff route, but its stylesheet and the chunks it imports are', () => {
      const { rows } = evaluate(INDEX, sizes, wide, {}, manifest);

      expect(rowOf(rows, 'src/pages/StaffUnits.tsx').bytes).toBe(2_000 + 900 + 500);
      expect(rowOf(rows, 'src/pages/HospitalStock.tsx').bytes).toBe(1_000 + 900 + 500);
    });

    it('is counted in any other route: a donor must not download staff code unseen', () => {
      const { rows } = evaluate(INDEX, sizes, wide, {}, manifest);

      expect(rowOf(rows, 'src/pages/DonorHome.tsx').bytes).toBe(1_000 + 8_500 + 900 + 500);
    });

    it('has a limit of its own instead of the one of a lazy chunk, and counts in the total', () => {
      const { rows, violations } = evaluate(INDEX, sizes, wide, {}, manifest);

      expect(violations).toEqual([]);
      expect(rows.find((row) => row.name === 'staff core chunk assets/staff-core-K.js')).toMatchObject({ bytes: 8_500, limit: 9_000 });
      expect(rows.find((row) => row.name.startsWith('all lazy JS')).bytes).toBe(3_000 + 8_500 + 500 + 2_000 + 1_000 + 1_000);
      expect(evaluate(INDEX, { ...sizes, 'assets/staff-core-K.js': 9_001 }, { ...wide, route: 50_000 }, {}, manifest).violations).toEqual([
        'staff core chunk assets/staff-core-K.js: 9001 B > 9000 B',
      ]);
    });
  });

  it('does not check routes without a manifest', () => {
    expect(evaluate(INDEX, within, budget).rows.some((row) => row.name.startsWith('route'))).toBe(false);
  });
});

describe('the budget and the measure', () => {
  it('measures gzip bytes, much less than the text for repetitive source', () => {
    const text = Buffer.from('const a = 1;\n'.repeat(1000));
    expect(gzipBytes(text)).toBeLessThan(text.length / 10);
  });

  it('keeps the limits of the plan, by class', () => {
    expect(BUDGET).toEqual({
      entryJs: 130_000,
      initialCss: 7_000,
      initial: 135_000,
      fonts: 182_000,
      lazyChunk: 10_000,
      lazyCssChunk: 2_000,
      route: 20_000,
      chartChunk: 40_000,
      staffCore: 20_000,
      lazyTotal: 160_000,
    });
  });
});

describe('main, on a build folder', () => {
  let dist;
  const write = (path, content) => {
    mkdirSync(join(dist, path, '..'), { recursive: true });
    writeFileSync(join(dist, path), content);
  };
  /** A build the size of its parts: random bytes do not compress, so gzip is about the same as the raw size. */
  const build = ({ entry = 1_000, chunk = 1_000 } = {}) => {
    write('index.html', INDEX);
    write('assets/index-A.js', randomBytes(entry));
    write('assets/vendor-B.js', randomBytes(500));
    write('assets/Page-D.js', randomBytes(chunk));
    write(
      '.vite/manifest.json',
      JSON.stringify({
        'index.html': { file: 'assets/index-A.js', isEntry: true, css: ['assets/index-C.css'], dynamicImports: ['src/Page.tsx'] },
        'src/Page.tsx': { file: 'assets/Page-D.js', isDynamicEntry: true, imports: ['index.html'] },
      }),
    );
    write(
      'assets/index-C.css',
      '@font-face{font-family:X;src:url(/assets/x-latin.woff2);unicode-range:U+??}@font-face{font-family:X;src:url(/assets/x-ext.woff2);unicode-range:U+100-2BA}',
    );
    write('assets/x-latin.woff2', randomBytes(2_000));
    write('assets/x-ext.woff2', randomBytes(9_000));
  };

  beforeEach(() => {
    dist = mkdtempSync(join(tmpdir(), 'yawar-dist-'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    rmSync(dist, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('exits 2 when there is no build (no index.html)', () => {
    mkdirSync(join(dist, 'assets'));

    expect(main(dist)).toBe(2);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('run "npm run build" first'));
  });

  it('exits 2 when the build has no manifest: the routes cannot be budgeted', () => {
    build();
    rmSync(join(dist, '.vite'), { recursive: true });

    expect(main(dist)).toBe(2);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('manifest'));
  });

  it('exits 1 and names the route when a route is over its limit', () => {
    build();

    expect(main(dist, { ...BUDGET, route: 1_000 })).toBe(1);
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/route src\/Page\.tsx \(1 files\): \d+ B > 1000 B/));
  });

  it('exits 2 when the folder has index.html but no assets', () => {
    write('index.html', INDEX);

    expect(main(dist)).toBe(2);
  });

  it('exits 1 and names the chunk when one is over its limit', () => {
    build({ chunk: 10_500 });

    expect(main(dist)).toBe(1);
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/lazy chunk assets\/Page-D\.js: \d+ B > 10000 B/));
  });

  it('exits 1 when the entry is over its limit', () => {
    build({ entry: 131_000 });

    expect(main(dist)).toBe(1);
  });

  it('exits 0 for a build inside the budget, counting only the font of the first paint', () => {
    build();

    expect(main(dist)).toBe(0);
    const lines = vi.mocked(console.log).mock.calls.map(([line]) => line).join('\n');
    expect(lines).toContain('fonts of the first paint of "/" (1 woff2): 2.0 kB of 182.0 kB');
    expect(lines).toContain('Bundle budget respected.');
  });

  it('exits 1 when the font of the first paint is over its limit', () => {
    build();

    expect(main(dist, { ...BUDGET, fonts: 1_000 })).toBe(1);
  });
});
