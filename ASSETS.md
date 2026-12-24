# Visual assets

Register of every visual asset shipped with the Yawar clients: where it is, who made it and under which licence we use
it. Add a row in the same pull request that adds the asset.

## Rules

- Everything that identifies Yawar (isotype, logo, favicon, app icons) is original work for this project. Do not copy,
  trace or imitate another brand's mark; no third-party logos or brands; no famous people.
- Photographs come only from free-licence sources (for example Unsplash, Pexels or Wikimedia Commons with a licence that
  allows reuse). Download them, optimise them to WebP or AVIF, serve them from this repository (never hot-linked) and
  register them here with the author, the source URL and the licence.
- Icons come from `lucide-react`, imported one by one through `web/src/ui/Icon.tsx`. Never load icons, fonts or images
  from a CDN.
- Keep the licence text of every third-party asset available. The web build emits `third-party-licenses.txt` next to
  `index.html` with the licence of `lucide-react` and of the two font packages (a small plugin in `web/vite.config.ts`
  reads them from `node_modules` and fails the build if one is missing). Add a package to its `LICENSED_PACKAGES` list when
  you add an asset package.
- The desktop (and Android) launcher icons are generated, never drawn by hand: run `node scripts/build-icons.mjs` after a
  change of `web/public/icon-maskable.svg` and commit the files it writes (see "App icons" below).
- Register every new icon here and in `ICONS_IN_USE` (`web/src/ui/iconsInUse.ts`); a test keeps both in line with the
  imports of `lucide-react`. Check whether the icon is one of the Feather-derived ones listed in the Lucide LICENSE.

## Assets

