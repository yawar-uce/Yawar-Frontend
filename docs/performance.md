# Performance budget of the web app

Two checks on the production build (`web/dist`), both run by CI as steps of the job "e2e web"
(`.github/suites/lighthouse-web.sh`, called by `e2e-web.sh`): the bundle-size budget and Lighthouse CI. Both always run;
the step fails if either failed.

## 1. Bundle size

`npm run size --workspace @yawar/web` (after `npm run build`) runs `scripts/check-bundle-size.mjs`. Its logic and `main()`
are tested in `scripts/check-bundle-size.test.mjs` (exit 2 with no build, 1 over a budget, 0 inside it). JS and CSS are
measured gzip level 9; fonts are woff2 (already compressed), so raw size. kB is 1000 bytes.

| Budget | Limit | Measured 2026-12-11 | Headroom |
|---|---|---|---|
| Entry JS (`index-*.js`) | 130 kB | 109.8 kB | 18 % |
| Any lazy chunk (page or shared) | 10 kB | 4.5 kB (`DonorExport`) | a page may double; a chunk that swallows a library is caught |
| Chunks named `vendor-chart-*` | 40 kB | none yet | for the chart library of the dashboards |
| All lazy JS together (17 chunks) | 50 kB | 32.7 kB | 53 % (pages are added every sprint) |
| All CSS | 9.5 kB | 8.3 kB | 14 % |
| Initial load (entry + CSS of `index.html`) | 135 kB | 115.7 kB | 17 % |
| Fonts of the first paint of `/` | 182 kB | 165.5 kB | 10 % |

Fonts of the first paint: the build has five woff2 (latin, latin-ext, vietnamese). The check reads the `@font-face` rules
of the CSS that `index.html` loads and keeps those whose `unicode-range` covers Spanish text (A and the n with tilde: the
`latin` subsets, written `U+??` by the minifier). A browser fetches a face only for the characters on the page, so those
two are what `/` downloads (Bricolage Grotesque latin 131.5 kB, Atkinson Hyperlegible latin 34.0 kB); Lighthouse's
network list confirms it. A face without `unicode-range` would count as always loaded.

The `<link rel="preload" as="font">` of those two files (section 3) changes nothing here: the size check counts
`modulepreload` links as part of the initial load and the fonts only through their own budget, so the preload is not
counted twice (`scripts/check-bundle-size.test.mjs` pins it). The CSS grew 0.6 kB gzip since the first measure of 2026-12-10 (7.7 kB), with the rules added since: the fallback `@font-face` faces, the hero boxes and the header.

When a limit is hit, find what grew before raising it; raise it in the same pull request, with the reason, and update this
table. The biggest single item is the Bricolage latin font (131.5 kB, with the `wdth` and `opsz` axes); a `wght`-only file
would be smaller, at the cost of changing the look, so it is not done here.

## 2. Lighthouse CI

`npm run lighthouse --workspace @yawar/web` (after `npm run build`) runs `scripts/lighthouse-audit.mjs`: `lhci autorun` 3
times on `/` (the page of a visitor) in **four audits**, asserting in each that the **median** of performance,
accessibility, best-practices and seo is at least 0.9 (error level; mobile preset `web/lighthouserc.json`, the strict one,
desktop `web/lighthouserc.desktop.json`):

| Audit | Keycloak the page talks to | Why it is there |
|---|---|---|
| mobile, desktop | a stub that answers at once, with no session | the normal case |
| mobile-down | a closed port: every request is refused | a public page must not wait for an unreachable Keycloak |
| mobile-hang | the cookie check answers "supported" and the silent check (`/auth`) is never answered | the one step keycloak-js does not bound (see README, Sign-in) |

The first audit alone cannot see the failure this guard exists for. When the routes waited for the session, the page
showed "Cargando…" until Keycloak answered or gave up; against a stub that answers in milliseconds that is invisible, and
the audit was green. The two extra audits put the page in the situation where the wait would show. All four always run,
even if one fails, and the command exits non-zero if any failed. Reports: `web/lighthouse-results/{mobile,desktop,mobile-down,mobile-hang}`
(artifact of the CI job; the folder is emptied at the start of a run).

**The audited page is the real landing.** After each audit the script reads the reports and fails if the largest element
painted is not inside the landing (`.home`), is a loading state ("Cargando…"), the URL is not `/`, Lighthouse reported a
runtime error, or there is no report. This check, not the scores, is what fails the old app (next paragraph): a loading
state paints fast and scores 1.00.

**The guard fails on the app before the fix.** Checked on 2026-12-11: the code of `chore/YAW-247-visual-components` (public
routes held for the session, no bound) was built in a temporary worktree outside the repository and audited with
`--keycloak=down`. Result: exit status 1, and all 6 reports (3 mobile, 3 desktop) fail with "the largest element is a
loading state ("Cargando…"), not the landing", while the four category scores of that build were still 1.00. The same
command on the fixed build passes. Mutation checks of the same kind are in the e2e: removing the timer of `AuthProvider`
makes `keycloakUnavailable.mock.spec.ts` fail ("the notice appears between 5 and 7 s").

**How the audit build is configured.** The app asks Keycloak (silent check-sso) on every load, so the result must not depend
on a Keycloak on `localhost:8080`. The script copies `web/dist` to a temp folder, writes there a `/config.js` that points
`keycloakUrl` at a stub it starts on a free local port (or at a closed port), and audits the copy. `web/public/config.js`
and `web/dist` are not touched. One mode only: `npm run lighthouse -- --keycloak=stub|down|hang` (mobile and desktop);
`--keycloak=dist` uses the `config.js` of the build as is, i.e. whatever runs on localhost:8080; the default is `all`.

