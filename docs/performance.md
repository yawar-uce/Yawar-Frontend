# Performance budget of the web app

Two checks on the production build (`web/dist`), both run by CI as steps of the job "e2e web"
(`.github/suites/lighthouse-web.sh`, called by `e2e-web.sh`): the bundle-size budget and Lighthouse CI. Both always run;
the step fails if either failed.

## 1. Bundle size

`npm run size --workspace @yawar/web` (after `npm run build`) runs `scripts/check-bundle-size.mjs`. Its logic and `main()`
are tested in `scripts/check-bundle-size.test.mjs` (exit 2 with no build or no manifest, 1 over a budget, 0 inside it).
JS and CSS are measured gzip level 9; fonts are woff2 (already compressed), so raw size. kB is 1000 bytes.

What is budgeted is what a visitor downloads, not the files one by one: a page is a lazy JS chunk, the chunks it shares
with other pages and its stylesheets. So the check has one limit for the stylesheets of `index.html` (render-blocking), one
for each lazy stylesheet and one for each **route as a whole**, read from Vite's manifest (`build.manifest` in
`web/vite.config.ts`, written to `dist/.vite/manifest.json`; it only lists file names). A route is a direct dynamic import
of the entry (the `lazyRoute` pages of `App.tsx`): its chunk plus every chunk it imports statically, at any depth, plus
the stylesheets of all of them, without the files the initial load already has. A file is counted once per route; a chunk
two routes import counts for both. The total CSS is only reported: splitting it is what keeps a page light, and a limit
on the sum would punish adding a page.

| Budget | Limit | Measured 2026-12-11, before the staff points screens | With the staff points screens (YAW-238) | With the appointments (YAW-239) | With the reception of donors (YAW-240) | With the cold chain (YAW-249) | With the inventory (YAW-275) | With the blood requests (YAW-299) |
|---|---|---|---|---|---|---|---|---|
| Entry JS (`index-*.js`) | 130 kB | 110.1 kB | 110.3 kB | 110.6 kB | 110.8 kB | 111.4 kB | 112.4 kB | 112.7 kB |
| CSS of `index.html` | 7 kB | 5.9 kB | 5.9 kB | 5.9 kB | 5.9 kB | 6.0 kB | 6.3 kB | 6.3 kB |
| Initial load (entry + CSS of `index.html`) | 135 kB | 116.0 kB | 116.2 kB | 116.5 kB | 116.7 kB | 117.3 kB | 118.7 kB | 119.0 kB |
| Fonts of the first paint of `/` | 182 kB | 165.5 kB | 165.5 kB | 165.5 kB | 165.5 kB | 165.5 kB | 165.5 kB | 165.5 kB |
| Any lazy JS chunk (page or shared) | 10 kB | 4.6 kB (`DonorExport`) | 7.6 kB (`StaffPointForm`) | 7.6 kB (`StaffPointForm`) | 7.6 kB (`StaffPointForm`); `StaffIntake` 6.3 kB, `RecordDonationDialog` 2.8 kB | 7.6 kB (`StaffPointForm`); `StaffColdChain` 6.9 kB; `UnitDetailPanel` 4.5 kB and `TemperatureChart` 4.9 kB (loaded only when a unit opens) | 7.6 kB (`StaffPointForm`); `InventoryFrame` 6.7 kB (shared by the five inventory screens), `UnitActions` 2.1 kB and `ThresholdsEditor` 1.7 kB (loaded only when a write starts) | 7.6 kB (`StaffPointForm`); `useRequests` 3.0 kB, `RequestActions` and `RequestHistory` 1.0 kB each (loaded after the detail) |
| Any lazy stylesheet | 2 kB | 1.0 kB (`donor-*.css`) | 1.0 kB (`donor-*.css`) | 1.0 kB (`donor-*.css`) | 1.0 kB (`donor-*.css`); `StaffIntake` 0.8 kB | 1.1 kB (`donor-*.css`); `StaffColdChain` 1.1 kB, `TemperatureChart` 0.9 kB | 1.1 kB (`donor-*.css`); `InventoryFrame` 0.9 kB | 1.1 kB (`donor-*.css`); `InventoryFrame` 1.0 kB |
| A lazy route as a whole (JS + CSS) | 20 kB | 10.2 kB (`DonorHome`, with the dashboard it embeds) | 17.3 kB (`StaffPointForm`) | 17.4 kB (`StaffPointForm`); `DonorPoints` 14.2 kB, `DonorAppointments` 13.1 kB | 17.4 kB (`StaffPointForm`); `StaffIntake` 15.8 kB; `DonorPoints` 14.4 kB, `DonorAppointments` 13.9 kB (with the code of an appointment) | 16.4 kB (`StaffColdChain`, without the detail and the chart chunks); `StaffPointForm` 17.5 kB | 18.9 kB (`StaffUnits`); `StaffUnitDetail` 18.8 kB, `StaffInventory` 18.1 kB, `HospitalStock` 18.0 kB, `StaffThresholds` 17.9 kB; `StaffPointForm` 18.2 kB | 18.2 kB (`StaffPointForm`); without `staff-core`: `StaffRequests` and `StaffRequestForm` 15.9 kB, `StaffRequestDetail` 15.5 kB, `StaffUnits` and `StaffUnitDetail` 12.4 kB |
| Chunks named `vendor-chart-*` | 40 kB | none yet | none yet (a route that imports one gets this on top of its 20 kB) | none yet | none yet | none yet (the chart is hand-written SVG, no library) | none yet | none yet |
| The staff chunk (`staff-core-*`, YAW-326) | 20 kB | – | – | – | – | – | – | 7.0 kB |
| All lazy JS together | 200 kB (120 kB until YAW-326, 140 kB until YAW-393, 150 kB until YAW-394, 160 kB until YAW-414, 175 kB until YAW-425, 185 kB until YAW-426, 190 kB until YAW-431) | 37.0 kB (20 chunks) | 49.0 kB (25 chunks) | 62.6 kB (34 chunks) | 72.6 kB (39 chunks) | 90.3 kB (45 chunks) | 114.5 kB (59 chunks) | 127.3 kB (67 chunks) |
| All CSS | reported only | 8.9 kB | 9.8 kB | 10.7 kB | 11.9 kB | 14.0 kB | 15.2 kB | 15.3 kB |

