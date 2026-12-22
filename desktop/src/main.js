// Electron main process: serves the web build on a fixed loopback port and shows it in one window.
// The app itself (screens, sign-in, API calls) is the web build; nothing is duplicated here.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, Menu, nativeTheme, net, screen, session, shell } from 'electron';
import { aboutDetails, APP_ID, APP_NAME, backgroundFor } from './appInfo.js';
import { createMenuTemplate } from './menu.js';
import { createNavigationPolicy } from './navigation.js';
import { ABORTED, classifyFailure, isShellAddress, offlineUrl } from './offline.js';
import { startServer } from './server.js';
import { showWhenReady } from './showWindow.js';
import { loadWindowState, STATE_FILE, trackWindowState, windowGeometry } from './windowState.js';

/** Registered in the Keycloak client `yawar-desktop`; changing it requires changing the realm. */
const PORT = 5180;
const ORIGIN = `http://localhost:${PORT}`;
const dist = path.join(import.meta.dirname, '..', 'dist');
/** The static pages of the shell (the offline screen), served by the loopback server under /_shell/. */
const shellDir = path.join(import.meta.dirname, '..', 'shell');
/**
 * The page that failed to load; the "Reintentar" of the offline screen goes back to it when it is a page of the app itself,
 * once (server.js, /_shell/retry). A page of another origin (the sign-in) is not replayed: the retry restarts at the home page.
 */
let failedUrl;

function guard(contents, policy) {
  const openOutside = (url) => {
    if (!policy.isWebLink(url)) return;
    // No browser registered, or the system refused: the app keeps running and the failure stays in the log.
    shell.openExternal(url).catch((error) => console.warn('Could not open the link in the browser', error));
  };
  const keepInside = (details) => {
    if (!details.isMainFrame || policy.staysInWindow(details.url)) return;
    details.preventDefault();
    openOutside(details.url);
  };
  contents.on('will-navigate', keepInside);
  contents.on('will-redirect', keepInside);
  contents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: 'deny' };
  });
}

const currentWindow = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];

function goHome(window) {
  window?.loadURL(`${ORIGIN}/`);
}

/** Spanish menu (see menu.js); "Volver al inicio" is the way back from a sign-in page. */
function createMenu() {
  return Menu.buildFromTemplate(
    createMenuTemplate({
      isPackaged: app.isPackaged,
      goHome: () => goHome(currentWindow()),
      showAbout: () => {
        const window = currentWindow();
        const details = aboutDetails(app.getVersion());
        return window ? dialog.showMessageBox(window, details) : dialog.showMessageBox(details);
      },
    }),
  );
}

/**
 * A page that cannot load. When the cause is the network (no connection, or Keycloak not answering) the window shows the
 * offline screen of the shell, which retries when the user asks and when the system says the network is back. Any other
 * failure (a certificate, a blocked page) keeps an error box with the way back to the app.
 */
function offerWayBack(window) {
  window.webContents.on('did-fail-load', async (_event, code, _description, url, isMainFrame) => {
    if (!isMainFrame || code === ABORTED || isShellAddress(ORIGIN, url)) return;
    const kind = classifyFailure(code, net.isOnline());
    if (kind) {
      failedUrl = url;
      window.loadURL(offlineUrl(ORIGIN, kind));
      return;
    }
    await dialog.showMessageBox(window, {
      type: 'error',
      title: 'Yawar',
      message: 'No se pudo abrir la página. Revisa tu conexión e inténtalo de nuevo.',
      buttons: ['Volver al inicio'],
    });
    goHome(window);
  });
}

function createWindow(policy) {
  const stateFile = path.join(app.getPath('userData'), STATE_FILE);
  const saved = loadWindowState(stateFile);
  const window = new BrowserWindow({
    // Saved geometry, checked against the displays that exist now (windowState.js); the size is that of the content.
    ...windowGeometry(saved, screen.getAllDisplays(), screen.getPrimaryDisplay()),
    useContentSize: true,
    title: APP_NAME,
    icon: path.join(import.meta.dirname, '..', 'build', 'icon.png'),
    // Hidden until the first paint, with the colour of the page behind it: no white flash.
    show: false,
    backgroundColor: backgroundFor(nativeTheme.shouldUseDarkColors),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Chromium's spellchecker downloads dictionaries from a Google server on some systems.
      spellcheck: false,
      // The developer tools only in a run from the sources.
      devTools: !app.isPackaged,
    },
  });
  trackWindowState(window, stateFile, { initial: saved ?? undefined });
  showWhenReady(window, saved?.maximized === true);
  guard(window.webContents, policy);
  offerWayBack(window);
  goHome(window);
}

async function start() {
  // Windows groups the taskbar button and finds the shortcut icon by this id: it is the appId of the installer.
  app.setAppUserModelId(APP_ID);
  await app.whenReady();
  // Written by scripts/build.mjs with the same Keycloak URL compiled into the web build.
  const { keycloakUrl } = JSON.parse(readFileSync(path.join(dist, 'config.json'), 'utf8'));
  const policy = createNavigationPolicy(ORIGIN, keycloakUrl);

  // The app needs no device permissions (camera, location, notifications...).
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, allow) =>
    allow(false),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.setSpellCheckerEnabled(false);
  Menu.setApplicationMenu(createMenu());

  await startServer(path.join(dist, 'web'), PORT, undefined, {
    root: shellDir,
    retryTarget: () => failedUrl,
    clearRetryTarget: () => {
      failedUrl = undefined;
    },
  });
  createWindow(policy);

  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows();
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(policy);
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

if (app.requestSingleInstanceLock()) {
  start().catch((error) => {
    // EACCES: Windows reserved the port (for example for Hyper-V).
    const message =
      error.code === 'EADDRINUSE' || error.code === 'EACCES'
        ? `Yawar no puede usar el puerto ${PORT}. Cierra el programa que lo ocupa o reinicia el equipo.`
        : 'Yawar no pudo iniciarse. Vuelve a instalar la aplicación.';
    console.error(error);
    dialog.showErrorBox('Yawar', message);
    app.exit(1);
  });
} else {
  app.quit();
}