| Asset | File | Description | Author / source | Licence | Date |
|---|---|---|---|---|---|
| Isotype | `web/src/brand/Isotype.tsx` | Blood drop with a pulse line cut out of its body; one shape, one colour (`currentColor`), legible from 16 to 512 px. | Original work for Yawar (own) | Own, all rights reserved by the project | 2026-12-10 |
| Logo | `web/src/brand/Logo.tsx`, `web/src/brand/brand.css` | Isotype plus the "Yawar" wordmark set in Bricolage Grotesque; sizes sm, md and lg. | Original work for Yawar (own) | Own, all rights reserved by the project | 2026-12-10 |
| Favicon | `web/public/favicon.svg` | Self-contained SVG of the isotype with a `prefers-color-scheme` rule for dark tabs. | Original work for Yawar (own) | Own, all rights reserved by the project | 2026-12-10 |
| App icon source | `web/public/icon-maskable.svg` | 512 x 512 square, full-bleed red background and the isotype inside the safe zone; source for the desktop and mobile icons. | Original work for Yawar (own) | Own, all rights reserved by the project | 2026-12-10 |
| Desktop app icon | `desktop/build/icon.ico`, `desktop/build/icon.png` | The isotype on the brand red as a rounded square. `icon.ico` holds 16, 24, 32, 48, 64, 128 and 256 px (every size drawn from the vector, stored as PNG); `icon.png` is 512 px, for electron-builder and the window of a run from sources. Used by the installer, the uninstaller, the shortcuts and `Yawar.exe`. | Original work for Yawar (own), derived from `web/public/icon-maskable.svg` by `scripts/build-icons.mjs` | Own, all rights reserved by the project | 2026-12-11 |
| Android launcher icons (legacy) | `mobile/android/app/src/main/res/mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.png`, `ic_launcher_round.png` | The isotype on the brand red, as a rounded square and as a circle, for Android 7.x and launchers that ignore adaptive icons. 48 dp: 48, 72, 96, 144 and 192 px, each drawn from the vector. They replace the default Capacitor icons. | Original work for Yawar (own), derived from `web/public/icon-maskable.svg` by `node scripts/build-icons.mjs --target android` | Own, all rights reserved by the project | 2026-12-11 |
| Android adaptive icon | `mobile/android/app/src/main/res/mipmap-*/ic_launcher_foreground.png`, `mipmap-anydpi-v26/ic_launcher.xml`, `ic_launcher_round.xml`, `values/ic_launcher_background.xml` | The white drop, transparent around it, with the pulse cut out, over the brand red `#a3132b`, for Android 8 and newer. 108 dp layers: 108, 162, 216, 324 and 432 px; the drop stays inside the 66 dp safe circle. The same layer is the monochrome layer of the themed icons of Android 13 (a test checks the safe zone and the hole of the pulse). The default Capacitor vector layers are removed. | Original work for Yawar (own), derived from `web/public/icon-maskable.svg` by `node scripts/build-icons.mjs --target android` | Own, all rights reserved by the project | 2026-12-11 |
| Android splash icon | `mobile/android/app/src/main/res/drawable/splash_icon.xml`, `values/colors.xml`, `values-night/colors.xml` | The isotype as a vector drawable (the drop and the pulse of `web/src/brand/Isotype.tsx`, scaled for the 288 dp icon area of the Android splash screen) on the colour of the page: `--bg` of the web app in light and dark, with the lighter mark of the dark screens. It replaces the 11 stretched splash bitmaps of the Capacitor template. | Original work for Yawar (own), drawn by hand from the isotype | Own, all rights reserved by the project | 2026-12-11 |
| Home illustration | `web/src/brand/HeroArt.tsx`, `web/src/pages/home.css` | Inline SVG for the visitor home page: the Yawar drop crowning an Andean stepped silhouette (four terraces), a pulse line along its base and a network node on each step. Decorative (`aria-hidden`), coloured only with design tokens so it follows the light and dark themes, explicit 480 x 400 size. The stepped title marker (`.home-section__title::before`) is CSS `clip-path`, same motif. | Original work for Yawar (own) | Own, all rights reserved by the project | 2026-12-10 |
| Icon library | `lucide-react` 1.89.0 (npm dependency of `@yawar/web`) | Stroke icons used through `web/src/ui/Icon.tsx`. Used so far: Info, CircleCheck, TriangleAlert, CircleX, X, CircleAlert, Inbox, Network, CalendarCheck, Snowflake, UserPlus, MapPin, Tent, UserRound, ShieldCheck, Download, Trash2, ClipboardCheck, Megaphone, Boxes, Truck, ClipboardList, UsersRound, Building2, SlidersHorizontal, ScrollText, UserSearch, History (role dashboards), Bell (the messages, in the header), Star (the preferred donation point of the list of points), CircleHelp (cold chain: a unit with no data). | Lucide Icons and Contributors, <https://lucide.dev> | ISC (Lucide Contributors); icons derived from Feather (Info, X, CircleX, CircleAlert, TriangleAlert, Download, Trash2) are MIT © Cole Bemis; both texts in `node_modules/lucide-react/LICENSE`; checked against its Feather list: Download and Trash2 are on it, so they are MIT; UserPlus, MapPin and the other icons in use are not on it, so they are ISC | Added 2026-12-10 |
| Display font | `@fontsource-variable/bricolage-grotesque` 5.3.0 | Bricolage Grotesque, headings and wordmark. | The Bricolage Grotesque Project Authors, <https://github.com/ateliertriay/bricolage>; packaged by Fontsource | SIL OFL 1.1 (`package.json` and `LICENSE` of the package) | Added before 2026-12-10 |
| Text font | `@fontsource-variable/atkinson-hyperlegible-next` 5.3.0 | Atkinson Hyperlegible Next, body text. | The Atkinson Hyperlegible Next Project Authors, <https://github.com/googlefonts/atkinson-hyperlegible-next>; packaged by Fontsource | SIL OFL 1.1 (`package.json` and `LICENSE` of the package) | Added before 2026-12-10 |

## App icons

`scripts/build-icons.mjs` draws the launcher icons from `web/public/icon-maskable.svg`, the only source. The output is
deterministic (the same bytes on every run), so a change of the icons shows up in a pull request and nowhere else.

```bash
node scripts/build-icons.mjs                       # desktop/build/icon.ico and icon.png
node scripts/build-icons.mjs --target android      # mobile/android/app/src/main/res/mipmap-*/ic_launcher*.png
node scripts/build-icons.mjs --out /some/folder    # elsewhere, for a look
```

The rasteriser is `@resvg/resvg-js` 2.6.2 (MPL-2.0, a Rust renderer with prebuilt binaries), a development dependency of
the repository root: it runs only when icons are generated and nothing of it is in an app or the web build. The Android
mode writes into `mobile/android`; `scripts/build-icons.test.mjs` fails when a committed Android icon differs from what the
script draws.

No photographs are shipped yet.
