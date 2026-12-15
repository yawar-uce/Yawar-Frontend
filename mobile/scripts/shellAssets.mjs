// Puts the shell of the app (mobile/shell) into the web bundle that Capacitor copies to the APK (YAW-251).
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Where the shell is served from, inside the bundle. */
export const SHELL_DIRECTORY = '_shell';
export const SHELL_ENTRY = `/${SHELL_DIRECTORY}/shell.js`;
export const SHELL_STYLE = `/${SHELL_DIRECTORY}/offline.css`;
/** The pages of the bundle that run the shell: the app and the page Capacitor shows when a page cannot be loaded. */
export const SHELL_PAGES = ['index.html', 'error.html'];
const SHIPPED = /\.(js|css)$/;
const TEST = /\.test\.js$/;

/**
 * A page with the style of the offline screen and the shell script before `</head>` (a module script: it runs after the page
 * is parsed, once). Each is added only if the page does not have it already.
 */
export function withShellEntry(html) {
  if (!html.includes('</head>')) throw new Error('The page has no </head> to put the shell script before.');
  const tags = [];
  if (!html.includes(SHELL_STYLE)) tags.push(`<link rel="stylesheet" href="${SHELL_STYLE}" />`);
  if (!html.includes(SHELL_ENTRY)) tags.push(`<script type="module" src="${SHELL_ENTRY}"></script>`);
  return tags.length === 0 ? html : html.replace('</head>', `${tags.map((tag) => `    ${tag}\n`).join('')}  </head>`);
}

/** The files of the shell folder that go into the app: scripts and styles, not the tests. */
export async function shellFiles(shell) {
  return (await readdir(shell)).filter((name) => SHIPPED.test(name) && !TEST.test(name)).sort((a, b) => a.localeCompare(b));
}

/** Copies the shell to `<outDir>/_shell` and adds its script and style to the pages of the bundle. Returns the files copied. */
export async function installShell({ shell, outDir }) {
  const files = await shellFiles(shell);
  await mkdir(path.join(outDir, SHELL_DIRECTORY), { recursive: true });
  for (const name of files) await cp(path.join(shell, name), path.join(outDir, SHELL_DIRECTORY, name));
  for (const name of SHELL_PAGES) {
    const page = path.join(outDir, name);
    await writeFile(page, withShellEntry(await readFile(page, 'utf8')));
  }
  return files;
}
