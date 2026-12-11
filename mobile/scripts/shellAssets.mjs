// Puts the shell of the app (mobile/shell) into the web bundle that Capacitor copies to the APK (YAW-251).
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Where the shell is served from, inside the bundle. */
export const SHELL_DIRECTORY = '_shell';
export const SHELL_ENTRY = `/${SHELL_DIRECTORY}/shell.js`;
const SHIPPED = /\.(js|css)$/;
const TEST = /\.test\.js$/;

/** index.html with the shell entry before `</head>` (a module script: it runs after the page is parsed, once). */
export function withShellEntry(html) {
  if (html.includes(SHELL_ENTRY)) return html;
  if (!html.includes('</head>')) throw new Error('index.html has no </head> to put the shell script before.');
  return html.replace('</head>', `    <script type="module" src="${SHELL_ENTRY}"></script>\n  </head>`);
}

/** The files of the shell folder that go into the app: scripts and styles, not the tests. */
export async function shellFiles(shell) {
  return (await readdir(shell)).filter((name) => SHIPPED.test(name) && !TEST.test(name)).sort();
}

/** Copies the shell to `<outDir>/_shell` and adds its script to `<outDir>/index.html`. Returns the files copied. */
export async function installShell({ shell, outDir }) {
  const files = await shellFiles(shell);
  await mkdir(path.join(outDir, SHELL_DIRECTORY), { recursive: true });
  for (const name of files) await cp(path.join(shell, name), path.join(outDir, SHELL_DIRECTORY, name));
  const page = path.join(outDir, 'index.html');
  await writeFile(page, withShellEntry(await readFile(page, 'utf8')));
  return files;
}