**The staff chunk.** The frame, the reads, the texts and the failure handling of ms-inventory are one chunk that the eight screens
of the inventory and of the blood requests share. It was never duplicated: every route imported the same file, and the total
counted it once, but the budget of each route counted it whole. Since YAW-326 it has a name (`staff-core-*`, given by
`web/src/build/staffCore.ts`; the bundler still decides what is in it) and a limit of its own, and the route of a staff page
(`Staff*` or `Hospital*`) is measured without its JS. The limit of a route is still 20 kB. Any other route that imported it would
count it whole, so a donor cannot download staff code unseen. The code the donor screens use too (`readRetry`, `donorMessages`,
`guayaquilTime`, about 7 kB with the catalogue of points) stays outside, and every route still counts it. Someone who opens their
first staff screen downloads the route plus `staff-core`: 22.8 kB for the list of requests.

| Route | Before | Without `staff-core` |
|---|---|---|
| `HospitalStock` | 18.5 kB | 11.5 kB |
| `StaffInventory` | 18.6 kB | 11.7 kB |
| `StaffUnits` | 19.4 kB | 12.4 kB |
| `StaffUnitDetail` | 19.4 kB | 12.4 kB |
| `StaffThresholds` | 18.3 kB | 11.3 kB |
| `StaffRequests` | 22.8 kB | 15.9 kB |
| `StaffRequestForm` | 22.8 kB | 15.9 kB |
| `StaffRequestDetail` | 22.5 kB | 15.5 kB |

**The deferred total.** The blood requests (YAW-299) add 11.1 kB in seven chunks and bring all the lazy JS to 127.3 kB; naming the
shared chunk does not change that sum. Its limit went from 120 to 140 kB. A lazy chunk is downloaded only when somebody opens its
screen, nobody opens all of them, and the sum grows with every feature by design, so it says little about what a visitor waits
for. What protects the visitor are the limits of the initial JS (130 kB for the entry, 135 kB for the whole initial load; they did
not change, and the check now prints the initial JS) and the 20 kB of each route. The total stays as a tripwire for a library that
slips into a lazy chunk.

