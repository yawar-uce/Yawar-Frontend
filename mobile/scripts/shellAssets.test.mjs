import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { installShell, SHELL_ENTRY, shellFiles, withShellEntry } from './shellAssets.mjs';

const shellFolder = path.join(import.meta.dirname, '..', 'shell');
let folder;
afterEach(async () => {
  if (folder) await rm(folder, { recursive: true, force: true });
  folder = undefined;
});

describe('the shell entry in index.html', () => {
  it('is a module script before </head>, added once', () => {
    const html = '<html><head><title>Yawar</title></head><body></body></html>';

    const once = withShellEntry(html);

    expect(once).toContain(`<script type="module" src="${SHELL_ENTRY}"></script>\n  </head>`);
    expect(withShellEntry(once)).toBe(once);
  });

  it('is refused for a page without a head', () => {
    expect(() => withShellEntry('<html><body></body></html>')).toThrow('no </head>');
  });
});

describe('the shell folder', () => {
  it('ships its scripts and styles and leaves the tests out', async () => {
    const files = await shellFiles(shellFolder);

    expect(files).toContain('shell.js');
    expect(files).toContain('appTheme.js');
    expect(files.filter((name) => name.endsWith('.test.js'))).toEqual([]);
  });

  it('is copied under _shell and the page of the bundle points at it', async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'yawar-shell-'));
    await writeFile(path.join(folder, 'index.html'), '<html><head></head><body></body></html>');

    const copied = await installShell({ shell: shellFolder, outDir: folder });

    expect(await readdir(path.join(folder, '_shell'))).toEqual(copied);
    expect(await readFile(path.join(folder, 'index.html'), 'utf8')).toContain(SHELL_ENTRY);
  });
});
