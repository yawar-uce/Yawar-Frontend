# Yawar mobile (Android)

A minimal Capacitor wrapper over the web build (YAW-221): same screens, same API Gateway, same Keycloak.

## How it works
- The app's WebView serves the web build on `http://localhost`.
- Sign-in is Authorization Code + PKCE with its own public Keycloak client, `yawar-mobile`
  (Yawar-Backend, `deploy/keycloak`). Tokens stay in memory.
- `AppRedirectWebViewClient` reloads the redirect from Keycloak back to the app, which Android would
  otherwise send to the network, and then drops the sign-in pages from the history.
- With a Keycloak outside `localhost` (a deployed environment) the build records its origin, and
  `AppRedirectWebViewClient` shows its sign-in pages inside the app instead of in the browser.
- Back, the splash screen, the system bars, the offline screen and the version are described in "The Android shell" below.
- No silent single sign-on (`VITE_SILENT_SSO=off`): after the app restarts, "Iniciar sesión" brings the
  session back without the password while the Keycloak session lasts.
- Plain HTTP is allowed for `localhost` only. The API Gateway must allow the origin `http://localhost` in
  its CORS configuration (the local defaults do).

## The Android shell (YAW-251)
What belongs to the app and not to the web app lives in two places: `android/` (native) and `shell/` (a few scripts that
`scripts/build.mjs` copies to `/_shell/` in the bundle and adds to `index.html` and `error.html`; the web app does not
import them and outside the app they do nothing).

**Name and package.** The app is called «Yawar» (`app_name`, in the only `strings.xml`: the app has one language, Spanish
is the language of its screens). The package `ec.yawar.mobile` is the one of the Keycloak client and of the build; it did not
change.

**Launcher icon.** Generated, never drawn by hand, from `web/public/icon-maskable.svg`:
`node scripts/build-icons.mjs --target android` (see ASSETS.md). It writes the legacy icons (square and round, 48 dp: 48, 72, 96,
144, 192 px), the adaptive foreground (108 dp: 108, 162, 216, 324, 432 px; the drop stays inside the safe circle of 66 dp)
and the XML of the adaptive icon. The same foreground is the monochrome layer of the themed icons of Android 13: it is one
colour with a hole where the pulse is, so the launcher can paint it with the colours of the wallpaper.

**Splash screen.** The Android splash screen API (`androidx.core:core-splashscreen`; Android 12 and newer draw it from the system,
Android 7 to 11 through the compat library). The isotype (`drawable/splash_icon.xml`, a vector) on the colour of the page,
light and dark (`values/colors.xml`, `values-night/colors.xml`, equal to `--bg` of the web app; a test checks it). The window
colour is that colour too, so nothing white shows before the WebView paints, and the splash stays until the page has painted
(3 s at most). There are no bitmaps. The system draws the first splash with the theme of the phone; if the donor chose another
theme in the app, the app corrects the colours as soon as it starts.

**Status bar and navigation bar.** Edge to edge is on (target SDK 36). Capacitor 8 pads the window by the size of the bars unless
the viewport asks for `viewport-fit=cover`; the web app does not (it has no CSS for `env(safe-area-inset-*)`), so its content
stays between the bars, and a test fails if the viewport ever asks for `cover`. The strips under the bars are the window
colour. The donor can choose a theme in the app that differs from the phone's, so `AppThemePlugin` (about 80 lines, no new
dependency) paints the strips and sets the icons dark or light by the donor's choice; `shell/appTheme.js` tells it the choice,
and it is kept for the next start. Capacitor's own `SystemBars` follows the phone and is corrected after it.
Not checked on a device: Android 7 to 14, where the system does not force edge to edge (the colours come from the theme there).