The traceability (YAW-385) brought that total to 138.2 kB. The bell and the inbox (YAW-393, measured 2026-12-23) bring it to **143.6 kB
in 85 chunks**, so the limit went from 140 to 150 kB; no other limit changed. The visitor does not wait for any of it: the entry
is 113.8 kB of 130 kB and the initial load 120.1 kB of 135 kB (113.5 and 119.8 kB before the bell), because the bell and its client
are a chunk that is asked for once there is a session. The first measure of the inbox was over the 20 kB of a route (22.4 kB): it
used the frame of the inventory, and a donor downloaded `staff-core` with it. The limit stayed and the code moved: the frame of a
page (`PageFrame`) and the wait after a 429 are outside `staff-core` now, and the failures of the messages do not import the ones of
the inventory. The inbox is 13.7 kB; `staff-core` went from 7.0 to 6.3 kB and each staff route that uses the frame counts 1 kB more
(the largest, `StaffTraceUnit`, 18.1 kB).

The channel of the messages (YAW-394) brings the total to **150.8 kB in 89 chunks** and its limit to 160 kB; again nothing else moved
(initial load 120.2 kB). The largest part is the QR of Telegram, 4.0 kB with its encoder (`uqr`): a chunk of its own that only a computer
downloads, after «Vincular Telegram».

The campaigns (ms-campaigns, YAW-414) bring the total from 156.7 kB in 93 chunks to **167.8 kB in 97 chunks** and its limit to
175 kB; nothing else moved (initial load 120.6 kB). The three routes share `CampaignBits` (4.3 kB: the texts, the failure
handling and the names of the points); the heaviest, `StaffCampaigns`, is at 19.2 kB of the 20 kB of a route.

The dashboard of indicators (ms-analytics, YAW-425) brings the total from 169.7 kB in 100 chunks to **178.6 kB in 103 chunks**
and its limit to 185 kB; nothing else moved (initial load 120.9 kB). Its route is 18.2 kB of 20 kB because the week chart
(`WeekChart`, 2.6 kB, hand-written SVG) is a chunk of its own that the analytics screens share and load after the figures.

The demand forecast (YAW-426) brings the total from 178.6 kB in 103 chunks to **185.4 kB in 106 chunks** and its limit to
190 kB; nothing else moved (initial load 121.0 kB). The training (`TrainPanel`, 1.2 kB) is a chunk only an administrator
downloads. The words of analytics are split by screen (`analyticsView`, `analyticsPeriod`, `analyticsForecastView`) so that
each route carries its own: the dashboard is at 19.8 kB and the forecast at 19.9 kB of the 20 kB of a route. Neither has
room left: what either gains next goes in a chunk of its own.

The reports (YAW-427) bring the total from 185.4 kB in 106 chunks to **188.6 kB in 111 chunks**, under the same limit of
190 kB; nothing else moved (initial load 121.0 kB). The route is 9.4 kB of 20 kB: the form (`StaffReports`, 1.5 kB) and the
saving of a file that the ledger export already used (`saveFile`). To leave the two older routes room, the table of the units
at risk (`ExpiryRisk`, 0.8 kB) and the list of the versions of the model (`ModelVersions`, 0.8 kB) are chunks of their own, and
the two calls of the training live in `shared/src/analyticsTraining.ts`, which only `TrainPanel` (1.4 kB) imports: the
dashboard is at 19.6 kB and the forecast at 19.5 kB.

The confirmation of a blood type at the reception (YAW-431) brings the total from 188.8 kB in 111 chunks to **191.3 kB in
112 chunks** and its limit to 200 kB; nothing else moved (initial load 121.0 kB). The dialog (`ConfirmBloodTypeDialog`) is a
chunk of its own that the reception downloads when a blood type is confirmed. With the rest of YAW-431 and of YAW-430 the
total is 194.1 kB in 116 chunks.

