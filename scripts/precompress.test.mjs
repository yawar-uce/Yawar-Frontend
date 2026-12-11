import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { precompress } from './precompress.mjs';

const script = join(import.meta.dirname, 'precompress.mjs');
const text = 'const value = "yawar";\n'.repeat(500);

let dist;
beforeEach(() => {
  dist = mkdtempSync(join(tmpdir(), 'yawar-precompress-'));
  mkdirSync(join(dist, 'assets'));
});
afterEach(() => rmSync(dist, { recursive: true, force: true }));

describe('precompress', () => {
  it('writes a .gz that decompresses to the original next to each text file, in any folder', () => {
    writeFileSync(join(dist, 'index.html'), `<html>${text}</html>`);
    writeFileSync(join(dist, 'assets', 'index-A.js'), text);
    writeFileSync(join(dist, 'assets', 'index-B.css'), text);
    const written = precompress(dist);
    expect(written.map((item) => item.path.slice(dist.length)).sort()).toEqual(['/assets/index-A.js', '/assets/index-B.css', '/index.html']);
    expect(gunzipSync(readFileSync(join(dist, 'assets', 'index-A.js.gz'))).toString()).toBe(text);
    expect(written.every((item) => item.to < item.from)).toBe(true);
  });

  it('leaves alone fonts, files that are too small and files that do not shrink', () => {
    writeFileSync(join(dist, 'assets', 'font.woff2'), text);
    writeFileSync(join(dist, 'assets', 'tiny.js'), 'a'.repeat(100));
    writeFileSync(join(dist, 'assets', 'random.js'), randomBytes(5000));
    expect(precompress(dist)).toEqual([]);
    for (const name of ['font.woff2', 'tiny.js', 'random.js']) expect(existsSync(join(dist, 'assets', `${name}.gz`))).toBe(false);
  });

  it('writes the same bytes every time, so an image build is reproducible', () => {
    writeFileSync(join(dist, 'assets', 'index-A.js'), text);
    precompress(dist);
    const first = readFileSync(join(dist, 'assets', 'index-A.js.gz'));
    precompress(dist);
    expect(readFileSync(join(dist, 'assets', 'index-A.js.gz')).equals(first)).toBe(true);
  });
});

describe('precompress.mjs as a command', () => {
  const run = (...args) => spawnSync('node', [script, ...args], { encoding: 'utf8' });

  it('exits 0 and lists what it wrote', () => {
    writeFileSync(join(dist, 'assets', 'index-A.js'), text);
    const result = run(dist);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('index-A.js');
  });

  it('exits 1 when there is nothing to compress: the folder is not a build', () => {
    const result = run(dist);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('nothing to compress');
  });
});