**Back.** `@capacitor/app` brings the press to the page (`shell/backButton.js`), which decides, in this order: close the open dialog
(a cancel event, as Escape does: the web app's Modal can refuse it while a request is out); with the offline screen up, send the
app to the background; on a starting point (`/`, `/donor`, `/staff`) send it to the background; otherwise go back in the
history; with no history, the background. Back never closes the app, so the session is not lost by pressing it once too often.
Pages that are not the app's (the sign-in of a Keycloak outside localhost) have no script of the app, so `MainActivity` goes back
or to the background itself. The predictive back gesture is on (`android:enableOnBackInvokedCallback`): Capacitor 8 and
`MainActivity` use the AndroidX dispatcher, which is what that needs.

**Offline.** The web app is in the APK, so "offline" means the phone has no network and the API Gateway cannot be reached. When
the WebView reports it (`navigator.onLine`, `offline` event) a screen «No hay conexión» covers the app as a modal dialog, above any
open one; it closes by itself on the `online` event, and «Reintentar» only looks at the state again: nothing polls, and the data of
the app refetches itself on reconnection. The same wording and rules as the desktop offline screen (a small copy of
`desktop/shell/offlineState.js`: the two apps load their pages from different places). A phone that has a network but no server
answering is told by the app's own error states, and by `error.html` (Capacitor's `errorPath`) when a page cannot be loaded at
all: it says «No hay conexión» or «El servicio no responde», follows the donor's theme, and starts the app again on «Reintentar» or
when the network returns. Back on `error.html` sends the app to the background, like on the overlay (going back would reload the
address that failed and land on `error.html` again), and a second Escape does not dismiss the overlay either. `navigator.onLine` was chosen over `@capacitor/network`: no new dependency, and the plugin has the same
limit for a wifi without data. Contrast and 44 px targets are checked by `shell/offlineScreen.test.js`.

**Version.** The only source is `version` in `mobile/package.json` (like `desktop/package.json`; the root has none, and each app
is tagged on its own). `android/app/build.gradle` reads it: `versionName` is the version, `versionCode` is
`major * 10000 + minor * 100 + patch` (0.1.0 is 100, 1.2.3 is 10203; minor and patch up to 99, refused above; a pre-release has the
code of its release). `scripts/androidVersion.mjs` holds the rules and the tests, which also run the line of Gradle, and
`build.gradle` refuses the same versions (a malformed one, a minor or patch above 99, a major above 209999) with a
`GradleException`.

An equal `versionCode` is accepted by Android as an update (`adb install -r` over the same signing key), so a release candidate
and its release having the same code is not what keeps one from installing over the other: the signing keys are (a debug-signed
APK cannot replace one signed with the release key, and the reverse). Release candidates are debug APKs that are not published.
**If they are ever distributed** under one signing key, give each build its own code instead:
`versionCode = (major * 10000 + minor * 100 + patch) * 100 + build`, with `build` 1 to 98 for `-rc.N` and 99 for the release, so
`1.2.3-rc.1` (1020301) < `1.2.3-rc.2` (1020302) < `1.2.3` (1020399) < `1.2.4-rc.1` (1020401). That formula fits Google Play's cap of
2 100 000 000 only up to major 2099, so it needs its own limits and tests when it is adopted.

**Backups.** Nothing leaves the phone: `allowBackup` is `false` (Android 11 and older), `fullBackupContent` is `false` and
`res/xml/data_extraction_rules.xml` excludes every domain from the cloud backup and from the device transfer (Android 12 and
newer). The session of the WebView (cookies, storage) is not restored on another phone; the donor signs in again.

## Requirements
- Android Studio with an Android SDK, and an emulator or device (Android 7 or newer).
- JDK 21 to 25 (the one bundled with Android Studio works). The first build downloads Gradle and any
  missing SDK packages.

## Build the debug APK
From the repository root, after `npm ci`.