The inventory (ms-inventory, YAW-275) adds five routes that share one chunk (`InventoryFrame`, 6.7 kB: the frame, the hooks, the
texts and the failure handling), so each route stays under 19 kB of the 20 kB limit. The dialogs of the unit writes and the form
of the thresholds are chunks of their own that only logistics staff or an administrator download, when they start a write.
With the inventory alone all lazy JS together was at 114.5 kB of 120 kB (the table above). The critical stock mark and the
history of a unit (measured 2026-12-18) bring it to **116.1 kB of 120 kB in 60 chunks**: `InventoryFrame` is 7.0 kB, the history
is a chunk of its own of 1.1 kB (`UnitHistory`) that the detail loads after the unit, the routes are `StaffUnits` and
`StaffUnitDetail` 19.4 kB, `StaffInventory` 18.6 kB and `HospitalStock` 18.5 kB of the 20 kB limit, and the total CSS is 15.3 kB.
The sum counts every lazy chunk, so loading the history lazily keeps it out of the route and of the other screens but not out
of this total: the next staff feature needed a higher limit (above). Every screen makes one read
of the service on opening (the detail of a unit makes a second one for its history) (plus the catalogue of donation points for the names of the banks,
which is cached); a list is one page of 20 and no screen polls.

The cold chain (`/staff/cold-chain`, YAW-249) reads three things on opening (the counts, the first 20 units and the fridges in
excursion), so the screen does not grow with the fleet. Its route is 16.4 kB of the 20 kB limit (it was 18.5 kB before the detail became a chunk of its own): the detail (`UnitDetailPanel`, 4.5 kB, with the three reads, the model of the window and the readings collector)
and the chart (`TemperatureChart`, 4.9 kB of JS and 0.9 kB of CSS, hand-written SVG) are chunks that only load when a unit
opens and are not counted in that route. The detail makes at most 12 requests of 50 readings for a chart, two at a time (the first one only learns the total; when the period does not fit, its page is dropped and the newest 11 pages are kept).
A fleet of 50 refrigerators makes 3 requests to open the screen and none for readings (`coldChain.mock.spec.ts` asserts the
count); opening one unit makes 2 pages of 5-minute buckets for 6 h or about 6 pages for 24 h.

The reception of donors (`/staff/intake`) keeps staff-only code out of the entry chunk: its client is the subpath
`@yawar/shared/intake` (with `intakeFailure` and `intakeDays`), so no intake string is in `index-*.js`; the entry grew
0.1 kB for the route. The confirmation of a donation is a lazy chunk of its own (`RecordDonationDialog`, with its
failure texts and the retry flow), so the route does not pay for it until a staff member asks to record a donation.

The form of a staff point is the heaviest route (17.3 kB of 20 kB): the validation of `@yawar/shared/pointDraft`, the
messages and the form itself. That is why the validation has its own subpath and is not in the entry chunk: none of its
strings (`window-not-multiple-of-slot`, `overlaps-another-window`, `closes-not-after-opens`) is in `index-*.js`, only in the
`StaffPointForm` chunk. If the form grows, split the schedule editor into its own lazy chunk before raising the limit.

The booking, cancel and reschedule dialogs are lazy chunks of their own (`BookingDialog`, `CancelDialog`,
`RescheduleDialog`, each well under 10 kB), loaded when a donor picks a slot or asks to change an appointment, so the
routes `DonorPoints` and `DonorAppointments` do not pay for them. The routes grew because they now import the slot picker
statically. The failure texts live in the lazy chunks too (`bookingFailures.ts` with the booking dialog, `changeFailures.ts`
with the two change dialogs), which took 0.6 kB off `DonorPoints` (14.8 to 14.2 kB after the other fixes of the review) and
1.3 kB off `DonorAppointments` (14.4 to 13.1 kB).

Fonts of the first paint: the build has five woff2 (latin, latin-ext, vietnamese). The check reads the `@font-face` rules
of the CSS that `index.html` loads and keeps those whose `unicode-range` covers Spanish text (A and the n with tilde: the
`latin` subsets, written `U+??` by the minifier). A browser fetches a face only for the characters on the page, so those
two are what `/` downloads (Bricolage Grotesque latin 131.5 kB, Atkinson Hyperlegible latin 34.0 kB); Lighthouse's
network list confirms it. A face without `unicode-range` would count as always loaded.

The `<link rel="preload" as="font">` of those two files (section 3) changes nothing here: the size check counts
`modulepreload` links as part of the initial load and the fonts only through their own budget, so the preload is not
counted twice (`scripts/check-bundle-size.test.mjs` pins it).

