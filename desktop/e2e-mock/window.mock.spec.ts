import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron, expect, type ElectronApplication } from '@playwright/test';
import { test } from '../../web/e2e-mock/fixtures';

// The window of the desktop app (YAW-250): its size, where it is remembered, the menu in Spanish. No backend is needed:
// these scenarios look at the Electron window, not at the screens of the web app.
const STATE_FILE = 'window-state.json';
const MIN = [360, 600];
const version = (JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;

let userData: string;
const running: ElectronApplication[] = [];

test.beforeEach(async () => {
  userData = await mkdtemp(path.join(tmpdir(), 'yawar-e2e-window-'));
});

test.afterEach(async () => {
  for (const app of running.splice(0)) await app.close().catch(() => undefined);
  await rm(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

async function launch(): Promise<ElectronApplication> {
  const args = [`--user-data-dir=${userData}`];
  // The sandbox helper of the npm download is not set up on Linux runners.
  if (process.platform === 'linux') args.push('--no-sandbox');
  const app = await _electron.launch({ args: [...args, '.'] });
  running.push(app);
  await app.firstWindow();
  // The window is shown when its first page is painted.
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible())).toBe(true);
  return app;
}

async function close(app: ElectronApplication) {
  await app.close();
  running.splice(running.indexOf(app), 1);
}

const geometry = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    return {
      size: window.getContentSize(),
      position: window.getPosition(),
      minimum: window.getMinimumSize(),
      maximized: window.isMaximized(),
    };
  });

const savedState = async () => JSON.parse(await readFile(path.join(userData, STATE_FILE), 'utf8')) as Record<string, unknown>;

test('the window opens at a sensible size, painted with the colour of the page, and never gets smaller than a phone', async () => {
  const app = await launch();

  const { size, minimum } = await geometry(app);
  expect(size).toEqual([1100, 800]);
  // The minimum is for the content (the page), so the window with its frame is a little larger.
  expect(minimum[0]).toBeGreaterThanOrEqual(MIN[0]);
  expect(minimum[1]).toBeGreaterThanOrEqual(MIN[1]);

  // Asking for a tiny window gets the minimum.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(120, 90));
  await expect.poll(async () => (await geometry(app)).size).toEqual(MIN);

  // The colour behind the first page is the page's own, light or dark with the system: no white flash.
  const { background, dark } = await app.evaluate(({ BrowserWindow, nativeTheme }) => ({
    background: BrowserWindow.getAllWindows()[0].getBackgroundColor(),
    dark: nativeTheme.shouldUseDarkColors,
  }));
  expect(background.toLowerCase()).toBe(dark ? '#14101c' : '#f1f2ee');
});

test('size and position are remembered between runs, in a file with nothing but the geometry', async () => {
  const first = await launch();
  await first.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.setPosition(60, 70);
    window.setContentSize(820, 640);
  });
  await expect.poll(() => savedState().catch(() => undefined)).toEqual({ x: 60, y: 70, width: 820, height: 640, maximized: false });
  await close(first);

  const second = await launch();

  const { size, position } = await geometry(second);
  expect(size).toEqual([820, 640]);
  expect(position).toEqual([60, 70]);
  expect(Object.keys(await savedState()).sort()).toEqual(['height', 'maximized', 'width', 'x', 'y']);
});

test('a window saved where no screen shows it comes back on the screen, at its size', async () => {
  await writeFile(path.join(userData, STATE_FILE), JSON.stringify({ x: 99_000, y: 99_000, width: 900, height: 700, maximized: false }));

  const app = await launch();

  const { size, position } = await geometry(app);
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea);
  expect(size).toEqual([900, 700]);
  expect(position[0]).toBeGreaterThanOrEqual(area.x);
  expect(position[1]).toBeGreaterThanOrEqual(area.y);
  expect(position[0]).toBeLessThan(area.x + area.width);
  expect(position[1]).toBeLessThan(area.y + area.height);
});

test('a damaged state file is ignored: the window opens at the default size', async () => {
  await writeFile(path.join(userData, STATE_FILE), '{"width": "wide", nope');

  const app = await launch();

  expect((await geometry(app)).size).toEqual([1100, 800]);
});

// The maximised state is covered by the unit tests (windowState.test.js, showWindow.test.js): the virtual display of the
// CI has no window manager, so a window cannot be maximised there and this scenario cannot run end to end.

test('the menu is in Spanish: Archivo, Editar, Ver and Ayuda, with the standard entries', async () => {
  const app = await launch();

  const menu = await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.items.map((top) => ({ label: top.label, items: top.submenu?.items.filter((item) => item.type !== 'separator').map((item) => item.label) })),
  );

  expect(menu?.slice(0, 4)).toEqual([
    { label: 'Archivo', items: ['Volver al inicio', 'Salir'] },
    { label: 'Editar', items: ['Deshacer', 'Rehacer', 'Cortar', 'Copiar', 'Pegar', 'Seleccionar todo'] },
    { label: 'Ver', items: expect.arrayContaining(['Recargar', 'Tamaño real', 'Acercar', 'Alejar', 'Pantalla completa']) },
    { label: 'Ayuda', items: ['Acerca de Yawar'] },
  ]);
});

test('Acerca de Yawar shows the version of package.json', async () => {
  const app = await launch();

  const shown = await app.evaluate(async ({ dialog, Menu }) => {
    let options: { title?: string; detail?: string } | undefined;
    dialog.showMessageBox = (async (...args: unknown[]) => {
      options = args.at(-1) as typeof options;
      return { response: 0, checkboxChecked: false };
    }) as typeof dialog.showMessageBox;
    Menu.getApplicationMenu()?.getMenuItemById('about')?.click();
    return options;
  });

  expect(shown?.title).toBe('Acerca de Yawar');
  expect(shown?.detail).toContain(`Versión ${version}`);
  expect(await app.evaluate(({ app: electron }) => electron.getVersion())).toBe(version);
});
