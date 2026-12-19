# Yawar desktop

A minimal Electron wrapper over the web build (YAW-220): same screens, same API Gateway, same sign-in.

## How it works
- `src/main.js` serves the build on `http://localhost:5180` (loopback only) and shows it in one window.
- Sign-in is Authorization Code + PKCE with its own public Keycloak client, `yawar-desktop`
  (Yawar-Backend, `deploy/keycloak`). Tokens stay in memory, as on the web.
- The window shows only the app, Keycloak and Google's sign-in page; other web links open in the system
  browser.
- The menu (in Spanish, see below) has "Volver al inicio" (Ctrl+Shift+H) to leave a sign-in page, and a page that
  fails to load offers the same.
- The API Gateway must allow the origin `http://localhost:5180` in its CORS configuration (the local
  defaults do).

## The window
- **Size.** It opens at 1100 x 800 (smaller if the screen is) and never gets smaller than 360 x 600, the narrowest layout
  of the web app. The sizes are those of the content, so the minimum is the page's, not the frame's. On a display whose
  work area is shorter than 600 px (a small or scaled one) the minimum height is that work area: the window never opens
  taller than the screen. Zoom in is `Ctrl+Plus` and also `Ctrl+=` (a hidden twin of the menu item).
- **Remembered between runs.** Position, size and whether it was maximised are written to `window-state.json` in the
  user data folder of the app (on Windows `%APPDATA%\Yawar`), a few hundred milliseconds after the last move or resize and
  when the window closes. The file holds those five values and nothing else (no account, address or page); a damaged
  file, or one with anything unexpected, is ignored. Before a saved position is used it is checked against the displays
  that exist now: a window whose title bar no display shows (a monitor unplugged, a resolution change) opens centred on
  the main screen, at its size shrunk to fit. A window closed while maximised comes back maximised and restores to the
  size it had. Logic and tests: `src/windowState.js`.
- **No white flash.** The window is created hidden, painted with the page's own background (`--bg` of the light or
  dark theme, following the system; a test keeps it equal to `web/src/tokens.css`) and shown when its first page has
  painted (`src/showWindow.js`).
- **Developer tools** exist only in a run from the sources (`npm start`): a packaged app has no menu entry and no F12.

## Loading screen
Until the app has rendered, the window shows the isotype and «Cargando…» on the app's background, light or dark as the
system. It is part of the page itself, inside the empty `<div id="root">` of `index.html`, so it is painted with the first
frame (before any script) and React replaces it when the app mounts. `scripts/build.mjs` adds it to the **desktop build
only**, with a Vite plugin (`src/splash.js`); the web and mobile builds keep their `index.html`. It is self-contained: no
image, font, script or address, so it appears with no network. The build fails if `web/index.html` stops having an empty
root. It follows the system theme (the theme chosen inside the app applies once the app is up).

## Offline screen
The web app itself is local (the loopback server), so what can fail to load is what lives elsewhere: the Keycloak sign-in
and Google's page. When such a navigation fails because of the network, the window shows an offline screen of the shell
(`shell/offline.html`, served under `/_shell/` by the same loopback server) instead of an error box:

- **«No hay conexión»** when the computer is offline (the system says so, or Chromium reports a disconnection);
  **«El servicio no responde»** when the computer seems online but the server does not answer (refused, reset, timed out,
  name not found). Any other failure (a certificate, a blocked page) keeps the error box with «Volver al inicio».
- **«Reintentar»** goes back to the page that failed when it is a page of the app itself, and **restarts the sign-in at the
  home page** when it is on another origin (Keycloak, Google): that address may carry a one-time `session_code`, and a POST
  would be replayed as a GET. The main process keeps the address and forgets it once it has been used; the screen only asks
  the loopback server for `/_shell/retry`, which redirects (a web address of the app's origin only; anything else goes
  home). No address travels in the URL of the screen, so a crafted link to it cannot make it redirect anywhere.
  While the computer is still offline the button does not navigate: the status says «Sigue sin conexión…».
