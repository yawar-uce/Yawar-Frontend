/// <reference types="node" />
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ICONS_IN_USE } from './iconsInUse';

// Reads the real sources at test time; vitest runs from the repo root (or from web/).
const srcDir = [`${process.cwd()}/web/src`, `${process.cwd()}/src`].find((p) => existsSync(p));
if (!srcDir) throw new Error('web/src not found');

/** Application sources: .ts and .tsx without tests and without the list itself (it imports every icon by design). */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sources(path);
    const isSource = /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name);
    return isSource && entry.name !== 'iconsInUse.ts' ? [path] : [];
  });
}

// Comments are dropped: documentation may quote an import line as an example.
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const files = sources(srcDir).map((path) => ({ path, text: withoutComments(readFileSync(path, 'utf8')) }));

/** Value names imported from 'lucide-react' (type imports such as LucideIcon are not icons). */
function importedIcons(text: string): string[] {
  return [...text.matchAll(/import\s*\{([^}]*)\}\s*from\s*'lucide-react'/g)].flatMap((match) =>
    match[1]
      .split(',')
      .map((specifier) => specifier.trim())
      .filter((specifier) => specifier !== '' && !specifier.startsWith('type '))
      .map((specifier) => specifier.split(/\s+as\s+/)[0]),
  );
}

describe('ICONS_IN_USE', () => {
  const imported = new Set(files.flatMap(({ text }) => importedIcons(text)));
  const listed = ICONS_IN_USE.map(({ name }) => name);

  it('has no duplicate names and a component for each', () => {
    expect(new Set(listed).size).toBe(listed.length);
    for (const { icon } of ICONS_IN_USE) expect(icon).toBeTruthy();
  });

  it('lists every icon the source imports from lucide-react', () => {
    expect([...imported].filter((name) => !listed.includes(name)).sort()).toEqual([]);
  });

  it('lists only icons the source imports from lucide-react', () => {
    expect(listed.filter((name) => !imported.has(name)).sort()).toEqual([]);
  });

  it('finds the imports it is meant to check', () => {
    expect(imported.size).toBeGreaterThan(0);
  });

  it('never imports the whole library or a subpath of it', () => {
    const offenders = files
      .filter(
        ({ text }) =>
          /from\s*'lucide-react[^']+'/.test(text) ||
          /import\s+(?:\*\s+as\s+\w+|(?!type\s)\w+)\s*(?:,[^;]*)?from\s*'lucide-react'/.test(text),
      )
      .map(({ path }) => path);
    expect(offenders).toEqual([]);
  });
});