When a limit is hit, find what grew before raising it. A new page that needs more than 20 kB is a reason to split it
(a lazy import inside it), not to raise the limit; if a limit really has to move, do it in its own pull request, with the
reason, and update this table. The biggest single item is the Bricolage latin font (131.5 kB, with the `wdth` and `opsz` axes); a `wght`-only file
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

## 4. The web image: compression, cache and headers

`web/Dockerfile` + `web/nginx.conf` (YAW-247). Checked by `scripts/check-web-image.sh` against a running container (65
expectations; each is a JUnit case of the report "Results / load (k6)") and loaded by k6 (section 5), both in the suite
"load (k6)".

**Compression.** The build runs `scripts/precompress.mjs`, which writes a `.gz` (level 9) next to each JS, CSS, HTML, SVG,
JSON, XML and TXT file of 1 kB or more, and nginx sends it with `gzip_static on`. `gzip on` (level 5,
`gzip_min_length 1024`, `gzip_vary on`, `gzip_proxied any`, which CloudFront needs because it sends a `Via` header) is only
the fallback for a text file of 1 kB or more that has no `.gz`; in the image no file is in that case. The runtime `/config.js`
is a few hundred bytes, below `gzip_min_length`, so it is sent as it is. woff2 is not compressed again. Why pre-compress: on-the-fly gzip costs CPU on
every request, and with the 0.5 CPU limit of the tests it was the bottleneck (table below). A Vite plugin would be a new
dependency; a 60-line script run by the Dockerfile is not. The files of `web/dist` are untouched, so S3 gets the same build.
Brotli is not in the stock `nginx-unprivileged` image; no module is added. If CloudFront compresses with Brotli at the edge
(section 6), the clients that support it get it from there.

Level, measured on the entry script (353 kB raw), Node zlib, mean of 200 runs:

| Level | Bytes | CPU per request |
|---|---|---|
| 4 | 114.2 kB | 3.1 ms |
| **5 (on the fly)** | 110.6 kB | 4.1 ms |
| 6 | 109.9 kB | 5.3 ms |
| 9 (build time) | 109.7 kB | 7.0 ms |

Level 5 is the on-the-fly choice (0.8 % bigger than level 9 for 58 % of the CPU); level 9 costs nothing at request time.

**How the check proves it.** Not with a speed: the same file served from its `.gz` and compressed on the fly differ in the
headers. From the `.gz`, `gzip_static` knows the length (`Content-Length`) and the ETag is strong (`"6b1ba3ac-1ace2"`); on the
fly the answer is chunked (no `Content-Length`) and nginx makes the ETag weak (`W/"..."`). For the entry script and the
stylesheet with `Accept-Encoding: gzip`, `check-web-image.sh` requires a `Content-Length`, no `Transfer-Encoding` and a strong
ETag, and, given the container (`WEB_CONTAINER`, set by `load.sh`), that `docker exec ... ls` finds the `.gz` next to each file.
It holds on any machine, loaded or not. Run against an image whose only change is `gzip_static off`, it fails on the four
header expectations (the `Content-Length` and the strong ETag of the two files, which come back chunked and `W/`). A direct
request for a `.gz` is a 404 (`location ~ \.gz$`; `gzip_static` does not go through the location again, so the real file is
still sent compressed).

**Cache-Control.** The Vite build puts a content hash in every file under `/assets/`, so those never change.

| Path | Cache-Control |
|---|---|
| `/assets/*` (JS, CSS, fonts) | `public, max-age=31536000, immutable` |
| `/` and any SPA route (`/donor/profile`, `/callback`, ...), `index.html`, `silent-check-sso.html`, `robots.txt`, icons | `no-cache` (revalidate with ETag; a deploy takes effect at once) |
| `/config.js` | `no-store` |
| `/assets/<missing>` | 404, no cache header (not `index.html` cached for a year) |

The `Cache-Control` of `/assets/` is added without `always`, so only successful answers carry it. The SPA fallback is served
by `location /`, so it has `no-cache` and never the immutable header.