From WSL, using the SDK and JDK installed on Windows (`WIN_ANDROID_HOME` / `WIN_JAVA_HOME` override the
Android Studio defaults):
```bash
npm run apk:windows --workspace @yawar/mobile   # mobile/dist/yawar-debug.apk
```
Where the SDK is local (Linux, macOS, or a checkout on a Windows drive), with `ANDROID_HOME` and `JAVA_HOME`
set:
```bash
npm run build --workspace @yawar/mobile
cd mobile/android && ./gradlew assembleDebug    # app/build/outputs/apk/debug/app-debug.apk
```
The API and Keycloak addresses are fixed at build time (HTTPS unless they are `localhost`). Without variables the
app uses the local stack; for a deployed environment set both of these before the build:
```bash
PUBLIC_URL=https://<host> YAWAR_ENV=qa npm run apk:windows --workspace @yawar/mobile
```
While the edge of that environment is on, add `EDGE_API_URL` ([README](../README.md#the-api-address-and-the-edge-yaw-292)).
On Windows with Android Studio's SDK and JDK (this is what `apk:windows` does, by hand): build the bundle (`npm run build --workspace
@yawar/mobile`), copy `mobile/android`, `mobile/package.json` and `node_modules/@capacitor/{android,app,filesystem,share}` to a
folder outside the repository keeping the layout (`<folder>/mobile/android`, `<folder>/node_modules/@capacitor/...`: Gradle does not
work on the WSL file system), and run there, with `JAVA_HOME` = `C:\Program Files\Android\Android Studio\jbr` (Java 25 works
with Gradle 9.1) and `ANDROID_HOME` = `%LOCALAPPDATA%\Android\Sdk`: `.\gradlew.bat assembleDebug`. Check the result with the SDK:
`build-tools\<version>\aapt2.exe dump badging app-debug.apk` (version, name, icons, SDK levels).
CI uploads the APK too ([README, "Apps from CI"](../README.md#apps-from-ci-windows-exe-and-android-apk)).

## Run on the emulator (local stack)
Start the local stack of Yawar-Backend (`make up PROFILE=platform` and `make keycloak-import`), then forward
the two ports the app uses (repeat after restarting the emulator). With `adb.exe` of the Windows SDK:
```powershell
adb reverse tcp:8000 tcp:8000   # API Gateway
adb reverse tcp:8080 tcp:8080   # Keycloak
adb install -r <path to the APK>
```

## Test
The sign-in test runs on a started emulator or device with the local stack up:
```bash
npm run e2e:windows --workspace @yawar/mobile   # WSL: installs the APK, forwards the ports, runs the tests
npm run e2e --workspace @yawar/mobile           # local SDK: APK installed and ports forwarded beforehand
```
It clears the app's data and leaves a fictional `e2e.mobile.*@example.test` account in the local realm.

The scenarios with Keycloak and the API simulated need neither an emulator nor the stack: the bundle in `dist/web` is opened
in the profile of a Pixel 7 (`e2e-mock/`: sign-in, profile, and booking, rescheduling and cancelling an appointment against
the stateful simulation of `web/e2e-mock/appointmentsBackend.ts`). Build first, then
`npm run e2e:mock --workspace @yawar/mobile`. They also cover the shell: the theme told to the native side, back (dialog, history,
starting point, offline screen), the offline screen and its recovery, and `error.html`. The native side (the plugin, the splash,
the bars, the App plugin) runs only on a device or an emulator.

The unit tests (`npx vitest run --project mobile`) cover the decisions (back, offline, theme, version code), the generator of the
icons (all densities with their exact sizes, the safe zone, byte for byte what is committed) and the Android XML (parsed with
jsdom: the manifest names the app, the icons and the theme, everything the resources refer to exists, the splash theme has its
attributes in light and dark).

## Known limits
- Google sign-in does not work: Google refuses embedded WebViews. Email and password work.
- The email verification link opens in the browser: verify there, then sign in inside the app.
- A restart of the app shows it signed out until "Iniciar sesión" is tapped.
- "Descargar mis datos" cannot use a browser download in a WebView: the app writes the JSON to its cache, opens the
  Android share sheet (`@capacitor/filesystem`, `@capacitor/share`) so the donor can save or send it, and deletes the
  cached copy afterwards. Changing the plugins needs `npm run build --workspace @yawar/mobile` (`cap sync`).
- Only a debug APK; no push notifications yet.
- Each CI machine signs with its own debug key: if Android refuses to update the app, uninstall it first.