Chrome: Lighthouse needs a Chrome. Use the Chromium of Playwright, passed as `CHROME_PATH` (the suite script does it):

```
npx playwright install chromium
npm run build --workspace @yawar/web
cd web && CHROME_PATH=$(node -p "require('@playwright/test').chromium.executablePath()") npm run lighthouse
```

Lighthouse's temp files go to a private temp folder that is removed at the end. (Under WSL, chrome-launcher can still create
`web/C:\Users\...\lighthouse.*` folders: delete them; Linux and CI do not.)

Measured on 2026-12-11 (WSL, Playwright Chromium 1255, Lighthouse 13.8, medians of 3 runs; WSL has no Arial, which only
matters for the font fallback of section 3):

| Audit | Performance | Accessibility | Best practices | SEO | FCP = LCP | CLS | TBT |
|---|---|---|---|---|---|---|---|
| mobile (stub) | 1.00 | 1.00 | 1.00 | 1.00 | 904 ms | 0 | 19 ms |
| desktop (stub) | 1.00 | 1.00 | 1.00 | 1.00 | 244 ms | 0 | 0 ms |
| mobile-down | 1.00 | 1.00 | 1.00 | 1.00 | 904 ms | 0 | 12 ms |
| mobile-hang | 1.00 | 1.00 | 1.00 | 1.00 | 906 ms | 0 | 11 ms |

The largest element is the lede paragraph of the hero. A Keycloak that is not the stub also changes best practices: the
local Keycloak of the backend stack scored 0.92 (mobile and desktop) because it refuses to be framed by another origin
(`Framing 'http://localhost:8080/' violates ... frame-ancestors 'self'`). That is not the page; it is why the audit does not use it.

## 3. Fonts

The page paints at once in a fallback font and swaps to the web fonts when they arrive (`font-display: swap`). Nothing waits
for them. Two things keep the swap from moving the page (CLS):

- **Preload.** `vite.config.ts` adds `<link rel="preload" as="font" type="font/woff2" crossorigin>` to the built
  `index.html` for the two `latin` woff2 of the first paint (Bricolage Grotesque, Atkinson Hyperlegible Next). Their names
  carry a build hash, so `web/src/build/fontPreload.ts` finds them among the emitted files and fails the build if one is
  missing. `latin-ext` and `vietnamese` stay on demand.
- **Metric-matched fallbacks.** `tokens.css` declares, for each web font, one fallback family per common system sans
  (`Bricolage Fallback Arial`, `... Roboto`, `... DejaVu`, and the same for `Atkinson`), listed in that order in the font
  stacks. Each is the local system font with its own `size-adjust`, `ascent-override`, `descent-override` and
  `line-gap-override`; the browser skips a face whose `local()` fonts are missing, so the first installed one applies: Arial,
  Liberation Sans or Arimo (Windows, macOS, iOS, Linux, ChromeOS), Roboto (Android), DejaVu Sans (minimal Linux). The numbers
  and how they were obtained are in `docs/design-system.md`, Typography. Bricolage has three faces per font, by range of
  `font-stretch`, because its width depends on the axes (the hero h1 is `wdth` 80).

Measured on `/` at 390 px (Chromium on the dev server, median of 5 per cell, `fontLoading.mock.spec.ts` with a
`FONTCONFIG_FILE` that adds the font; throwaway scripts, not in the repository). Cell: CLS / FCP.

| System font | Web fonts fast | Web fonts 2 s late | Web fonts failing |
|---|---|---|---|
| DejaVu Sans (this WSL as it is) | 0 / 388 ms | 0 / 360 ms | 0 / 384 ms |
| Arial-metric (Arimo aliased as Arial) | 0 / 400 ms | 0 / 364 ms | 0 / 372 ms |
| Roboto (Android's font) | 0 / 384 ms | 0 / 408 ms | 0 / 392 ms |

Before the per-font faces, with only the Arial face and DejaVu as the system font, CLS was 0.41 with the fonts 2 s late and
0.157 when they failed. With Arial and no overrides at all it was 0.146 with the fonts 2 s late. The first paint does not wait
for the fonts (the 2 s delay is after it). The FCP of the dev server is higher than that of the built page (68 to 136 ms in
an earlier measurement with Arial) because of its unbundled modules.

**What remains.** A machine with none of these fonts uses the generic sans and the swap may shift the layout; that case is not
covered, and the tests do not depend on which font the machine has. The Roboto numbers come from the Google Fonts cut of
Roboto and the faces match the `local()` names `Roboto`, `Roboto Regular` and `Roboto Bold`; neither has been tried on an
Android device.

## 4. Differences from production

The audit is a lab measure of the build, not of the deployment. What differs:

- **Compression.** The LHCI static server gzips every response. `web/nginx.conf` currently has **no** `gzip` and sets no
  cache headers for `/assets` (hashed, immutable files). Production transfer sizes and repeat-visit speed will be worse
  than measured until that is fixed; it is planned for a following branch together with k6 load, stress and spike tests.
- **`/config.js`.** The audit serves a generated file pointing at the stub; production serves the one written by
  `web/docker/40-yawar-config.sh` with `Cache-Control: no-store`. It is one small blocking script in both.
- **CloudFront.** Whether text is compressed and assets cached at the edge depends on the distribution settings (cache
  policy, "compress objects automatically"), not on this repository.
- **Network and CPU.** Lighthouse simulates a slow 4G phone (mobile) with a throttled CPU on a developer machine or a CI
  runner; real devices and networks vary.
- **Keycloak.** The stub answers instantly with no session; a real Keycloak adds a round trip in an iframe that does not
  block the first paint, since public pages no longer wait for the session (see README, Sign-in). The `down` and `hang`
  audits above are what show the cases it does not cover.