**Security headers**, on every response, 404 included, from `web/docker/yawar-security-headers.inc`. An `add_header` in a
`location` replaces those of the `server`, so each location includes the same file; the `server` includes it too, so that the
errors nginx makes before any location is chosen (400 for a path that climbs above the root, 414 for a request line longer
than the buffers) carry the headers as well (the check probes both):

| Header | Value | Note |
|---|---|---|
| `X-Content-Type-Options` | `nosniff` | it was already set |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | |
| `X-Frame-Options` | `SAMEORIGIN` | the app frames its own `/silent-check-sso.html` (keycloak-js, `src/auth/keycloakAuth.ts`), so `DENY` would break the sign-in; Lighthouse against the image, whose silent check loads that page, scores best practices 1.00 |

`absolute_redirect off` makes a redirect (`/assets` to `/assets/`) a relative `Location`: the container listens on 8080, and
nginx would otherwise write `http://host:8080/assets/` for a visitor who came through a load balancer or a port mapping.

There is no Content-Security-Policy: the API and Keycloak addresses are runtime values and a wrong policy would break the
sign-in. It is a decision for when the deployed hosts are fixed. The container is still unprivileged (user 101, port 8080).

## 5. Load, stress and spike (k6)

`load-tests/web.js`, run by `.github/suites/load.sh` (suite "load (k6)", about 2.5 minutes of k6 plus the image build). The
suite builds the image, starts it with `--cpus 0.5 --memory 128m` (the repository has no Helm values for the web yet: when
`deploy/helm` has them, copy them into `WEB_LIMITS`), runs `scripts/check-web-image.sh` and then the three scenarios one
after the other. Each user opens `/`, the entry script and the stylesheet (their hashed names are read from `index.html` in
`setup()`), `/config.js` and `/donor/profile`, all with `Accept-Encoding: gzip`, and checks status, `gzip`, `immutable` and
the content.

| Scenario | Users | Duration | Thresholds (each scenario apart) |
|---|---|---|---|
| load | 50, constant | 30 s | p95 < 200 ms, failed requests = 0, checks = 100 % |
| stress | 0 to 100 to 200 to 300, 20 s each | 60 s | p95 < 500 ms, failed < 1 %, checks > 99 % |
| spike | 10, to 400 in 3 s, 15 s, back to 10 | 31 s | p95 < 1000 ms, failed < 2 %, checks > 98 % |

The limits are far above the results because the runner is shared. They do **not** reliably catch gzip on the fly: with 50 users
the on-the-fly image answered with p95 100 ms (table below), inside the 200 ms of LOAD, and at 300 users it depends on the
machine. What catches it is the header check (section 4), which does not depend on speed. k6 `1.0.0` runs in CI, pinned by
digest in `load.sh` (`grafana/k6:1.0.0@sha256:f2127029...`, the index of the multi-architecture image) like the base images of
the Dockerfile; the results below used exactly that image. Each header expectation, k6 threshold and k6 check is a JUnit case
in `test-results/load.xml` (65 + 26 = 91 cases in the run below); the table of the run is in the Summary of the job.

Measured on 2026-12-11 (WSL2, Docker, 6 cores, the image with the limits above, k6 1.0.0 by digest on the same machine, so
numbers are relative; one run each, `load.sh`):

| Scenario | Users | Duration | Requests | Req/s | p95 | p99 | Failed | Thresholds |
|---|---|---|---|---|---|---|---|---|
| load | 50 | 30 s | 7 500 | 250 | 3.5 ms | 12.2 ms | 0 % | pass |
| stress | 300 | 60 s | 89 735 | 1 496 | 2.0 ms | 3.5 ms | 0 % | pass |
| spike | 400 | 31 s | 72 122 | 2 327 | 14.0 ms | 31.2 ms | 0 % | pass |

k6 users wait between iterations, so the requests per second follow the number of users; a `docker stats` snapshot in the
stress run showed 24 % of one CPU, i.e. 300 and 400 users did not find its limit. Where it is found is the next table: the same scenario against three
variants of the image (LOAD, 50 users; CPU is the container's cgroup `usage_usec` over the run, not a `docker stats` snapshot,
which jumped between 2 % and 29 % for the same run):

