#!/usr/bin/env node
// Writes a .gz next to every compressible file of the web build, for `gzip_static` of web/nginx.conf (YAW-247). nginx then
// sends the file as it is instead of compressing it on every request: at level 9 it saves 0.8 % over the level 5 of the
// on-the-fly gzip and, above all, the CPU (about 4 ms for the entry script on every request; see docs/performance.md).
// Run in web/Dockerfile after the build; the files of web/dist are not touched.
//
// Usage: node scripts/precompress.mjs [dist-folder]      (default web/dist)
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

/** What is worth compressing: text. Fonts (woff2) and images are already compressed. */
export const COMPRESSIBLE = /\.(js|css|html|svg|json|xml|txt)$/;
/** Under this size the gain is nothing (the same minimum as `gzip_min_length` in web/nginx.conf). */
export const MIN_BYTES = 1024;

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else yield path;
  }
}

/** Compresses the files of `dir` (gzip level 9, no timestamp so the output is reproducible). Returns what it wrote. */
export function precompress(dir) {
  const written = [];
  for (const path of files(dir)) {
    if (!COMPRESSIBLE.test(path) || statSync(path).size < MIN_BYTES) continue;
    const original = readFileSync(path);
    const compressed = gzipSync(original, { level: 9 });
    // A file that does not shrink would be served bigger than the original.
    if (compressed.length >= original.length) continue;
    writeFileSync(`${path}.gz`, compressed);
    written.push({ path, from: original.length, to: compressed.length });
  }
  return written;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2] ?? 'web/dist';
  try {
    const written = precompress(dir);
    if (written.length === 0) throw new Error(`nothing to compress in ${dir}: is it the build?`);
    for (const { path, from, to } of written) console.log(`${path}: ${from} -> ${to} bytes`);
  } catch (error) {
    console.error(`precompress: ${error.message}`);
    process.exit(1);
  }
}
