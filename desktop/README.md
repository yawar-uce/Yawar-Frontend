# Yawar desktop

A minimal Electron wrapper over the web build (YAW-220): same screens, same API Gateway, same sign-in.

## How it works
- `src/main.js` serves the build on `http://localhost:5180` (loopback only) and shows it in one window.
- Sign-in is Authorization Code + PKCE with its own public Keycloak client, `yawar-desktop`
  (Yawar-Backend, `deploy/keycloak`). Tokens stay in memory, as on the web.
- The window shows only the app, Keycloak and Google's sign-in page; other web links open in the system
  browser.
- The menu has "Volver al inicio" (Ctrl+Shift+H) to leave a sign-in page, and a page that fails to load
  offers the same.
- The API Gateway must allow the origin `http://localhost:5180` in its CORS configuration (the local
  defaults do).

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
npm run dist:win:portable --workspace @yawar/desktop   # on Windows: desktop/dist/release/Yawar-<version>-portable-x64.exe
npm run dist:win --workspace @yawar/desktop            # also on Linux: a zip with Yawar.exe inside
```
The Keycloak and API addresses are fixed at build time. For a deployed environment set `PUBLIC_URL` and
`YAWAR_ENV`; for anything else, the `VITE_*` variables of `web/.env.example` (the client id is always
`yawar-desktop`). Without them the app uses the local stack. The API Gateway of the environment must allow the
origin `http://localhost:5180` (the chart of Yawar-Backend does).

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

## Known limits
- Google sign-in is not verified: Google may refuse to sign in inside an embedded window. Email and
  password work.
- The email verification link opens in the system browser: verify there, then sign in inside the app.
- The Windows builds are not signed (SmartScreen warns on first run) and have the default Electron icon.
- The portable `.exe` unpacks itself on every start, so it opens more slowly than the unzipped app.
- No macOS or Linux packages yet.