| Image | Requests | p95 | p99 | Received | CPU used by nginx |
|---|---|---|---|---|---|
| gzip off | 7 500 | 1.1 ms | 2.8 ms | 575.9 MB | 0.5 s |
| gzip on the fly (level 5) | 6 780 | 100.5 ms | 209.8 ms | 163.0 MB | 9.4 s |
| **gzip_static (this branch)** | 7 500 | 2.4 ms | 5.4 ms | 178.4 MB | 0.6 s |

Without compression a visit of the k6 user (no fonts) weighs 3.2 times more on the wire (76.8 kB against 23.8 kB); on the
loopback of the test that costs nothing, on a phone it is the transfer that Lighthouse throttles. On the fly, 9.4 s of CPU in 30 s is 62 % of the 0.5 CPU, and in STRESS
(300 users) that variant reached 346 requests/s with p95 1 502 ms, against 1 498 requests/s and 1.8 ms with `gzip_static`
(`gzip_static` is the reason for the precompression). To run it locally:

```
docker build -f web/Dockerfile -t yawar-web:local .
docker run -d --name yawar-web --cpus 0.5 --memory 128m -p 8090:8080 -e API_URL=http://localhost:8000 \
  -e KEYCLOAK_URL=http://localhost:8081 -e REALM=yawar-dev -e CLIENT_ID=yawar-web yawar-web:local
scripts/check-web-image.sh http://localhost:8090
docker run --rm --network host -e BASE_URL=http://localhost:8090 -e SCENARIO=stress \
  -v "$PWD/load-tests:/scripts:ro" -v "$PWD/load-results:/results" grafana/k6:1.0.0 run /scripts/web.js
```

`SCENARIO=load|stress|spike` runs one (default all); `EXPECT_GZIP=false` skips the gzip checks, for an image without it.
`.github/suites/load.sh` does all of it and accepts `WEB_IMAGE`, `WEB_NAME`, `WEB_PORT`, `WEB_LIMITS` and `K6_IMAGE`. Every
`curl` of the suite and of the check has `--connect-timeout` and `--max-time`.

## 6. Differences from production

The audit is a lab measure of the build, not of the deployment. What differs:

- **Compression and cache.** The LHCI static server gzips every response and sets no cache headers. The image now does
  both (section 4): `npm run lighthouse -- --url=http://localhost:8090/` (from `web/`, image running with a
  `KEYCLOAK_URL` that answers, e.g. the stub of `lighthouse-audit.mjs`) audits the real nginx instead of a copy of the build;
  reports in `web/lighthouse-results/{mobile,desktop}-url`. Measured the same day with the image above and the stub
  Keycloak, median of 3: mobile 1.00 / 1.00 / 1.00 / 1.00 (performance, accessibility, best practices, SEO), FCP = LCP
  901 ms, CLS 0, TBT 20 ms; desktop 1.00 in the four, FCP = LCP 241 ms. The mode does not replace the four audits of
  section 2 (they need the stub and the copy to set Keycloak apart).
- **CloudFront** (a recommendation for the distribution; nothing here changes the infrastructure): compress objects
  automatically on (it also gives Brotli, which nginx here does not), a cache policy that honours the `Cache-Control` of the
  origin (so `/assets/*` is kept at the edge for a year and `index.html` is revalidated), forward `Accept-Encoding`, and for
  the single-page app a fallback to `/index.html` with status 200 that must not be cached longer than `index.html` itself
  (a custom error response for 403/404 caches for 10 s by default: set it to 0). The 404 of a missing `/assets/` file
  should stay a 404 for the same reason. The same applies to the S3 + CloudFront deployment: `index.html` and
  `config.js`-like files `no-cache`, `assets/` immutable, set as metadata when the build is uploaded.
- **`/config.js`.** The audit serves a generated file pointing at the stub; production serves the one written by
  `web/docker/40-yawar-config.sh` with `Cache-Control: no-store`. It is one small blocking script in both.
- **Network and CPU.** Lighthouse simulates a slow 4G phone (mobile) with a throttled CPU on a developer machine or a CI
  runner; real devices and networks vary.
- **Keycloak.** The stub answers instantly with no session; a real Keycloak adds a round trip in an iframe that does not
  block the first paint, since public pages no longer wait for the session (see README, Sign-in). The `down` and `hang`
  audits above are what show the cases it does not cover.