- It tries again **once, by itself, when the system reports that the network is back** (the `online` event), and shows what it
  is doing in a status region. It never polls: no timers, no requests while it waits.
- The heading takes the focus on arrival, the button is the next stop of Tab and works with Enter and Space; text and
  button have 4.5:1 contrast or better and the focus ring 3:1 or better, light and dark (WCAG 2.2 AA, checked by tests).
- Mid-session failures of the API stay the business of the web app, which has its own error and retry states; a failed
  *navigation* is the shell's.

Security: the screen is a static page with a strict Content-Security-Policy (own scripts and styles only, no inline code, no
connections, no framing, no forms), and the window keeps `contextIsolation`, `sandbox`, no `nodeIntegration` and the
navigation guard. There is **no preload and no IPC**: pages get no bridge to the main process at all.

## Menu and shortcuts
In Spanish, with the standard shortcuts (Ctrl on Windows and Linux, Cmd on macOS):

| Menu | Entries |
|---|---|
| Archivo | Volver al inicio (Ctrl+Shift+H), Salir (Ctrl+Q) |
| Editar | Deshacer (Ctrl+Z), Rehacer (Ctrl+Y), Cortar (Ctrl+X), Copiar (Ctrl+C), Pegar (Ctrl+V), Seleccionar todo (Ctrl+A) |
| Ver | Recargar (Ctrl+R), Tamaño real (Ctrl+0), Acercar (Ctrl+Plus), Alejar (Ctrl+-), Pantalla completa (F11) |
| Ayuda | Acerca de Yawar (the version of `package.json`) |

There is no entry that opens a project page: the app only opens web links the navigation policy allows (`src/navigation.js`),
and no address of the project is on that list. Add it there first if one is wanted.

## Run it
From the repository root, with the local stack of Yawar-Backend running
(`make up PROFILE=platform` and `make keycloak-import`):
```bash
npm ci
npm run build --workspace @yawar/desktop   # web build for the desktop client, in desktop/dist
npm start --workspace @yawar/desktop
```

