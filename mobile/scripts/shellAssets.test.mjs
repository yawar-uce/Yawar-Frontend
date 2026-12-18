import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { installShell, SHELL_ENTRY, SHELL_STYLE, shellFiles, withShellEntry } from './shellAssets.mjs';

const shellFolder = path.join(import.meta.dirname, '..', 'shell');
const staticFolder = path.join(import.meta.dirname, '..', 'static');
let folder;
afterEach(async () => {
  if (folder) await rm(folder, { recursive: true, force: true });
  folder = undefined;
});

describe('the shell entry in a page', () => {
  it('is the style and a module script before </head>, added once', () => {
    const html = '<html><head><title>Yawar</title></head><body></body></html>';

    const once = withShellEntry(html);

    expect(once).toContain(`<link rel="stylesheet" href="${SHELL_STYLE}" />\n    <script type="module" src="${SHELL_ENTRY}"></script>\n  </head>`);
    expect(withShellEntry(once)).toBe(once);
  });

  it('does not repeat the style a page has already', () => {
    const html = `<html><head><link rel="stylesheet" href="${SHELL_STYLE}" /></head><body></body></html>`;

    const result = withShellEntry(html);

    expect(result.split(SHELL_STYLE)).toHaveLength(2);
    expect(result).toContain(SHELL_ENTRY);
  });

  it('is refused for a page without a head', () => {
    expect(() => withShellEntry('<html><body></body></html>')).toThrow('no </head>');
  });
});

describe('the shell folder', () => {
  it('ships its scripts and styles and leaves the tests out', async () => {
    const files = await shellFiles(shellFolder);

    expect(files).toEqual(expect.arrayContaining(['shell.js', 'appTheme.js', 'backButton.js', 'offlineOverlay.js', 'errorPage.js', 'offline.css']));
    expect(files.filter((name) => name.endsWith('.test.js'))).toEqual([]);
  });

  it('is copied under _shell and the app page and the error page point at it', async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'yawar-shell-'));
    await writeFile(path.join(folder, 'index.html'), '<html><head></head><body></body></html>');
    await writeFile(path.join(folder, 'error.html'), await readFile(path.join(staticFolder, 'error.html'), 'utf8'));

    const copied = await installShell({ shell: shellFolder, outDir: folder });

    expect(await readdir(path.join(folder, '_shell'))).toEqual(copied);
    for (const page of ['index.html', 'error.html']) {
      const html = await readFile(path.join(folder, page), 'utf8');
      expect(html, page).toContain(SHELL_ENTRY);
      expect(html.split(SHELL_STYLE), page).toHaveLength(2);
    }
  });
});