## Windows build
CI uploads a portable `.exe` ([README, "Apps from CI"](../README.md#apps-from-ci-windows-exe-and-android-apk)):
download it and open it, nothing to install. To build it yourself:
```bash
npm run dist:win:installer --workspace @yawar/desktop  # on Windows: dist/release/Yawar-Setup-<version>-x64.exe
npm run dist:win:portable --workspace @yawar/desktop   # on Windows: dist/release/Yawar-<version>-portable-x64.exe
npm run dist:win:zip --workspace @yawar/desktop        # also on Linux, no Wine: a zip with Yawar.exe inside
npm run dist:win --workspace @yawar/desktop            # installer and zip
```
The Keycloak and API addresses are fixed at build time. For a deployed environment set `PUBLIC_URL` and
`YAWAR_ENV`, and `EDGE_API_URL` [while its edge is on](../README.md#the-api-address-and-the-edge-yaw-292); for anything else, the `VITE_*` variables of `web/.env.example` (the client id is always
`yawar-desktop`). Without them the app uses the local stack. The API Gateway of the environment must allow the
origin `http://localhost:5180` (the chart of Yawar-Backend does).

### The installer (NSIS)
- An assisted installer in Spanish, for the current user by default (no administrator rights; the wizard also
  offers "all users"), with a choice of folder and **no licence page**. It creates the Start menu and desktop
  shortcuts «Yawar», an uninstall entry «Yawar» (Windows settings, "Aplicaciones") and an uninstaller. Uninstalling
  also deletes the app data folder (`deleteAppDataOnUninstall: true`): privacy comes first, so cookies and
  session data do not survive an uninstall.
- The icon of the installer, the uninstaller, the shortcuts and `Yawar.exe` is `build/icon.ico` (made by
  `scripts/build-icons.mjs`, see [ASSETS.md](../ASSETS.md#app-icons)).
- **Name, description, publisher and version** are the `productName`, `description`, `author` and `version` of
  `package.json`; the copyright and the `appId` (`ec.yawar.desktop`, also the Windows app id of the process) are in
  `electron-builder.yml`. They end up in the "Details" tab of `Yawar.exe` (product name, company, copyright, file
  and product version) and in Windows' list of programs.
- **The version is written once: `version` in `desktop/package.json`.** The file names of the installer, the zip and the
  portable exe, `app.getVersion()` and the "Acerca de Yawar" dialog all read it; `electron-builder.yml` never repeats
  it (a test checks this). A release changes that one line.
- Nothing is signed yet (`signExecutable: false`): SmartScreen warns on first run. The executable's icon and file
  properties are written by electron-builder (resedit, plain JavaScript), so they do not need a certificate or Wine.
- The NSIS target needs a Windows machine (on Linux electron-builder runs the installer under Wine to produce the
  uninstaller). Build the installer on Windows; on Linux use `dist:win:zip` to check the configuration.

## Test
`npm test` (repository root) covers the local server and the navigation rules. The sign-in test needs the
local stack:
```bash
npm run build --workspace @yawar/desktop
npm run e2e --workspace @yawar/desktop
```
Set `DESKTOP_APP_PATH` to a packaged `Yawar.exe` to test the Windows build instead of the sources.
Each run leaves a fictional `e2e.desktop.*@example.test` account in the local realm.

The scenarios with Keycloak and the API simulated need no stack (`e2e-mock/`: sign-in, profile, and booking, rescheduling and
cancelling an appointment against the stateful simulation of `web/e2e-mock/appointmentsBackend.ts`). Electron needs a
display on Linux: `xvfb-run -a npm run e2e:mock --workspace @yawar/desktop`, or inside the Playwright image with `Xvfb`
started and `DISPLAY` set. Build first.

## Icons
`build/icon.ico` (16 to 256 px) and `build/icon.png` (512 px) are generated from `web/public/icon-maskable.svg` by
`node scripts/build-icons.mjs` ([ASSETS.md](../ASSETS.md#app-icons)); commit the files again after changing the source.

## Known limits
- Google sign-in is not verified: Google may refuse to sign in inside an embedded window. Email and
  password work.
- The email verification link opens in the system browser: verify there, then sign in inside the app.
- The Windows builds are not signed (SmartScreen warns on first run).
- The portable `.exe` unpacks itself on every start, so it opens more slowly than the unzipped app.
- No macOS or Linux packages yet.

### Known dev-dependency advisories
The advisories of `npm audit` (cross-spawn, tar, glob, minimatch and what depends on them) come in through the build and lint
tooling (electron-builder, `@capacitor/cli`, eslint). They are dev-only: nothing of them ships in the app, and
`npm audit --omit=dev` reports 0 before and after.

`npm audit fix` (no `--force`, no `overrides`; YAW-259) went from **13 vulnerabilities (1 critical, 1 high, 11 moderate)** to
**12 (0 critical, 1 high, 11 moderate)**: `cross-spawn` 7.0.6 to 7.1.2 (the critical one) and `minimatch` 11.0.9 to 11.0.12,
only in `package-lock.json`. What is left:
- `tar` (high): `@capacitor/cli` and electron-builder's `app-builder-lib` ask for `tar` 7, and the fix is in `tar` 8, a major
  that npm will not choose by itself. It is used when the tools unpack archives (the Capacitor CLI, the packaging), never on the
  data of a donor. It goes away when those tools move to `tar` 8.
- The moderate `glob`/`minimatch`/`rimraf`/`temp`/`@electron/*` group, all behind `electron-builder` 26: the fix npm offers is
  `electron-builder` 24, a downgrade (`--force`), which is not taken.
