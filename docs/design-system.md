# Yawar design system

Internal reference for the web client. Source of truth: `web/src/tokens.css` (values) and
`web/src/theme.ts` (theme switching). If this page and those files disagree, the files win; fix the page.

## 1. Principles

| Principle | Rule |
|---|---|
| Blood-red accent | `--accent` family is the single brand colour; status colours are separate (section 5). |
| WCAG 2.2 AA | Text pairs >= 4.5:1; form-control borders (`--border-strong`) and focus ring (`--focus`) >= 3:1. |
| Mobile-first | Design at 360 px, then 768, 1024 and 1440 px. |
| Touch targets | Interactive elements are at least 44 x 44 px. |
| Reduced motion | Honour `prefers-reduced-motion`: implemented in `styles.css` (`@media (prefers-reduced-motion: reduce)`). |
| Self-hosted fonts | Fonts ship with the app (no third-party CDN); see section 3. |
| Spanish UI | Copy in Spanish, e.g. "Reservar cita"; code and docs in English. |

## 2. Colour tokens

Light is the default (`:root`). Dark applies when the user prefers dark and has not forced light, or when
`data-theme="dark"` is set. "Must meet" is the pair the design requires (>= 4.5:1 text, >= 3:1 non-text).
Measured ratios are not recorded here (pending).

| Token | Light | Dark | Purpose | Must meet |
|---|---|---|---|---|
| `--bg` | `#f1f2ee` | `#14101c` | Page background | `--text`, `--text-muted` |
| `--surface` | `#ffffff` | `#1d1828` | Cards, panels | `--text`, `--text-muted` |
| `--surface-raised` | `#ffffff` | `#272133` | Modals, menus | `--text` |
| `--text` | `#221b33` | `#f3eff8` | Body text | `--bg`, `--surface` (4.5:1) |
| `--text-muted` | `#5b5470` | `#b9b1c9` | Secondary text | `--bg`, `--surface` (4.5:1) |
| `--accent` | `#a3132b` | `#c8203d` | Filled accent (buttons) | `--on-accent` text (4.5:1) |
| `--accent-hover` | `#7c0d20` | `#a3132b` | Hover of filled accent | `--on-accent` (4.5:1) |
| `--accent-text` | `#a3132b` | `#ff8d9b` | Accent-coloured text and links | `--bg`, `--surface` (4.5:1) |
| `--accent-text-hover` | `#7c0d20` | `#ffb3bc` | Hover of accent text | `--bg`, `--surface` (4.5:1) |
| `--on-accent` | `#ffffff` | `#ffffff` | Text on `--accent` | `--accent`, `--accent-hover` |
| `--border` | `#d9d6df` | `#3b3450` | Decorative dividers | none (decorative only) |
| `--border-strong` | `#7a7390` | `#8b82a3` | Form-control borders | `--bg`, `--surface` (3:1) |
| `--focus` | `#1f5fbf` | `#7fb2ff` | Focus ring | `--bg`, `--surface` (3:1) |

## 3. Typography

| Token | Value | Use |
|---|---|---|
| `--font-display` | `'Bricolage Grotesque Variable'`, `'Bricolage Fallback Arial'`, `'... Roboto'`, `'... DejaVu'`, `'Arial Narrow'`, `sans-serif` | Headings |
| `--font-text` | `'Atkinson Hyperlegible Next Variable'`, `'Atkinson Fallback Arial'`, `'... Roboto'`, `'... DejaVu'`, `system-ui`, `sans-serif` | Body and UI |
| `--step--1` | `0.875rem` | Captions, helper text |
| `--step-0` | `1.0625rem` | Body |
| `--step-1` | `1.3125rem` | Subheadings |
| `--step-2` | `1.75rem` | Section headings |
| `--step-3` | `2.5rem` | Page titles |
| `--measure` | `38rem` | Maximum line length |

### Fallback faces

The web fonts swap in (`font-display: swap`). So that the swap does not move the layout, `tokens.css` declares, for each web
font, one `@font-face` family per common system sans, each with its own `size-adjust`, `ascent-override`, `descent-override`
and `line-gap-override`. A face whose `local()` fonts are missing is skipped by the browser, so the first installed one applies:

| System font | Where | `local()` names | Bricolage `size-adjust` (wdth 75-84 / 85-94 / 95-100) | Atkinson `size-adjust` (regular / bold) |
|---|---|---|---|---|
| Arial, Liberation Sans, Arimo | Windows, macOS, iOS, Linux, ChromeOS | Arial, ArialMT, Liberation Sans, Arimo, Arimo Regular (and Bold) | 80% / 89% / 100% | 98.9% / 98.7% |
| Roboto | Android, ChromeOS | Roboto, Roboto Regular, Roboto Bold (the bold faces also try Roboto and Roboto-Regular) | 84.7% / 94.3% / 105.9% | 97.8% / 104.6% |
| DejaVu Sans | minimal Linux | DejaVu Sans, DejaVu Sans Bold | 67.7% / 75.3% / 84.6% | 87.3% / 83.5% |

Helvetica Neue and San Francisco have no face: macOS and iOS also have Arial, and numbers for fonts that cannot be measured
here would be guesses; they use the generic fallback.

Derivation:

- **Average advance.** The width of each Spanish letter (a-z and n with tilde) in the font, weighted by its frequency in
  Spanish text, in em. It was measured in Chromium with a throwaway script (not in the repository) that loads the font
  files and reads the width of each letter at 1000 px. Regular / bold: Arial (Arimo) 0.4875 / 0.5282, Roboto 0.4929 / 0.4986,
  DejaVu Sans 0.5525 / 0.6242. Atkinson (regular / 700): 0.4843 / 0.5160. Bricolage at its instances: 0.4405 and 0.4180
  (wght 800, wdth 80, opsz 39 and 68), 0.4788 (wght 700, wdth 88, opsz 28), 0.5397 (wght 700, wdth 100, opsz 28).
- **`size-adjust`.** The first version measured the web fonts against Arial (Bricolage 0.80, 0.89 and 1.00; Atkinson 0.989
  regular and 0.987 bold) and was checked with CLS 0. The other rows are those values times (Arial advance / font advance),
  with the font's regular advance for Atkinson regular and the bold one for Bricolage (display text is bold) and Atkinson bold.
  Bricolage has three faces because its width depends on `font-stretch` (the hero h1 is `wdth` 80).
- **`ascent-override`, `descent-override`.** The web font's hhea ascent and descent (Bricolage 0.930 / 0.270 em, Atkinson
  0.984 / 0.316 em) divided by `size-adjust`; they replace the system font's own, so the line height does not depend on
  which system font is used. `line-gap-override` is 0, as in the web fonts.
- **Sources of the measured fonts.** Arimo (the Arial-metric font of Linux and ChromeOS; same advances as Arial) and Roboto
  from the `@expo-google-fonts/arimo` and `@expo-google-fonts/roboto` 0.4.3 packages (Google Fonts distribution, SIL Open Font
  License 1.1; Roboto is Apache-2.0 in its Android distribution), downloaded to a temporary directory outside the repository
  only to measure, not committed. DejaVu Sans from the Ubuntu package `fonts-dejavu-core` (Bitstream Vera / DejaVu licence).
  The web fonts from `@fontsource-variable` (SIL OFL 1.1). Android's Roboto is a newer cut; its advances are the same to
  within a fraction of a percent, but it has not been measured on a device.
- **Variable Roboto.** Android 12 and later ship Roboto as one variable file that is not named "Roboto Bold". The bold faces
  therefore list `local('Roboto')` and `local('Roboto-Regular')` after the bold names: the variable file matches and the
  browser applies the weight of the face to it, with the same `size-adjust` (its advances are those of the static cut to
  within a fraction of a percent). Likewise Arimo is also found by its regular names (`Arimo Regular`, `Arimo-Regular`).
  This was not checked on a device.
- **Not covered.** A machine with none of these fonts uses the generic sans and the swap may shift the layout.

## 4. Spacing, radii, shadows, motion

| Group | Tokens |
|---|---|
| Spacing | `--space-1` 0.25rem · `-2` 0.5rem · `-3` 0.75rem · `-4` 1rem · `-5` 1.5rem · `-6` 2rem · `-7` 3rem · `-8` 4rem |
| Radii | `--radius-sm` 0.25rem · `--radius-md` 0.5rem · `--radius-lg` 1rem · `--radius-full` 9999px |
| Motion | `--duration-fast` 120ms · `--duration-base` 200ms · `--duration-slow` 400ms · `--ease-standard` `cubic-bezier(0.3, 0.7, 0.2, 1)` |

| Shadow | Light | Dark |
|---|---|---|
| `--shadow-1` | `0 1px 2px rgb(34 27 51 / 0.08)` | `0 1px 2px rgb(0 0 0 / 0.4)` |
| `--shadow-2` | `0 4px 12px rgb(34 27 51 / 0.1)` | `0 4px 12px rgb(0 0 0 / 0.45)` |
| `--shadow-3` | `0 12px 32px rgb(34 27 51 / 0.16)` | `0 12px 32px rgb(0 0 0 / 0.55)` |

| Overlay | Light | Dark |
|---|---|---|
| `--scrim` | `rgb(0 0 0 / 0.6)` | `rgb(0 0 0 / 0.7)` |

`--scrim` is the backdrop behind modal dialogs (`Modal`).

Breakpoints (360/768/1024/1440) are a design rule; no breakpoint tokens exist in `tokens.css` yet.

## 5. Status colours

Each status has a solid colour (icons, borders) and a background/foreground pair (banners, badges).
Never convey status by colour alone: add an icon and text.

| Status | Token | Light | Dark |
|---|---|---|---|
| Success | `--success` / `-bg` / `-fg` | `#1c7c3e` / `#dcf2e3` / `#14532d` | `#5fc47f` / `#12301f` / `#8fe0a8` |
| Warning | `--warning` / `-bg` / `-fg` | `#b86e00` / `#f3d8a0` / `#6b3f00` | `#e0a63a` / `#3a2a08` / `#f3d8a0` |
| Danger | `--danger` / `-bg` / `-fg` | `#a3132b` / `#fbe3e6` / `#8a0f23` | `#ff8d9b` / `#3d1119` / `#ffb3bc` |
| Info | `--info` / `-bg` / `-fg` | `#1f5fbf` / `#dce9fb` / `#0f3f8a` | `#7fb2ff` / `#10284d` / `#a9ccff` |

Contrast pair to meet: `-fg` on `-bg` (4.5:1).

## 6. Legacy aliases

Defined at the end of `:root` so existing screens keep working.

| Legacy | Maps to | Replace with |
|---|---|---|
| `--ink` | `--text` | `--text` |
| `--vein` | `--text-muted` | `--text-muted` |
| `--crimson` | `--accent` | `--accent` (or `--accent-text` for text) |
| `--mist` | `--bg` | `--bg` |
| `--sheet` | `--surface` | `--surface` |
| `--rule` | `--border` | `--border` |
| `--radius` | `--radius-md` | `--radius-md` |

Retirement plan (proposed): new code never uses aliases; each screen is migrated when it is touched or
when the base components replace it; once a search for the legacy names returns no results, delete the
alias block in one change.

## 7. Switching theme

`web/src/theme.ts` exposes:

| Export | Behaviour |
|---|---|
| `ThemePreference` | `'light' \| 'dark' \| 'system'` |
| `THEME_STORAGE_KEY` | `'yawar.theme'` |
| `getThemePreference()` | Returns the stored choice; `'system'` if unset, invalid or storage blocked |
| `applyStoredTheme()` | Called in `main.tsx` before the first render: sets `data-theme` from the stored choice; no-op for `'system'` |
| `setThemePreference(pref)` | Sets `data-theme` on `<html>` (removed for `'system'`), updates the theme-color metas and persists the choice |
| `THEME_COLORS` | The `--surface` value of each theme (`#ffffff`, `#1d1828`): the browser chrome colour |

```ts
import { setThemePreference } from './theme';
setThemePreference('dark'); // 'light' | 'dark' | 'system'
```

`index.html` ships two `theme-color` metas (light and dark, selected by `prefers-color-scheme`) with the `--surface`
colours, i.e. the header colour. An explicit light or dark choice sets both metas to that colour (so a dark OS with a
forced light theme still gets a light browser bar); `'system'` restores the media-based defaults. The values come from
`THEME_COLORS` and a test keeps them equal to the tokens.

The saved theme is applied at startup by `applyStoredTheme()` (no inline script, to keep the CSP strict).

### Theme selector

`ThemeToggle` (`web/src/ui/ThemeToggle.tsx`) is rendered at the end of the header `nav` in `App.tsx`, for
anonymous and signed-in users. It is a round icon button (YAW-260): an inline SVG sun that turns into a moon,
after web.dev's "Building a theme switch component". A click switches between light and dark and calls
`setThemePreference()`, so the choice applies at once and persists.

- Until the first click nothing is stored: the theme follows the operating system, and so does the icon (the
  button listens to `prefers-color-scheme`). After a click the choice is explicit; the button does not offer
  "system" again (`setThemePreference('system')` still exists for code).
- It is a toggle button named "Tema oscuro" with `aria-pressed`; the `title` says what a click does ("Cambiar a
  tema claro" / "Cambiar a tema oscuro"). The SVG is decorative (`aria-hidden`).
- The icon state comes from `data-mode` on the button, not from `<html data-theme>`, so it is also right when the
  theme is the system's.
- 44 x 44 px target, global focus ring, colours from `--text` / `--accent-text`. The morph is animated only under
  `prefers-reduced-motion: no-preference`; otherwise the icon changes at once.
- e2e tests choose a theme with `chooseTheme(page, 'Claro' | 'Oscuro')` from `web/e2e-mock/themeToggle.ts`.

Only the theme choice is stored in `localStorage` (key `yawar.theme`); `'system'` removes the key. No tokens
or personal data are stored. If storage is blocked, the choice applies for the session only.

## 8. Rules for new components

1. Use semantic tokens only; never hard-code a colour, shadow, radius or duration.
2. Text on a coloured surface uses its paired token (`--on-accent`, `--*-fg` on `--*-bg`).
3. Use `--accent-text`, not `--accent`, for accent-coloured text (it is adjusted for dark mode).
4. Visible focus ring with `--focus` on every interactive element; never remove outlines without a replacement.
5. Minimum 44 px touch target; layouts work from 360 px.
6. Motion uses the duration/easing tokens and is disabled under `prefers-reduced-motion`.
7. Verify both themes (light, dark forced, and system) before opening a PR.
8. Spanish labels; accessible names for icon-only controls.

## 8a. Brand and icons

### Isotype and logo

`Isotype` (`web/src/brand/Isotype.tsx`) is a blood drop with a pulse line cut out of its body ("yawar" is blood in
Kichwa; the pulse is the living network that carries it). `Logo` (`web/src/brand/Logo.tsx`, sizes `sm`, `md`, `lg`) is the
isotype plus the "Yawar" wordmark.

- The mark is one shape in one colour (`currentColor`). On the page it uses `--accent-text` (so it is readable in dark
  mode and matches the favicon); the wordmark uses `--text`. On an accent background use `--on-accent`.
- Without `title` the isotype is decorative (`aria-hidden`); with `title` it is an image named by it. The `Logo` already
  carries the word "Yawar", so its mark is decorative.
- Clear space: at least half the width of the drop on every side. Minimum size: 16 px for the isotype alone and 80 px
  wide for the full logo. Do not rotate, stretch or recolour it outside the tokens.
- `web/public/favicon.svg` and `web/public/icon-maskable.svg` repeat the geometry with literal hexes (an SVG file
  cannot read CSS tokens). `tokens.contrast.test.ts` fails if those hexes or the `theme-color` metas drift from `tokens.css`.
  Keep the geometry in sync with `Isotype.tsx` by hand.

### Icons

- Only `lucide-react`, imported by name one by one (`import { CalendarDays } from 'lucide-react'`) and rendered through
  `<Icon icon={CalendarDays} />`. Never import the whole library or a subpath, never load icons from a CDN.
- Sizes: 16 (inline with small text), 20 (default, next to body text and in buttons), 24 (standalone glyph). Stroke width
  and colour (`currentColor`) are fixed by `Icon`.
- An icon is decorative (`aria-hidden`) unless it has a `label` (an empty label is decorative too). Meaning must also be
  in text: an icon-only control gets its accessible name on the `<button>` (`aria-label`), not on the icon.
- Inside a `Button`, pass `icon={<Icon icon={X} />}`: the `.ui-button__icon` rule leaves `.ui-icon` alone, so the
  outline keeps `fill: none` and its size (an e2e test checks it in a browser).
- Register each new icon in `ASSETS.md` (check its licence line) and in `ICONS_IN_USE` (`web/src/ui/iconsInUse.ts`); a
  test fails when that list and the `lucide-react` imports differ. The design system page renders the list.
- The build ships `third-party-licenses.txt` with the Lucide and font licences (see `ASSETS.md`).

### Illustrations and motifs

- `HeroArt` (`web/src/brand/HeroArt.tsx`) is the illustration of the visitor home page. It is decorative
  (`aria-hidden`), coloured only with design tokens (so it follows the light and dark themes) and has an explicit
  `viewBox` and size, so the browser reserves its space and the page does not shift while it loads.
- The stepped section marker (`.home-section__title::before`, a `clip-path` of three terraces) is decorative and only
  goes before `h2` section titles. Do not use it on other headings or as a bullet.
- Register every new illustration in `ASSETS.md` (author, licence, date) in the same pull request.
- The page footer (`web/src/brand/SiteFooter.tsx`) is the site's `contentinfo` landmark. `App` renders it as a sibling of
  `<main>` on every route, once the session is known; the sign-up and sign-in links appear only for a visitor. Never put a
  `<footer>` inside `<main>`: it would lose its landmark role.
- Page calls to action must not repeat the names of the header controls ("Crear cuenta", "Iniciar sesión"): every link
  and button on a screen keeps a unique accessible name. Do not promise in a call to action what the app cannot show yet.

## 9. Components

Base components live in `web/src/ui/` (exported from `index.ts`); their styles are in `ui/ui.css`, which
`main.tsx` imports after `styles.css` so they win over the legacy element rules.

| Component | Status |
|---|---|
| Button, ButtonLink | implemented |
| Field, TextInput, Select | implemented |
| Card | implemented |
| Alert | implemented |
| Table | implemented |
| Modal | implemented |
| EmptyState | implemented |
| LoadingState, Skeleton | implemented |
| ErrorState | implemented |
| Icon | implemented (section 8a) |
| RouteErrorBoundary | implemented (section 10) |

Rule: every screen has loading, empty and error states built with these components (`LoadingState` or
`Skeleton` while fetching, `EmptyState` or the `Table` `emptyMessage` when there is no data, `ErrorState`
when the request fails). Do not hand-roll spinners or "no data" messages.

### Button and ButtonLink

`<Button variant size icon loading>` and `<ButtonLink to ...>` (a react-router `Link` styled as a button).

| Prop | Values | Notes |
|---|---|---|
| `variant` | `primary` (default), `secondary`, `ghost`, `danger` | |
| `size` | `md` (default), `lg` | Both at least 44 x 44 px |
| `icon` | node | Decorative; wrapped in `aria-hidden` |
| `loading` | boolean | Button only. Shows a spinner, sets `aria-busy` and `aria-disabled="true"` and ignores clicks |
| `type` | `button` (default), `submit`, `reset` | Never submits by accident |

Accessibility contract: a loading button is not natively disabled, so it keeps keyboard focus and screen
readers keep announcing it; the `disabled` prop does disable it natively. Hover styles apply only to enabled
buttons. The focus ring comes from the global `:focus-visible` rule.

### Field, TextInput and Select

`<TextInput label hint error required ...input props>` and `<Select label hint error required>` wrap the
generic `<Field>`, which takes a render function that receives the control props.

- `label` is always visible and bound with `htmlFor`; `required` adds a visible "(obligatorio)" and the `required` attribute.
- `hint` and `error` get ids and are linked through `aria-describedby`. A consumer `aria-describedby` is
  kept and appended after them.
- `error` sets `aria-invalid="true"` and is rendered with `role="alert"` so it is announced.
- `id` is generated with `useId()` when omitted; refs and native props are forwarded.

### Card

`<Card as heading headingLevel footer>`: `as` is `div` (default), `section` or `article`; the latter two are
labelled by the heading (`aria-labelledby`). `headingLevel` (2 to 6, default 2) must fit the page outline.
The heading uses the display font. `headingProps` sets extra attributes on the heading element, e.g.
`aria-describedby` so heading navigation also announces a description or a badge; `id` and `className` stay with
the Card.

### Alert

`<Alert tone title live onDismiss>` with `tone` `info` (default), `success`, `warning` or `danger`.

- By default (`live` true) `danger` and `warning` use `role="alert"` (assertive); `info` and `success` use
  `role="status"` (polite). Use that for a message that appears after an action.
- `live={false}` renders no role: a static notice that is already on the page when it loads (for example the
  incomplete-profile notice, which carries links and buttons). Screen readers read it in page order instead of
  announcing it on load.
- Each tone has its own icon shape, so meaning never depends on colour alone (WCAG 1.4.1).
- `onDismiss` adds a "Cerrar aviso" button (44 x 44 px, with an accessible name).
- `ref` and `tabIndex` are forwarded to the root so a screen can focus an alert after a failed action.

### Table

`<Table caption columns rows getRowKey ...>`: generic over the row type. Wraps a native `<table>` in a scroll region.

| Prop | Values | Notes |
|---|---|---|
| `caption` | string (required) | Accessible description of the table and accessible name of the scroll region |
| `captionHidden` | boolean | Hides the caption visually; it stays available to assistive technology |
| `columns` | `TableColumn<Row>[]` | `key`, `header`, optional `render(row)`, `align` (`start`, `center`, `end`), `numeric` |
| `rows` | `Row[]` | |
| `getRowKey` | `(row) => string` | Stable React key per row |
| `rowHeaderKey` | column `key` | That column is rendered as `<th scope="row">` |
| `emptyMessage` | node | Shown in a single full-width cell when `rows` is empty; default "No hay datos para mostrar." |
| `className` | string | Added to the scroll region |

Accessibility contract:
- `caption` is required, so every table has a name; headers use `scope="col"`.
- The table sits in a wrapper with `overflow-x: auto`, `min-width: 0` and `max-width: 100%`: wide tables
  scroll inside it and the page never scrolls horizontally (360 px).
- Only when the table overflows (`scrollWidth > clientWidth`, tracked with a `ResizeObserver`) does the wrapper
  become a tab stop (`tabIndex={0}`) and a `role="region"` named by the caption, so keyboard users can scroll
  it (WCAG 2.1.1). A table that fits adds no tab stop and no region landmark.
- Ancestors that are flex or grid items need `min-width: 0`, otherwise they grow with the table and it never overflows.
- Without `ResizeObserver` (jsdom) the size is measured once on mount.
- `key` of a column without `render` must be a property of the row; with `render` it can be any unique string.
  `rowHeaderKey` is limited to the keys of `columns`.
- `numeric` columns are right-aligned with tabular figures unless `align` overrides it.
- Without `render`, a cell shows `String(row[key])` (empty for `null`/`undefined`).

```tsx
<Table
  caption="Mis citas"
  rowHeaderKey="date"
  getRowKey={(a) => a.id}
  rows={appointments}
  columns={[
    { key: 'date', header: 'Fecha' },
    { key: 'center', header: 'Centro' },
    { key: 'units', header: 'Unidades', numeric: true },
  ]}
/>
```

### Modal

`<Modal open onClose title description footer>` built on the native `<dialog>` opened with `showModal()`.

| Prop | Values | Notes |
|---|---|---|
| `open` | boolean | Owned by the parent |
| `onClose` | `() => void` | Called on Esc, backdrop click and the "Cerrar" button |
| `title` | node | Rendered as `<h2>`; labels the dialog (`aria-labelledby`) |
| `description` | node | Optional; linked with `aria-describedby` |
| `footer` | node | Action buttons at the end of the dialog |
| `children` | node | Body content |
| `className` | string | |

Accessibility contract:
- The parent owns `open`: Esc (the `cancel` event is prevented) and backdrop clicks only call `onClose`; the
  dialog closes when the parent sets `open` to false. If the browser closes the dialog by itself (for example a
  second Esc while the parent ignored the first), the Modal releases the scroll lock, restores focus and calls
  `onClose`; the parent must then set `open` to false to keep its state consistent.
- Native modal behaviour keeps Tab within the dialog content (browser UI stays reachable) and makes the rest of
  the page inert. Initial focus is on the "Cerrar" button (the first focusable element); it has the accessible name "Cerrar".
- A backdrop click closes only when the press and the release both happened on the backdrop, so dragging a text
  selection out of the panel does not close it.
- Nested modals: Esc, backdrop and close events of the inner modal never close the outer one.
- Focus returns to the element that opened the dialog when it closes (or the Modal unmounts), if it is still in the DOM.
  This also holds when the Modal is mounted already open under React StrictMode.
- While at least one modal is open, `body` has the `ui-modal-open` class, which sets `overflow: hidden` (scroll
  lock). Sibling modals share a counter: the class is removed only when the last one closes.
- The backdrop colour is the `--scrim` token.
- Falls back to the plain `open` attribute where `showModal` is missing (jsdom).

```tsx
const [open, setOpen] = useState(false);
<Button onClick={() => setOpen(true)}>Cancelar cita</Button>
<Modal
  open={open}
  onClose={() => setOpen(false)}
  title="Cancelar cita"
  description="Esta acción no se puede deshacer."
  footer={<Button variant="danger" onClick={confirm}>Confirmar</Button>}
/>
```

### EmptyState

`<EmptyState title description action illustration>`: shown when a request succeeded but there is nothing to list.

| Prop | Values | Notes |
|---|---|---|
| `title` | node | Required; short statement |
| `description` | node | Optional detail |
| `action` | node | Call to action, usually a `Button` or `ButtonLink` |
| `illustration` | node | Decorative; wrapped in `aria-hidden`. Without it a decorative `Inbox` icon is shown |
| `headingLevel` | `2`, `3` or `4` | Renders the title as `<h2>`..`<h4>` so it joins the page outline; default is a `<p>` |
| `className` | string | |

Accessibility contract: static content with no live-region role (it is the result of a completed load, not
an event); meaning comes from the text, never from the illustration.

```tsx
<EmptyState
  title="Aún no tienes citas"
  description="Reserva tu primera donación."
  action={<ButtonLink to="/citas/nueva">Reservar cita</ButtonLink>}
/>
```

### LoadingState and Skeleton

`<LoadingState label>` shows a spinner and a visible label (default "Cargando…"). `<Skeleton width height>`
is a placeholder block (width defaults to full, height to one line of text).

- `LoadingState` has `role="status"` (polite) and its spinner is `aria-hidden`. A status region that is mounted
  together with its text is not reliably announced by screen readers: a page that needs an announcement keeps a
  persistent `role="status"` region in the DOM and swaps its text instead.
- `Skeleton` is `aria-hidden`: pair it with a `LoadingState` or a status message so screen readers still hear that content is loading.
- Both accept `className`; `Skeleton` takes CSS lengths such as `"60%"` or `"8rem"`.

```tsx
if (query.isPending) return <LoadingState label="Cargando tus citas…" />;
// or, for a layout-preserving placeholder:
<Skeleton width="60%" height="1.5rem" />
```

### ErrorState

`<ErrorState title detail onRetry>`: shown when a request fails.

| Prop | Values | Notes |
|---|---|---|
| `title` | node | Default "No pudimos cargar la información" |
| `detail` | node | Optional explanation |
| `onRetry` | `() => void` | When set, renders a secondary "Reintentar" `Button` that calls it |
| `headingLevel` | `2`, `3` or `4` | Renders the title as `<h2>`..`<h4>`; default is a `<p>` |
| `className` | string | |

It shows a decorative `CircleAlert` icon above the title. Accessibility contract: `role="alert"` (assertive), so the failure is announced when it appears; the retry
button is a regular `Button` (44 x 44 px, global focus ring).

```tsx
if (query.isError) return <ErrorState onRetry={() => query.refetch()} />;
```

## 10. Internal page

`/design-system` (`web/src/pages/DesignSystem.tsx`) shows every token and base component in each state, with
sample data only. It is for the team: it is not linked from the navigation, it needs no sign-in, it asks
search engines not to index it (`<meta name="robots" content="noindex">` while mounted, plus
`Disallow: /design-system` in `web/public/robots.txt`) and it is loaded on demand (`React.lazy`), so it is
not part of the main bundle.

Rule: every lazy route is wrapped in `RouteErrorBoundary` + `Suspense`. A failed chunk download then shows
an error state with "Reintentar" (it reloads the page, because `React.lazy` caches the rejected import)
instead of a blank app.

Add lazy routes with `lazyRoute(() => import('./pages/X'), 'X')` in `App.tsx`: the first argument loads the module and
the second is the name of the exported page component. Call it at module scope, never inside a component, so each page
keeps a stable identity. It already wraps the page in `RouteErrorBoundary` + `Suspense`. Keep the landing page (`Home`)
eager: it is the LCP.

When you add or change a component, add its states to the page. The end-to-end suite
(`web/e2e-mock/designSystem.mock.spec.ts`) opens it at 360, 768, 1024 and 1440 px and checks, in a real
browser, that there is no horizontal page scroll, that axe finds no serious or critical WCAG 2.2 A/AA
violation in the light and the dark theme (also with the Modal open), that the Modal handles focus, Esc,
backdrop and scroll lock, that the scrolling Table is keyboard reachable and that every control is at least
44 x 44 px. The helper `expectNoSeriousA11yViolations(page)` in `web/e2e-mock/a11y.ts` is reusable: call it
on every screen of every new e2e scenario.

## 11. Dashboards

Every role has a dashboard built from base components: `Card`, `Icon`, `EmptyState`, `LoadingState`, `ErrorState`
and `Alert`. The code is in `web/src/pages/dashboard/`.

| Piece | Role |
|---|---|
| `dashboardConfig.ts` | The one typed list, role -> cards (`title`, `description`, `icon`, optional `to`), and the h1 of each role |
| `RoleDashboard.tsx` | `DashboardPage` (h1 and "Hola, {name}."), `CardGrid`, `RoleDashboard` and `StaffDashboard` (`/staff`) |
| `dashboard.css` | Tokens only; cards flow from one column at 360 px |

Rules:
- A card with `to` is a link: the title (the h2) is the link, so its name is the plain task name, and a stretched
  `::after` makes the whole card the target (at least 44 px). A card without `to` is a task whose screen is not built
  yet: plain title, dashed flat card and a text badge "Próximamente", never a link or a button. Never link to a route
  that does not exist (a test in `App.test.tsx` opens every `to`) and never show invented counts or statistics.
- The h1 is "Portal del donante" for the donor and "Panel de ..." for each staff role. A user with several staff roles
  gets "Portal del personal" with one `h2` group per role (fixed order) and the card titles as `h3`.
- Cards are not list items, so a page keeps a single list of its own (the donor's consents).
- To add a task, add a card to the config; when its screen ships, add `to` and the route in `App.tsx`.
- Trade-off of the stretched link: the `::after` covers the card, so the text of a linked card cannot be selected with
  the mouse. We accept it: the cards are short task names, and the whole card as one 44 px target matters more.
- A "Próximamente" card describes its heading with `aria-describedby` (description and badge), so heading navigation
  announces the state; `TaskCard` passes it to `Card` with `headingProps`.
- The incomplete-profile notice of the donor is a persistent notice with three controls, not a status change, so it is
  an `<Alert live={false}>` (static, no role).
- Role -> cards follow the story text: the unit history (HU-38) and recording units (HU-18) are logistics stories, the
  auditor has the audit log (HU-34) and the personal-data access check (HU-39), and campaigns (HU-23) are launched
  automatically, so recruitment only follows them.

Open questions for YAW-DOC (the documents disagree or are silent; the cards follow the story text):
- `GET /audit/access` is listed for the administrator in services.md, but HU-39 is an auditor story.
- HU-34 (audit log) has no operation in the 27-operation REST surface, so the auditor's card has no endpoint to call.
- Jira YAW-238 says recruitment and the administrator manage donation points; services.md lists recruitment only, and
  the administrator panel has no points card.

## 12. Donor screens

Profile, edit profile, consents, export, delete account and sign-up are built with `Button`/`ButtonLink`, `Field`,
`TextInput`, `Select`, `Card`, `Alert`, `LoadingState` and `ErrorState`. Their layout is in
`web/src/pages/donor.css` (tokens only). Rules that came out of the restyle:

- Page frame: `<div className="donor-page">` (one column, the grid gap sets the rhythm). The h1 keeps focus on arrival.
- Copy that was added (everything else is unchanged): the `ErrorState` titles "No pudimos cargar tu perfil" (profile
  and edit-profile screens) and the `ErrorState` default "No pudimos cargar la información" (consents screen).
- Progressive profile (RF-03, RN-11; the contract of `PUT /donors/me` says "Nothing is mandatory to save"): the edit form
  never blocks a save for a missing field. Birth date and sex carry the hint «Necesario para registrar una
  donación.» (linked with `aria-describedby`) and are **not** `required`, natively or by ARIA; a donor who signed up with
  Google can save only a phone, only the point, or nothing. Only the format of what was typed is checked (a date that
  does not exist or is in the future, weight, phone, Telegram), and an empty birth date or sex travels as `null`, never
  `''`. A date control with a partial or impossible entry reports `''` too, but with `validity.badInput`: that is an
  error («Escribe una fecha válida.», with focus), never a null that would wipe the stored date. The server stays the
  authority on what it accepts. The birth date has `autoComplete="bday"`. Control ids are the
  field names, so the error id is `<name>-error` and the hint id `<name>-hint`.
- Layout change: on the profile screen the actions (edit, consents, export) sit below the profile data, and
  "Eliminar mi cuenta" is a `danger` `ButtonLink`.
- Radio buttons and checkboxes use `.choice` (`.choice--check` for a checkbox). The native input stays visible
  (about 1.25 rem, `accent-color: var(--accent-text)`) and the label stretches over the rest of the row, so the whole
  row is the target (at least 44 px). Keyboard focus is drawn on the row
  (`.choice:has(.choice__input:focus-visible)`, with the native outline as the fallback where `:has` is not supported)
  and the checked state is the browser's own, so it also works in `forced-colors: active`. Never hide a native
  control with `opacity: 0`: it removes the focus indicator (WCAG 2.4.7) and the state in forced-colors mode.
- One live region per form: a form with a summary (`<Alert tone="danger">Revisa los campos…</Alert>`) passes
  `announceError={false}` to its `Field`, `TextInput` and `Select` so the field errors have no `role="alert"`; they stay
  linked with `aria-describedby` and `aria-invalid`. A form without a summary (sign-up) keeps the per-field alerts.
- A message that appears after an action goes in a live region that is already on the page
  (`<div className="donor-live" role="status">` with `<Alert live={false}>` inside); a failure is an `<Alert tone="danger">`.
  `Alert` accepts `ref` and `tabIndex` so a screen can move the focus to a failure (delete account); that alert uses
  `live={false}` because the focus move is what announces it, once.
- The irreversible-deletion warning is a static `danger` Alert with its own heading outline; it does not announce on load.
- The legacy rules in `styles.css` that only these screens used are gone. What remains is for the header, the role
  guard and the home page (`button`, `.button`, `button.secondary`, the hand-written `[role='alert']` box).

### Donation points (`/donor/points`, HU-06, YAW-238)

`web/src/pages/DonorPoints.tsx` (logic in `pointsView.ts`, layout in `points.css`). Read-only for staff; a donor books from
here (next section, YAW-239).

- Who: the API lets any signed-in user read the points, so the route is open to the donor and to every staff role
  (`RequireRole`); the way back goes to `/donor` or `/staff`. A visitor is asked to sign in.
- Data: `GET /api/v1/donation-points?page&size=20` through `listDonationPoints` (`@yawar/shared`), as an infinite query
  with `hasNext` ("Cargar más"; the focus moves to the first point it adds, or to the message that says why there is none:
  the load failed, or the page held only points already shown). The data is fresh for 30 s, and a retry waits the
  `Retry-After` of the gateway (at most 10 s). "Actualizado hace N s." shows the largest `X-Data-Age` of the pages.
- One `<article>` per point in a list: h2 name, "Fijo" or "Temporal" (with its validity dates), address, the weekly schedule
  as a description list ("Lunes a jueves: 08:00 a 12:00") and the free slots by day: plain text rows for staff, buttons for
  the donor role (next section). Weekday ranges and day labels start with a capital. The type and "Sin cupos" are words,
  never colour alone.
- Time: slots arrive as UTC instants; days and hours are always shown in America/Guayaquil (`guayaquilTime.ts` of
  `@yawar/shared`, explicit `timeZone`), whatever the device zone. A slot at 00:00Z is 19:00 of the day before.
- "Ver en el mapa" is a plain https link to OpenStreetMap with the coordinates (no map script, no third-party code),
  `target="_blank" rel="noopener noreferrer"`, and its name says it opens a new tab.
- States: `LoadingState`, `EmptyState` ("Aún no hay puntos de donación abiertos."), `ErrorState` with "Reintentar" for a
  failure that may pass (the message branches on the problem code, e.g. `busy-try-again`), "Ingresar de nuevo" on 401.
- Tests: `web/e2e-mock/points.mock.spec.ts` serves the fixtures of `@yawar/shared/testing`, which
  `shared/src/appointments.contract.test.ts` validates against `contracts/ms-appointments.openapi.yaml`. The mock reads
  `page` and `size` and answers 400 `invalid-request` for a size outside 1 to 50, like the gateway. It also checks reflow
  at 320 px and the text spacing of WCAG 1.4.12.

### Preferred donation point (`/donor/profile/edit`, `/donor/profile`, `/donor/points`, RF-09, HU-04, YAW-248)

The donor chooses the point they usually donate at. Code: `preferredPointView.ts` (texts and states), `usePointCatalog.ts`
(`usePointCatalog`: every open point, for the selector; `useSavedPoint`: one point by its id, for the read view), `@yawar/shared/preferredPoint` (all pages, the choices,
the order), the field in `profileForm.ts`, the selector in `DonorProfileEdit.tsx`, the line in `DonorProfile.tsx` and the mark
in `DonorPoints.tsx`. Contract: `PUT /donors/me` takes the whole profile with `If-Match` ("a field left out or null is
cleared"), so the form always sends the point it holds (the id, or `null` for «Sin preferencia»); `GET /donors/me` returns only
`preferredPointId`, never a name.

- Selector: a native `Select` labelled «Punto de donación preferido», first option «Sin preferencia», then every open point as
  «Nombre · dirección» (all pages of `GET /donation-points`, 50 at a time). It is optional and never blocks saving: the
  progressive profile (RF-03, RN-11) asks for nothing to save: birth date and sex are needed only for the first donation.
- States, none of them blocking: loading is a note under the control («Cargando los puntos de donación…»); no open points is a
  note («Ahora no hay puntos de donación abiertos…»); a failed read is a static warning `Alert` (not a live region) with
  «Reintentar cargar los puntos», and the select keeps «Sin preferencia» and the saved point.
- The select never shows «Sin preferencia» while the form holds another point: a point the donor chose that a later read of the
  list no longer has stays as an option under the name it had when it was chosen («Nombre · dirección (ya no disponible)»,
  with a note), exactly as the saved one does.
- A saved point that is not listed (closed, a drive that ended) stays as an option: «Punto guardado (ya no disponible)», with
  a note. The API cannot name it (the list has open points only, and a closed one is 404), so no name is invented. While the
  list loads, or when it failed, the option is «Punto guardado». Saving another field sends the same id back.
- A 400 whose fields name `preferredPointId` (read from the top level or from `properties`, where the ms-donors schema puts
  them) is said at the field, and the focus moves there in a layout effect, once the error is in the page (so the control is
  read together with its message). The contract documents no check of the point (contracts/README.md, ms-donors questions).
- A 412 reloads the profile and keeps what the donor changed on top of the fresh version (`editedFields`): the typed text and the
  chosen point survive the reload, every field the donor did not touch shows what changed elsewhere, and the warning says
  «Mantuvimos los cambios que habías hecho». Saving again sends them with the new ETag. (Before, the form came back with only the
  server's values and the donor typed everything again.)
- Read view («Mi perfil»): the name and the address of the point from one `GET /donation-points/{id}` (never every page of the
  list), «Sin preferencia», «Punto guardado (ya no disponible)» when that read answers 404 (a closed point or a drive that
  ended), or «Punto guardado (no pudimos cargar su nombre)» for any other failure.
- «Puntos de donación»: for a donor the preferred point is listed first with «Tu punto preferido» (a star icon and the words,
  inside its card). A point that is not on the loaded pages is read by its id; a closed one (404) or a failed read is simply
  not shown. The mark is not a live region.
- Tests: unit and functional (`preferredPointView`, `DonorProfileEditPoint`, `DonorProfilePoint`, `DonorPointsPreferred`, in
  `shared` the catalog and the choices) and `web/e2e-mock/preferredPoint.mock.spec.ts`: choose, change, clear, a point that is
  no longer open, a refused point, 412 (the choice is kept), the read view with its one read, a failing selector that still
  saves, a Google donor with an empty profile who saves the point alone (one PUT whose members are all null but the point, and
  success), keyboard, axe in both themes and 320/360 px. The
  mock checks the PUT body and every profile it answers against `contracts/ms-donors.openapi.yaml`.

### Booking (`/donor/points`, HU-07, YAW-239)

Code: `pages/booking/` (`SlotPicker.tsx`, `BookingDialog.tsx`, `EligibilityNotice.tsx`, `bookingFlow.ts`, `bookingMessages.ts`,
`booking.css`); the API calls and the failure mapping are `@yawar/shared` (`appointments.ts`, `appointmentFailure.ts`,
`idempotencyKey.ts`). Booking takes three steps (RNF-13) and the test counts them:

1. **Choose.** Each free slot of a point is a `Button` (role donor only; staff keep text rows). Its name carries the verb, the day,
   the hour and the places: «Reservar el lunes 14 de diciembre a las 08:00, 3 cupos». The visible text ("08:00" and "3 cupos")
   is inside that name (WCAG 2.5.3).
2. **Confirm.** A `Modal` («Confirma tu reserva», `closeLabel` «Cerrar diálogo») shows point, address, day and hour (Ecuador
   time). Nothing is sent before «Confirmar reserva». The focus goes to that button.
3. **Read the result.** The same dialog says «Tu cita quedó reservada en …» in a persistent polite region and offers «Ver mis
   citas» (focused). Closing it puts the focus on the point and shows the same text on the page.

Rules the dialog follows:
- **One `Idempotency-Key` per intent**, made when the donor confirms, reused by every retry of that confirmation (also after
  the dialog was closed and opened again for the same slot), dropped on success, on a final answer and when she picks another
  slot. It lives in memory only (`createBookingIntents`); it is never written to the browser storage.
- **A second press is ignored** while the request is out, and the dialog cannot be closed meanwhile. Escape twice does not
  close it either: Chromium makes the second Escape one the page cannot cancel, so `Modal` shows the dialog again when the
  browser closes it and the parent still wants it open (`BookingDialog` has `key={slot id}`; e2e "Escape twice while the
  booking is in flight"). A 201 that arrives after the donor left the page is not lost: the queries are invalidated and the
  eligibility notice forgotten anyway.
- **Unknown outcome** (no answer, 503 exhausted): the appointment may exist, so closing the dialog (or following «Ver mis
  citas», offered as a second action) reads the points and the appointments again.
- **`Retry-After` above 10 s** is not waited for: the automatic repeats stop and the manual retry (same key) is offered.
- **`donor-not-ready` (409)** shows «Estamos preparando tu cuenta…» and repeats the same request up to three times after the
  `Retry-After` (clamped to 1 to 10 s); then a clear message and «Reintentar» with the same key. **503 `busy-try-again`**
  repeats up to twice the same way. **No answer** (network, timeout, 502, 504) is never repeated by itself: the message
  says the appointment may exist and that repeating is safe, and «Reintentar» sends the same key.
- **`slot-full` (409)**: «Ese cupo ya no está disponible.»; «Ver otros horarios» closes the dialog, reads the points again
  and moves the focus to a slot of the same day of the same point, else any slot of the point, else its title.
  **`already-booked`** explains and links to «Mis citas». **`not-eligible` (422)** says «Puedes donar desde el 4 de marzo de
  2027.» from `nextEligibleDate` (a local date, never moved by a time zone) and keeps it on the page; without the date the
  message is generic. **`point-closed`, `slot-in-the-past`, `slot-not-found`** read the points again with a message.
  **401** offers «Ingresar de nuevo».
- After a booking the points and the appointments are read again (`invalidateQueries`); nothing polls.
- Mismatch: the API has **no operation to read the next eligible date** outside a booking attempt (HU-12), so the notice
  only appears after a 422 and is not worked out from RN-01 (contracts/README.md, question 15). It is kept in the query
  cache (`gcTime: Infinity`, nothing in the browser storage) until the page is closed, and the whole cache is cleared when
  the session ends (`clearCacheOnSessionEnd`). The notice is a plain paragraph, not a second live region: the dialog already
  announced the text.
- On a phone the slots of a point come before its weekly schedule (the donor came to book).

### My appointments (`/donor/appointments`, HU-07, HU-08, YAW-239)

`DonorAppointments.tsx`, `appointmentsView.ts`, `appointments.css`; the dialogs are lazy chunks in `pages/appointments/`
(`CancelDialog.tsx`, `RescheduleDialog.tsx`, rules in `appointmentActions.ts`, wording of the failures in
`changeFailures.ts`). A page left open moves an appointment to the history when its start time passes (a timer to the next
`startsAt`), so «Reprogramar» and «Cancelar cita» disappear on time.

- `GET /api/v1/appointments/me?page&size=20` as an infinite query ("Cargar más", same focus rules as the points). "Tu próxima
  cita" / "Tus próximas citas" (BOOKED and not started) come first, then "Historial". Each card: point (h3), status in words,
  `<time>` with the Ecuador day and hour, address. Status: Reservada, Cancelada por ti, Cancelada porque el punto cerró,
  Cancelada por reprogramación, Completada, No asististe (neutral wording). The empty state links to the points.
- The upcoming card has «Reprogramar» and «Cancelar cita» (named with the day and hour); a started, past or cancelled
  appointment offers neither. An item without `etag` can only be cancelled.
- **Cancel**: a `Modal` («¿Cancelar tu cita?») says the place goes back to the point; `DELETE` is idempotent, so a retry after a
  lost answer is offered. 409 `appointment-not-bookable-state`, 422 `slot-in-the-past` («Esta cita ya empezó…») and 404 close
  the dialog and read the list again with the reason; 503 offers «Reintentar». The result is announced in the page's
  persistent polite region and the focus goes to the title.
- **Reschedule**: choose another slot (the point of the appointment first, then the others; the slot it already has is not
  listed), «Confirma la reprogramación» (button «Confirmar reprogramación»), `PUT` with the `etag` of the item in `If-Match`;
  the result is «Tu cita se reprogramó para …». 412 reads the appointment again (and treats the change as done when it is
  already in the slot chosen) and the dialog then shows the appointment as it is now («Ahora», the excluded slot, the point
  listed first) and asks again with the new ETag; 409 `slot-full` goes back to the choice with the slots read again;
  422 `not-eligible` goes back to the choice with «Puedes donar desde … Elige un horario desde ese día.».
  The focus follows the main action when the phase changes; a background read of the points never takes it away.
- Cancel: the focus starts on «No, mantener cita»; «Sí, cancelar cita» is the danger button.
- The dashboard card «Mis citas» of the donor links here («Consulta, reprograma o cancela tus citas.»).

### Tests of the appointments

- `web/e2e-mock/appointments.mock.spec.ts` runs against `appointmentsBackend.ts`, a stateful simulation of ms-appointments
  added after `mockBackend`: places per slot, one active appointment per donor, ETag versions, the Idempotency-Key store (the
  same key and slot answers 201 again, the same key and another slot 422 `idempotency-key-reused`, no or a malformed key
  400), `If-Match` 428 and 412. The rules are written by hand from the contract, and every body it serves is checked
  against the snapshot (`violations()`). The clock of the page and of the service is fixed (`APPOINTMENTS_NOW`, 12 December
  2026, 10:00 in Ecuador). Retry-After of `donor-not-ready` is 1 s there (the contract says 5) so the scenarios do not wait.
- It covers booking in three steps, `slot-full` when another donor takes the last place, `already-booked`, `not-eligible` with
  and without the date, `donor-not-ready` then ready, 503, a lost answer retried with the same key (the server holds one
  appointment), a double click, keyboard only, Escape twice during a delayed POST, cancel, reschedule (412, `slot-full`,
  `not-eligible`), devices in Tokyo (ahead of Ecuador) and Los Angeles (behind it), axe in both themes on every screen and
  dialog, and 320 and 360 px with 44 px targets.
- `web/e2e/appointments.spec.ts` (with `support.ts`) is the real-stack twin: `npx playwright test e2e/appointments.spec.ts`
  against the local stack, like `donor.spec.ts`. A new donor registers through the real screens; the journey reads Mis
  citas and the points through the gateway (status 200, `ETag` in `Access-Control-Expose-Headers`), books, reschedules
  with `If-Match` and cancels. A recruitment user, made with `E2E_KEYCLOAK_ADMIN_PASSWORD` (the variable `donor.spec.ts`
  uses to clean up), creates two points of the run (capacity 4 and 1) and closes them afterwards; with the second one two
  donors race for the last place (`slot-full`). Without that password the staff and race scenarios are skipped with that
  reason, the journey uses a slot of an existing point, and when the stack has none it is marked fixme with the reason.
  When ms-appointments still answers 409 `donor-not-ready` the journey checks the «Estamos preparando tu cuenta…» path and
  is marked fixme with the annotation `blocked-by-backend`. All the accounts are `e2e.*@example.test`.

### Staff points management (`/staff/points`, HU-10, YAW-238)

Recruitment and administrator create, edit and close donation points (`RequireRole`; any other role sees the
unauthorized page and the screen sends no request). Code: `StaffPoints.tsx` (list and close dialog), `StaffPointForm.tsx`
(create and edit), logic and wording in `pointsAdminView.ts` and `pointForm.ts`, layout in `pointsAdmin.css`; the API calls
are in `@yawar/shared` (`points.ts`) and the validation of a point in `@yawar/shared/pointDraft`, a subpath on purpose: only
the staff forms import it, so it is not in the entry chunk every visitor downloads.

- List: the base `Table` from 60 rem, stacked `Card`s below. "Nuevo punto", "Editar <name>" and "Cerrar punto <name>"
  (the name is visually hidden text, so each control is unique to a screen reader). The note says that closed points and
  drives that have ended are not listed (the API does not return them), so the list is not taken for complete; there is no
  "Estado" column because every listed point is open. "Cargar más" and the loading, empty, error, 401 and 403 states work as
  on the donor screen. The cards "Puntos de donación" of the recruitment and the administrator dashboards link here.
- Form: name, address, type (radios with the `.choice` pattern; plain text in a description list when editing, the API
  never changes it), the validity dates of a drive, latitude and longitude as plain numbers (digits only; a comma or a point
  as decimal separator; a pair copied from a map, "-0.2102, -78.5043", pasted into Latitud fills both) with a "Ver en el
  mapa" link, and the weekly schedule as one `fieldset` per window (legend "Horario n"; each label repeats the row, e.g.
  "Abre del horario 2"; every control is marked "(obligatorio)"). The times are Ecuador local time and are never converted:
  "8:00" is read as 08:00, and a stored time with seconds keeps them. From 360 px the fields of a row pair up (opens and
  closes, minutes and persons); at 320 px they stack.
- Windows: a point needs at least one. The only row has no "Quitar"; a stored point that has none is told "Agrega al menos
  un horario." next to the "Agregar horario" button, which the summary link and the server field `schedules` also point to.
- Rules: the same as the API (`validatePoint`) run before sending; one summary `Alert` lists the problems with links to the
  controls, and each control has its own message. The server is the authority.
- Saving: POST for a new point; PUT with `If-Match` set to the ETag read with the point (`GET /donation-points/{id}`, the
  list has no ETags). Saving shows the button `loading` state and a second submit is ignored, also when it comes from a
  retry button. A success goes back to the list with a notice that is announced (a status region mounted empty, then filled).
- Answers: 400 `fields` are shown on their controls (an unknown field goes to the summary); 422 shows a Spanish message with
  the Spanish `detail` of the API (the English `reason` is never shown); 409 says nothing was saved and offers "Guardar de
  nuevo"; 422 `point-closed`, 403 and 404 offer to go back; 401 offers to sign in again; 428 offers to load the current version.
- 412 (somebody else saved first): what the user typed stays on screen, unsaved, so it can be copied; the only way on is
  "Descartar mis cambios y cargar la versión actual". There is no "save anyway": it would silently overwrite the other
  person's edit, the lost update `If-Match` exists to prevent. Pressing "Guardar cambios" again sends the same ETag and is
  refused again.
- A create has no `Idempotency-Key` (see the open questions), so when no answer comes (no connection, timeout, 502, 504) the
  point may exist: the form says "Puede que el punto se haya creado. Revisa la lista antes de volver a intentarlo.", links
  to the list in a new tab (what was typed is kept) and only after that offers a secondary "Intentar de nuevo". A PUT carries
  `If-Match`, so "Guardar de nuevo" is safe for an edit.
- Closing: "Cerrar punto" opens the base `Modal` (focus on "Cancelar", Escape and Cancelar close it and return the focus to the
  button, the confirm button is `danger`; the X is named "Cerrar diálogo" and is disabled while the request is out).
  Confirming reads the point (data and ETag) and sends the PUT with `status: CLOSED` and that ETag; a 412, 409, 403, 404 or
  5xx is told inside the dialog, which stays open, and a new press reads the point again. A 400 or a 422 `invalid-point` (a
  stored point the service no longer accepts) says to edit the point first. On success the row leaves the list, the focus
  goes to the title and the notice "Punto cerrado." is announced. The dialog says the point is closed for good, no longer
  offered to donors, and cannot be edited or reopened, and that "Las citas ya reservadas en este punto se cancelarán y cada
  donante lo verá en «Mis citas»" (RN-04, HU-10 scenario 2: the product owner decided it applies; the donor side shows
  «Cancelada porque el punto cerró»). It promises no message to the donor: there is no notifications service yet. The OpenAPI
  description of the PUT still says the appointments are honoured, an open question below.
- The stateful ms-appointments of the e2e (`appointmentsBackend.ts`) applies the rule by hand: a PUT with `status: CLOSED`
  that carries `If-Match` cancels the future BOOKED appointments of that point with `POINT_CLOSED` (version +1) and gives no
  place back; appointments of another point, started ones and completed ones stay. `appointments.mock.spec.ts` closes a point
  as staff and reads the donor's «Mis citas» (and checks that closing another point changes nothing).
- Tests: `web/e2e-mock/pointsAdmin.mock.spec.ts` runs the flow against `mockBackend.managePoints()`, an in-memory store. Its
  rules are written by hand from the contract and the behaviour of the service, not from the client's own validation (the
  test would check the client against itself): the body is validated against `contracts/ms-appointments.openapi.yaml` and
  the rules the snapshot leaves out (at least one window, `slotMinutes` and `capacity` required, no dates on a FIXED point,
  windows after opening, multiple of the slot and not overlapping), in the order body (400), closed point (422
  `point-closed`, before `If-Match`), `If-Match` (428, 412), business rules (422). A test can fail or drop the next save,
  and lose the answer of a save that was applied. Its clock is fixed (`MOCK_NOW`, `setNow`): the list leaves out a drive
  whose last day is before today in America/Guayaquil on that clock, so no test depends on the date it runs. Axe runs in
  both themes on the list, the form (new, edit and after a 412) and the dialog; widths 320 to 1440 have no horizontal
  scroll and the targets are 44 px.
- Modal: `donor.css` zeroes the margin of the children of `.donor-page` but leaves dialogs out, because a modal dialog is
  centred by its own `margin: auto`. `Modal` has `closeLabel` (default "Cerrar") and `closeDisabled`.

Open questions for the backend and YAW-DOC (found while building this; nothing is invented in the client, and the list is in
`contracts/README.md`):
- HU-10 scenario 2 says closing a point with booked appointments cancels them (and notifies the donors); the product owner
  decided that it applies, but the OpenAPI description of the PUT still says "existing appointments are honoured". The
  description must say that the future BOOKED appointments are cancelled with `POINT_CLOSED`. The dialog does not promise a
  notification (no notifications service yet).
- The snapshot says `schedules` may be empty and `slotMinutes` and `capacity` optional, but the service rejects a point
  with no schedules and requires both. The client requires them.
- No `Idempotency-Key` is documented for `POST /donation-points`; the form never retries a create blindly.
- The order of the errors on a closed point (422 `point-closed` before 412?), a way for staff to list closed or expired
  points and ETags in the list (edit and close need one extra `GET /donation-points/{id}`), and whether closing validates the
  stored data again are also open.
- The text says `validFrom`/`validTo` are null for a fixed point but the schema is not nullable, so the client omits them.

### Reception of donors (`/staff/intake`, HU-11, YAW-240)

Recruitment staff list the appointments of a donation point and day and record the donation of a booked appointment of
today. Only the role `recruitment` enters: the contract of `GET /appointments` and `POST /appointments/{id}/donation` says
recruitment only, so the administrator sees the unauthorized page and the screen sends no request. Code: `StaffIntake.tsx`
(list), `intake/RecordDonationDialog.tsx` (confirmation, a lazy chunk), `intake/recordFlow.ts` (key and bounded retries),
`intake/recordFailures.ts` (texts), logic and wording in `intakeView.ts`, layout in `intake.css`; the API calls are in the
subpath `@yawar/shared/intake`, so staff-only code is not in the entry chunk. The card "Registrar donación" of the recruitment
dashboard links here.

- Point and day: a select with the open points (preselected when there is one; nothing is remembered) and a segmented choice
  of Ayer, Hoy (default) and Mañana, the window the API accepts. The days are counted in Ecuador, never by the device zone.
- List: the base `Table` from 60 rem (Hora, Cita, Estado, Avisos, Acción), `Card`s below; one live region says the count
  and the result of a recording. Hours are always Ecuador time. The API gives no names, so each line has a code
  («a1b 2c3», the last six characters of the appointment id in lower case, in groups of three from the end, longer only
  when two loaded lines share them; then the line says «Otra cita termina igual: confirma también la hora.» and the
  confirmation does not claim the donor read out the extra characters). A screen reader hears the code spelled
  («Código de cita: a 1 b 2 c 3») and never the ellipsis. The donor
  sees the same code (`appointments/AppointmentCode`, helper in `@yawar/shared/appointmentReference`) on the booking
  confirmation and on each upcoming card of «Mis citas», with «Muestra este código al llegar al punto.»; the reception
  screen says «Pide al donante el código de su cita y verifica su documento.». Flags («Perfil incompleto», «No puede donar
  hoy») are text with an icon.
- Clock: "today" is the Ecuador day of the line against the Ecuador day of now; now is read again at the midnight of
  Ecuador, when the window gets the focus or becomes visible, and when «Registrar donación» is pressed. A 422
  `appointment-not-today` for a line the device thinks is today says the device date differs from the server's.
- Action: «Registrar donación» only on a booked line of today. Lines of yesterday or tomorrow say the donation is recorded on
  the day of the appointment; flagged lines say why there is no button; closed lines show nothing. The server stays the
  authority: a refusal is explained in the dialog.
- Confirmation: repeats the code and the hour in large type and asks the staff member to confirm that the donor said that
  code and the document was verified; says the appointment is marked as completed and that it cannot be undone from here;
  starts on «Cancelar»;
  cannot be closed or sent twice while a request is out. One Idempotency-Key per intent, in memory, reused by every retry
  and after a lost answer; donor-not-ready and busy are retried a few times after `Retry-After` (above 10 s the staff member
  decides). An unknown outcome is reconciled (the list is read again) when the dialog closes, also if the answer arrives late.
- Failures are said in the one live region of the dialog; after one that can be retried the focus goes to the message,
  not to «Reintentar».
- Result: the row becomes «Donación registrada», announced in the live region, and the focus goes to the line. A donation
  already recorded by a colleague is information, not an error.

Open questions of this screen are in `contracts/README.md` (identifying the donor without names, who sets NO_SHOW, the
administrator reading the list, the date window near midnight). The API has no operation to confirm the blood type or complete
the donor's data at intake (HU-11 scenario 2, HU-03 scenario 3): the screen says the donor completes the profile in Yawar.

### Cold chain (`/staff/cold-chain`, HU-14, HU-16, YAW-249)

Role **logistics only**: the guard (`RequireRole`) lets in no other role, the administrator and the auditor included, because
no story gives them the screen (the API answers 403 to them). It is built on the published contract
`contracts/ms-cold-chain.openapi.yaml` and reads **three things and nothing per refrigerator**:

- `GET /fridges/summary`: the counts of the **whole fleet** taken by one statement (tiles and the sentence of the polite region);
- `GET /fridges?status&page&size`: the units, **filtered and paged by the server**, by label; «Cargar más» asks for the next page;
- `GET /fridges?status=EXCURSION`: the fridges in excursion, in pages of 50 and **at most four pages**; **every** unit the server
  returns is kept (once, by id, even if it moves between pages while they are read); if the bound cuts it the section says
  «Lista incompleta: se leyeron solo N de M…» and points at the status filter.

The **server decides** the status, the last reading, the open excursion (`exceededAllowedTime`) and the silence; the client
derives none of them and sorts nothing by status (the order is the server's, by label). Opening the screen with a 50-fridge fleet
makes exactly three requests, none of them for readings.

- **Order.** Title (focused on open, in a layout effect), the note «Los horarios son hora de Ecuador…», the notice about alerts,
  the two live regions, «Actualizado hace N s» and «Actualizar», the tiles, **the open excursions**, the units.
- **Tiles.** Four in a `<dl>`: Unidades, En rango, En excursión, Sin datos, each with an icon and its words; only «En excursión»
  above zero is tinted. They are the fleet's, whatever page of units is loaded.
- **Open excursions.** One card per fridge: «En excursión desde hoy 09:02» (Ecuador time, relative to the server's now,
  `generatedAt`), the duration the server computed, the last reading and the range. The server says `EXCURSION` also when the
  last fresh reading is out of range before an excursion is registered: that unit has **no `openExcursion`** and gets a card
  too, «Fuera de rango (excursión aún no registrada)», with its last reading and no duration. «No hay excursiones abiertas» is
  said only when the server returns none **and** the summary counts none; when the summary counts units the list does not
  show, a warning says so («El resumen cuenta N unidades en excursión, pero la lista aún no las muestra…»).
- **Allowed time exceeded.** When the server says `exceededAllowedTime`, the status chip of the card and of the row gets a second
  chip, icon (`CircleX`) plus «Tiempo permitido superado» (a heavier border, never colour alone), and the summary has a line with
  `openExceededAllowedTime` («1 excursión abierta superó el tiempo permitido: sus unidades están en cuarentena.»).
- **Totals and lists.** They are read apart: «Los totales y las listas pueden diferir unos segundos.»
- **An open excursion wins over silence.** A silent unit in excursion says «En excursión» and, as a separate line,
  «sin lecturas desde hoy 09:20»; «Sin datos» is only for a silent unit with no open excursion.
- **Units.** A table from 60 rem (the label is the row header, the component under it) and cards below it, one DOM. Columns: range,
  last temperature with its hour, state. A filter «Estado» that the server applies. «Mostrando 20 de 50 unidades.»
- **Two live regions.** `role="alert"` (assertive) carries **only** the alerts of the WebSocket; `role="status"` (polite) carries
  «Cargando la cadena de frío…» and the sentence of the counts. Alerts take priority over anything else the screen says.
- **Honesty about alerts.** The repository has no WebSocket client, so the screen shows «Las alertas automáticas aún no están
  activas en esta pantalla: pulsa Actualizar para ver el estado actual.» while no transport is provided (`ColdChainLiveContext`);
  the typed seam is kept and tested. That is the pending part (Socket.IO is not a dependency).
- **Age.** «Actualizado hace N s» is `X-Data-Age` or, when the gateway exposes its `Date`, the difference between that and the
  `generatedAt` of the counts, plus the time since the answer arrived (a difference on the device clock, never its absolute time).
  It is the **worst of the three reads** (counts, list, open excursions): the oldest answer and the largest server age count.
  When a refresh of any of them fails while the old data stays on screen, a visible warning says «No pudimos actualizar la
  cadena de frío», shows how old the data is and offers «Reintentar» (the old data is never hidden).
- **No polling.** It reads on opening, on «Actualizar», when the window returns to the foreground (30 s stale time) and on an
  alert of the transport.
- **Failures.** No counts: `ErrorState` with «Reintentar» (a 503 is tried once more by itself) or «Ingresar de nuevo» after a 401;
  a 403 says the account has no access. A failed list of units or of excursions leaves the rest on screen with its own message,
  and a failed next page keeps the units already shown.

#### Detail of a unit (`?unidad=<id>`, YAW-249)

«Ver detalle» (a link with the unit in the address, so the back button closes it and a link reopens it) opens a section on the
same screen, above the open excursions. Its title takes the focus (layout effect, keyed by the unit). **«Cerrar detalle» gives the
focus back to the «Ver detalle» that opened it**, or to the title of the page when there is no such button (the address was typed).
**Only the unit that is open is read**, with three requests:

- `GET /fridges/{id}`: the unit as the server describes it (status, silence, last reading, open excursion);
- `GET /fridges/{id}/readings`, from the server's now minus the period and **with no `to`** (the API ends the period at its own
  now; the clock of the device is never sent). **Both periods are `resolution=5min`**: 72 buckets for 6 h (2 pages) and 288 for 24 h
  (6 pages). Raw readings are not asked for: a page holds at most 50, and 6 h of a sensor every 30 s were 15 pages. The pages are read by `collectReadings`
  (`@yawar/shared/coldChainReadings`): the first request (page 0, the oldest) says how many there are, the rest are read **newest
  first, two at a time, never more than 12 requests in all**. When the period needs more pages than the bound (a sensor every 10
  seconds is 2,160 readings, 44 pages), **page 0 is dropped** and what is kept is the newest contiguous run (11 pages, 510 to 550
  readings): there is no hole inside it, so a distance between two points is always a silence of the sensor. The detail says
  «Lista incompleta» with the pages kept, «Faltan las anteriores a hoy 08:35: el gráfico y la tabla empiezan ahí, y eso no es una
  interrupción del sensor», and the chart **starts at the first instant that was read** (what was not read is neither drawn nor
  labelled as a gap). While it reads, «Páginas leídas: 3 de 7». The first page that fails aborts the other request. This is a
  question to the backend (a larger page or a limit for charts, see `contracts/README.md`);
- `GET /fridges/{id}/excursions`, from a day before the window, one page of 50: it lists the excursions that STARTED in the
  period, so a day of lead finds one that began before the window and ended inside it. The open excursion of the fridge covers
  one that began even earlier; the same excursion counts once. Nothing is derived from the readings.

The whole detail (the panel with its three reads, the model of its window, the collector and the chart) is **one lazy chunk**
(`UnitDetailPanel`), downloaded when a unit opens: the route of the list does not carry it (sizes in `docs/performance.md`).

In order: the state of the unit (icon and words, the silence note, and «Tiempo permitido superado» when the server says so), its
last reading **as the server says it (`lastReading` of the fridge), never taken from the last bucket**, and its range; «Periodo»
with two native radios (6 h, 24 h), and under them, in both views, «Los tramos de 5 minutos llegan con hasta 10 min de retraso.»; the
**chart** (a lazy chunk, see below), whose excursions are shaded and bracketed (when the history fails, the open excursion of the
fridge still shades it, and the history has its own «Reintentar»); «Excursiones de las
últimas 6 horas», a list in words («Desde hoy 09:02 hasta ahora (abierta, 58 min)», «Desde antes de hoy 04:00 hasta hoy 05:10 (70
min)», and «Superó el tiempo permitido» when the server says so) with «Ver en la tabla las lecturas fuera de rango», which turns
the filter of the table on and moves the focus to it; and the **table** of the same readings, newest first, 30 rows with «Mostrar
más lecturas». A 5-minute table says «Hora de inicio», «Promedio», «Mínima», «Máxima». The checkbox **«Solo fuera de rango»**
keeps the readings (or buckets) beyond the range, each with an icon and words («Sobre el rango», «Bajo el rango», «Sobre y bajo el
rango»). The keyboard stops of the chart are said in the polite region of the page, never in the alert region; when the chart
loses the focus the region is **emptied** (it does not say the summary again) and it says the summary only when the counts change.

#### Tests of the cold chain (YAW-249)

`StaffColdChain.test.tsx` and `StaffColdChainDetail.test.tsx` (states, the three reads, the 50-fridge fleet, paging, the filter,
silence inside an excursion, freshness, no polling, alerts, every failure, the detail, the table, focus), `detailModel.test.ts`,
and `App.test.tsx` (the guard per role). **End to end (mock):** `coldChain.mock.spec.ts` against `coldChainBackend.ts`, a
simulated service written by hand from the published contract (summary, list with the status filter and paging, detail,
excursions and readings with resolution and paging, 403 with an empty body for other roles, 404 `fridge-not-found`, 400 for a bad
period) whose every body is validated against it (`contractGuard.ts`). It asserts the requests: **a fleet of 50 refrigerators
opens with 3 requests and none for readings**, and a unit opened afterwards makes 2 pages of 5-minute buckets (from the server's now,
no `to`). It also covers the flow «el panel con una excursión», a silent unit in excursion, the five roles that cannot enter,
axe in both themes, widths 320 to 1440 without horizontal scroll, 44 px targets and a device in Asia/Tokyo that still reads
Ecuador time. Four visual baselines (`cold-chain-{mobile,desktop}.png`, `cold-chain-unit-{mobile,desktop}.png`) with a fixed
clock and fixed data. **Looked at:** the empty assertive region drew a red empty box (the global `[role=alert]` style), so while it
is empty it is visually hidden but stays in the page for assistive technology.

### Inventory (`/staff/stock`, `/staff/inventory`, ms-inventory, YAW-275)

Five screens over the nine operations of `contracts/ms-inventory.openapi.yaml` (a byte-equal copy of the backend's file; the
service is **not on the backend's `dev` yet**, see `contracts/README.md`). The logic is in `shared` (`inventory`, `inventoryAccess`,
`inventoryView`, `inventoryFailure`, `inventoryDraft`); the web only draws. Desktop and mobile load the same web.

| Screen | Route | Reads | Roles |
|---|---|---|---|
| «Disponibilidad de sangre» | `/staff/stock` | `GET /stock` | hospital, logistics, administrator, auditor |
| «Resumen de inventario» | `/staff/inventory` | `GET /stock/summary` | logistics, administrator, auditor |
| «Unidades» | `/staff/inventory/units` | `GET /units` (page from 0, size 20) | logistics, administrator, auditor |
| «Detalle de unidad» | `/staff/inventory/units/:id` | `GET /units/{id}`, then `GET /units/{id}/history` (page from 0, size 10) | logistics, administrator, auditor |
| «Umbrales de existencias» | `/staff/inventory/thresholds` | `GET /thresholds` | logistics, administrator, auditor |

- **A hospital never reaches a unit**: its only card and route is the stock; the other four routes answer «Acceso no autorizado».
- **Critical stock.** A line the service marks `critical` shows `CriticalMark`: a warning icon and the words «Stock crítico»,
  never colour alone. In «Disponibilidad de sangre» a line with no unit left reads «Agotado» in place of the count and has no
  expiry line (`earliestExpiry` is null). In the summary every row of «Existencias bajo el mínimo» carries the mark in an
  «Estado» column; that table has no count of available units, so «Agotado» is not shown there.
- **History.** «Historial» in the detail is a lazy chunk (`UnitHistory`) with a read of its own, made once the unit is on screen
  and only for the three roles that read the inventory. An ordered list, oldest change first as the service sorts it: the status
  before and after as badges («Estado inicial:» for the first entry; the arrow is decorative and «pasa a» is there for a screen
  reader), the Ecuador date and time, who made it («Sistema», «Migración» or «Personal · <first eight characters of the user id>»;
  the API gives no name), «Motivo: …» (the six reasons of a discard, «Excursión de cadena de frío», «Manual»; an unknown reason is
  shown as it came) and «Nota: …». An entry with an `excursionId` names it «Excursión <short id>»; for logistics, when the unit
  has a refrigerator, it is a link to that refrigerator in the cold chain (`/staff/cold-chain?unidad=<fridgeId>`), because no
  operation reads an excursion by its id and that screen is for logistics only. Ten changes a page, with «Anterior» / «Página 1
  de 2» / «Siguiente» only when there is more than one. It says «Cargando el historial…», «Esta unidad aún no tiene cambios de
  estado registrados.» or the error block of the other reads («No pudimos cargar el historial», with «Reintentar» when a retry
  may pass); the unit stays on screen in every case. «Actualizar» and a write of the unit read it again.
- **Writes.** Only logistics sees «Acciones» in the detail: «Liberar unidad» (`POST /units/{id}/release`; the blood type is
  mandatory while the unit has none, the fridge is optional and comes from ms-cold-chain, the body is `{}` when nothing is set),
  «Poner en cuarentena» and «Descartar unidad» (`PATCH /units/{id}/state`; the discard needs one of five reasons and takes a note
  of at most 200 characters). Only the administrator sees «Editar umbrales» (`PUT /thresholds` replaces the WHOLE configuration,
  so the form starts from everything stored, also the rules of banks the catalogue does not list, and refuses two rules for the
  same bank and blood type). Other roles read a line that says their role only consults.
- **Every write is confirmed in a dialog** that opens on «Cancelar» when it takes something away, cannot be dismissed while the
  request is out and ignores a second press. The dialogs (`UnitActions`) and the thresholds form (`ThresholdsEditor`) are lazy
  chunks.
- **Concurrency.** The ETag of the read goes in `If-Match`; the answer of a write replaces the cached read, so the next write
  sends the new ETag without reading again. 412: the resource is read again and the dialog says «La unidad cambió, se recargaron
  los datos.» (the thresholds form restarts from the stored configuration and says the edits were not saved); the action can be
  repeated, unless the fresh unit no longer admits it, in which case the dialog closes and the page explains. 409
  `concurrent-change`: the same request can be repeated. 428: a client bug, logged with the status and the code only.
- **Rejections.** `title` and `detail` of a known code are shown as they come. `invalid-unit-transition` and `unit-expired` make
  the unit be read again. A code this version does not know gets a generic text that names the code, never the text of the
  service. A problem with null or missing members, an empty body or a page that is not JSON gets a fixed text. `fields[]` of a 400
  marks the fields of the form.
- **Gateway.** 401 offers «Ingresar de nuevo» (back to the same address), 403 says there is no permission and offers nothing to
  repeat, 429 disables the button for `Retry-After` seconds, 503 lets the same request be repeated, 504 on a write reads the
  resource again first because the outcome is unknown.
- **Freshness.** No polling and no live channel: the reads refresh when the window gets the focus back and with «Actualizar»;
  «Actualizado hace N s» uses `X-Data-Age` when the gateway sends it.
- **Words, never colour alone**: the status is a badge with its text, a unit close to its expiry says «Caduca en N días», a unit
  without a blood type reads «Sin tipificar». The table of units becomes cards below the wide breakpoint.

### Blood requests (`/staff/requests`, HU-21, HU-40, ms-distribution, YAW-299)

Three screens over the seven operations of `contracts/ms-distribution.openapi.yaml` (the service is **not on the backend's `dev`
yet**). The logic is in `shared` (`distribution`, `distributionAccess`, `distributionView`, `distributionFailure`,
`distributionDraft`, `distributionSettle`, `hospitals`); the web only draws. Desktop and mobile load the same web.

| Screen | Route | Operations | Roles |
|---|---|---|---|
| «Mis solicitudes» (hospital) or «Bandeja de solicitudes» (the rest) | `/staff/requests` | `GET /requests` (`status`, page from 0, size 20) | hospital, logistics, administrator, auditor |
| «Nueva solicitud de sangre» (hospital) or «Registrar solicitud para un hospital» (logistics) | `/staff/requests/new` | `GET /stock` as a reference, `POST /requests` | hospital, logistics |
| «Detalle de la solicitud» | `/staff/requests/:id` | `GET /requests/{id}`, then `GET /requests/{id}/history`; `POST …/cancel` (hospital), `POST …/dispatch` and `…/deliver` (logistics) | hospital, logistics, administrator, auditor |

- **The service decides** which requests an account sees and their order; the client never sorts or filters. An account with the role
  hospital is treated as a hospital even if it has other roles. Administrator and auditor see no button that writes.
- **The hospital.** A hospital never sends `hospitalCode`: the service takes it from the account. Logistics chooses it from
  `shared/src/hospitals.ts`, a fixed list because no endpoint gives it; the catalogue of sites (RF-24) replaces it.
- **One key per content.** The form makes an `Idempotency-Key` for each content it sends and reuses it only to repeat exactly that
  content (lost answer, 5xx, timeout). A changed field is another request, with another key. After a lost answer the form says both:
  the same content is not duplicated, a changed one is a new request. A 422 `idempotency-key-reused` reads «Esta solicitud ya fue enviada» with a
  link to the list, and the form offers no new send.
- **The bounded re-read: the only exception to "no polling".** Create, dispatch and deliver answer 202 and the result comes
  later. No service serves the WebSocket channel yet, so `settleRequest` reads the request again after 0.5, 1, 2 and 4 s, and no
  read starts after 10 s (a monotonic clock counts them). It runs once per action of a person, stops when `pendingStep` is null, at
  the first failed read or when the screen goes away. If it gives up, the detail says «En proceso» and offers «Actualizar». A
  PENDING request without a step is not in process: it waits its turn. When the channel exists, the event replaces this.
- **Old copies.** Every write sends `If-Match`. A 412, a 409 `saga-step-in-progress` or `invalid-request-transition`, or a lost
  answer reads the request again; if it still admits the action the dialog stays and it can be repeated, otherwise the dialog closes
  and the page says why.
- **Never colour alone.** Status, priority, «La reserva vence pronto» and «Stock crítico» are words; the first three with a badge or
  an icon. A `statusReason` this version does not know has a default text.
- **Tests.** `shared/src/distribution*.test.ts`, the three `StaffRequest*.test.tsx`, and `distribution.mock.spec.ts` in web, desktop
  and mobile. All use one simulated service, `shared/src/testing/distributionBackend.ts`, whose answers are checked against the contract.

### Traceability (`/staff/traceability`, HU-38, ms-traceability, YAW-385)

Screens over the five reads of `contracts/ms-traceability.openapi.yaml` (the service is **not on the backend's `dev` yet**). The logic
is in `shared` (`traceability`, `traceabilityAccess`, `traceabilityView`, `traceabilityFailure`); the web only draws. They reuse the
frame, the table, the cards and the badges of the inventory.

| Screen | Route | Reads | Roles |
|---|---|---|---|
| «Trazabilidad de unidades» | `/staff/traceability` | `GET /traceability/units` (page from 0, size 20) | logistics, administrator, auditor |
| «Trazabilidad de la unidad» | `/staff/traceability/units/:id` | `GET /traceability/units/{id}`; administrator and auditor also `GET /traceability/units?donorId=` | logistics, administrator, auditor |
| «Registro de eventos» | `/staff/traceability/events` | `GET /traceability/events` (page from 0, size 20); on demand `GET /traceability/integrity` and `GET /traceability/events/export` | administrator, auditor |

- **The donor.** Logistics never sees `donorId` nor anything about a donor: the service leaves it out and the screen does not draw it
  even if it came. Administrator and auditor see the id and «Otras unidades del donante» (the 50 with the latest events). There is no
  search by donor and the id is never in an address: the browser keeps addresses.
- **An incomplete chain is an answer, not an error**: a warning that is there from the start (no live region) says what is missing,
  and each missing link is in the timeline where it belongs (`timelineOf`), with words and a badge.
- **The timeline** keeps the order of the service. A type of event, a reason or a status this version does not know is shown as it came.
- **The check of the ledger** repeats the call from `nextPosition` and says «El registro está íntegro» only when it reached the end;
  otherwise «El registro fue alterado» with the first altered position and why, or «La verificación no terminó». Icon and words, never
  colour alone.
- **The export** uses the filters that are applied and needs both dates, 31 days at most; typed but not applied changes ask to filter
  first. The id of an entity may be of a donor, so it is the one filter that is not in the address.
- **Search.** By unit, donation or request, with the whole id; the search and the page live in the address.

### Messages (`/donor/notifications`, `/staff/notifications`, ms-notifications, YAW-393)

The bell, the inbox, the channel of a donor, the log of deliveries and the request to a donor to call, over
`contracts/ms-notifications.openapi.yaml` (the service is **not on the backend's `dev` yet**). The logic is in `shared`
(`notifications`, `notificationsAccess`, `notificationsView`, `notificationsFailure`, `notificationsSocket`).

| Screen | Route | Calls | Roles |
|---|---|---|---|
| The bell of the header | every page | `GET /notifications/unread-count`, `WS /ws` | every role |
| «Notificaciones» | `/donor/notifications`, `/staff/notifications` | `GET /notifications` (page from 0, size 20), `POST /{id}/read`, `POST /read-all` | donor; the staff roles |
| «Canal de los avisos» | `/donor/notifications/settings` | `GET` and `PUT /settings` (`If-Match`), `POST /telegram-links`, `DELETE /telegram-link` | donor |
| «Envíos de mensajes» | `/staff/notifications/deliveries` | `GET /deliveries` | administrator, auditor |
| «Contactar al donante», in the detail of a unit | `/staff/traceability/units/:id` | `GET` and `POST /contact-requests` (`Idempotency-Key`) | administrator |

- **The bell** loads after the page, only with a session, and keeps its room meanwhile, so nothing moves. When the service does not
  answer it is not there: nobody asked for it. Its name says the count in words; a count that changes is announced (`aria-live`,
  not `role="status"`: that one is of the screen). On a phone the header keeps one row with tighter gaps.
- **Real time** only saves a reload. The connection opens once there is a count, sends the token in its first message, never in the
  address, and marks the lists as old when something arrives. Without it the screens read on focus and on «Actualizar».
- **A link** is followed only when it is a path under `/donor/` or `/staff/`. The text of a message is drawn as text.
- **The channel.** What is on screen is what the service answered; the choice in the profile is only a starting point while
  Telegram is not connected. A computer also gets the link as a QR (dark on light in both themes). The link is never stored.
- **The deliveries** draw only the members they name: never an address, a chat nor a text.
- **Contacting a donor** has no field to write in, and no text says why. The id of the donor is never in an address of the app.

#### Tests of the inventory

Written test-first, one red run before each piece of production code. **Shared:** `inventory.test.ts` (the client, `If-Match` and
the ETag), `inventory.contract.test.ts` (fixtures and requests against the contract), `inventoryAccess.test.ts`,
`inventoryView.test.ts`, `inventoryFailure.test.ts`, `inventoryDraft.test.ts`. **Screens** (React Testing Library, queries by
role and text, the API simulated by the `fetch` of `shared/src/testing/inventoryBackend.ts`): `HospitalStock.test.tsx`,
`StaffInventory.test.tsx`, `StaffUnits.test.tsx`, `StaffUnitDetail.test.tsx`, `StaffThresholds.test.tsx`, `inventoryText.test.ts`
and the guards of `App.test.tsx`. **End to end (mock):** `inventory.mock.spec.ts` in web, desktop and mobile against
`web/e2e-mock/inventoryBackend.ts`, a simulated service written by hand from the contract (role table, filters, transitions,
`If-Match`, one rule per bank and blood type) whose every body is validated against it. The flow «acción → rechazo visible»
releases a unit that expired while the dialog was open. The two `staff-dashboard` baselines changed because «Inventario» became
a link.

### Chart tokens and the temperature chart (YAW-249)

The temperature chart (`web/src/ui/chart/`, hand-written SVG, no chart library) follows the dataviz rules: one y axis in
°C, one 2 px line (one series: no legend, the last value is labelled on the line), the allowed range as a recessive band
whose limits are labelled on the axis and in the key («Rango permitido 2–6 °C», read from the API, never hard-coded),
hairline grid and axis, text in the text tokens (never in the colour of the series), a time axis in America/Guayaquil whose
midnight tick says the date («14 dic») instead of 00:00. It draws raw readings (one point each) or 5-minute buckets (the
average as the line, the minimum to the maximum as a quiet spread, «Promedio cada 5 minutos» in the key). A bucket arrives late
and is an average, so the summary of the figure calls the last one «Último tramo: promedio …», never «Último valor» (the
screen takes the last value of a unit from the server). The points are
cleaned first (`prepareSeries`): an instant that is not one or a value that is not a number is dropped, `from <= t < to` is the
same interval the API uses, an instant that appears twice keeps one point, and the arrays are memoised.

- **Out of range.** A point beyond the range (a bucket whose minimum or maximum is) gets a **triangle** (up above, down below)
  of 11 px with a 2 px ring of the surface, in the status colour, so the meaning does not rest on colour; markers are spaced
  at least 12 px apart and the extreme of each excursion always keeps one.
- **Excursions come from the server.** The chart derives none: it shades and brackets the intervals it is given, an open one
  up to the server's now. One that began before the window is cut at the left edge without a left cap (the screen words it
  «desde antes de …»); an open one has no right cap.
- **Silence.** A distance of more than 3 typical steps (the median spacing of the points, so no reporting interval is
  assumed) breaks the line; it is never interpolated.
- **A huge spike** is clamped: the scale holds the range and the data up to 3 spans of the range beyond each limit; a value
  beyond that is drawn at the edge with a chevron and counted in the summary («N valores fuera de escala»; the table has the
  real value), so one spike does not flatten the rest.
- **The label of the last value** sits at marker radius + ring + 4 px (11.5 px) to the right of the point. If its text, estimated
  at 0.6 em per character, would pass the edge of the figure it flips to the LEFT of the point (`text-anchor: end`), and its
  y is kept inside the plot, so it is never clipped (the geometry is tested for «-18,0 °C», a last point at the top right and a
  very narrow figure).
- **Keyboard.** The figure is one tab stop (`role="group"`, the name is a summary with the number of points, the last value,
  the excursions, the silences and the keys). The arrows move one reading; Re Pág and Av Pág one hour; Inicio and Fin the
  ends; N and Mayús+N the next and the previous reading out of range (it says when there is none); Escape leaves. The keys are
  said in the summary itself. Each stop is announced through the page (`onAnnounce`) after 250 ms without a key, so a held
  key says one sentence, not one per point; a pointer gets a crosshair and a tooltip. The table of the same readings is the
  complete alternative. `prefers-reduced-motion` removes transitions, and `forced-colors` swaps the palette for system colours
  (the triangles, chevrons and text still carry the meaning).

| Token | Light | Dark | Used for |
|---|---|---|---|
| `--chart-line` | `#257de0` | `#338ced` | the temperature line (slot 1 of the dataviz palette, light and dark steps) |
| `--chart-out` | `#a3132b` (= `--danger`) | `#e5546b` | points out of range and excursions: the status red, always with a shape and text |
| `--chart-band` | `#e9e7ee` | `#2c2640` | the allowed range (a neutral tint, never a hue) |
| `--chart-grid` | `#e6e3eb` | `#332c47` | horizontal hairlines |
| `--chart-axis` | `#b4aec4` | `#4f4668` | the baseline and the limit lines |

`--chart-out` in the dark theme is **not** `--danger` (`#ff8d9b`): the validator rejected that step for a mark (OKLCH L 0.77,
outside the dark band 0.48 to 0.70), so the dark mark has its own step. Validated with the skill's script against the chart
surface of each theme (`--surface`):

```
node validate_palette.js "#257de0,#a3132b" --mode light --surface "#ffffff"
Palette (light, surface #ffffff, categorical): 2 slots
  [PASS] Lightness band         all 2 inside L 0.43–0.78
  [PASS] Chroma floor           all 2 >= 0.1
  [PASS] CVD separation         worst adjacent #a3132b↔#257de0 ΔE 26.8 (deutan) · tritan 32.6
  [PASS] Normal-vision floor    worst adjacent #a3132b↔#257de0 ΔE 33.4 (normal)
  [PASS] Contrast vs surface    all 2 >= 3:1

  → ALL CHECKS PASS  (CVD in the 6–8 floor band is legal ONLY with secondary encoding: direct labels, gaps, or texture)

node validate_palette.js "#338ced,#e5546b" --mode dark --surface "#1d1828"
Palette (dark, surface #1d1828, categorical): 2 slots
  [PASS] Lightness band         all 2 inside L 0.48–0.7
  [PASS] Chroma floor           all 2 >= 0.1
  [PASS] CVD separation         worst adjacent #e5546b↔#338ced ΔE 19.9 (protan) · tritan 33.5
  [PASS] Normal-vision floor    worst adjacent #e5546b↔#338ced ΔE 30.2 (normal)
  [PASS] Contrast vs surface    all 2 >= 3:1

  → ALL CHECKS PASS  (CVD in the 6–8 floor band is legal ONLY with secondary encoding: direct labels, gaps, or texture)
```

`chartTokens.test.ts` pins the five tokens in the three blocks of `tokens.css`, 3:1 of the line and the mark against the
surface in both themes, and that the grid is quieter than the axis and the axis quieter than the text.

### Contract guard of the mock e2e (YAW-248)

Every mock spec takes `test` from `web/e2e-mock/fixtures.ts` (the desktop and mobile shells import it from
`../../web/e2e-mock/fixtures`). It adds an automatic fixture: after each test it asserts that nothing the simulated
backends served or received breaks its OpenAPI snapshot (`reportViolation` in `contractGuard.ts`, called by
`mockBackend.ts` and `appointmentsBackend.ts`, including the pages and points the mock serves). A violation fails the test
even when the screen looked right. ESLint forbids importing `test` from `@playwright/test` in the three `e2e-mock`
folders, by name, as the default import or through a namespace import (`scripts/mock-import-rule.test.mjs` pins it); the
fixtures file and `*.tmp.*` scratch files are the exceptions, and `playwright.mock.config.ts` does not run `*.tmp.*`.
The fixture also fails a test that STARTS with a violation already pending (a late request of the previous test in the
same worker) and, before its final check, removes the routes and waits for the handlers in flight
(`page.unrouteAll({ behavior: 'wait' })`, bounded to 2 s because a handler that is stuck on purpose, like the Keycloak that never answers, never settles), so nothing can report after the check. The only gap let through is the `null` the ms-donors snapshot leaves out of the `sex`, `preferredChannel` and
`bloodType` enums; `assertEnumNullGapStillOpen` throws when the snapshot lists null there, so the filter cannot outlive
the gap.

## 13. Visual regression

Playwright compares the main screens with baseline images (`toHaveScreenshot`) in `web/e2e-mock/visual.mock.spec.ts`,
with Keycloak and the API simulated: landing (signed out), donor portal, profile, edit profile and the logistics
dashboard, each at 390 x 844 (mobile) and 1440 x 900 (desktop), full page, light theme. The render is made
reproducible: theme stored as light, time zone UTC, locale `es-EC`, animations and caret off, fonts loaded
(`document.fonts.ready`), the sign-in controls of the header shown (a public page may paint before the session is
known, and the header keeps same-size placeholders until then), fixed profile data.

**Tolerance** (`expect.toHaveScreenshot` in `playwright.mock.config.ts`): `maxDiffPixels: 100`, `threshold: 0.1`
(colour distance per pixel, YIQ), animations disabled, caret hidden. That is at most 100 pixels that differ by more
than 10 % in colour, about 0.01 % of a full-page desktop image; it only absorbs text anti-aliasing. There is no
ratio-based tolerance: a ratio grows with the page and would let a whole component change pass.

- The baselines are **Linux + Chromium** images in `web/e2e-mock/__screenshots__/` (no platform suffix in the
  names, `snapshotPathTemplate` in `playwright.mock.config.ts`). A Windows or macOS render differs and fails.
- **How they were made.** In the official image of the installed Playwright (1.65.1), as the host user, with the repo
  mounted (the host `node_modules` is Linux x64, so no `npm ci` inside):
  `docker run --rm --user "$(id -u):$(id -g)" --ipc=host -e HOME=/tmp -v "$PWD":/work -w /work/web
  mcr.microsoft.com/playwright:v1.65.1-noble bash -c 'VISUAL=1 npx playwright test --config playwright.mock.config.ts
  --update-snapshots=missing'` (after deleting the PNGs to regenerate; `--update-snapshots` alone keeps a file that
  still matches). The render in the container and the render in WSL Ubuntu (Playwright's own Chromium) were compared
  byte by byte: the 10 images are identical (0 different pixels at threshold 0 and 0.1), and the 10 tests pass in
  both places.
- **Not yet confirmed on GitHub.** Nothing is pushed, so the baselines have not been run on the `ubuntu-latest` runner
  (Ubuntu with another font set and GPU-less Chromium). The first CI run of `e2e web` must confirm them; if it fails
  only by anti-aliasing, regenerate them with the command above (same image as the runner's Playwright version) instead
  of raising the tolerance.
- It is separate from the functional scenarios: `npm run e2e:mock` ignores it; `VISUAL=1` runs only it, with no retries.
  CI runs it as the last step of the job "e2e web" (`.github/suites/visual-web.sh`, called by `e2e-web.sh`); the
  report with expected, actual and diff is in the artifact `web/playwright-report/visual`.
- Run: `cd web && VISUAL=1 npx playwright test --config playwright.mock.config.ts`.
- Update the baselines only when the change of the screen is intended:
  `VISUAL=1 npx playwright test --config playwright.mock.config.ts --update-snapshots`, look at each changed PNG
  (`git diff --stat`, open it) and commit the images in the same pull request that changes the screen.
- **Does the suite catch a change?** Mutation check (token changed, suite run, token reverted). `--accent` from
  `#a3132b` to `#1d4ed8` fails 6 of the 10 screenshots: landing, profile and edit profile, at both sizes (10 000 to
  37 000 different pixels each). Donor portal and logistics dashboard do not fail: they show no accent-coloured pixel.
  Those two are a known gap of whole-screen shots, closed by the component shots below.

### Component shots

`web/e2e-mock/visualComponents.mock.spec.ts` (same `VISUAL=1` run) takes 10 small pictures on `/design-system` in the
light theme: primary button, primary button with the keyboard focus ring, secondary button, danger button, text link
(the "Crear cuenta" link of the header), the four alerts plus the dismissible one, a field with an error, a card, and
the site header at 390 and 1440 px. They use `maxDiffPixels: 20` (threshold 0.1 as everywhere): every one of the ten
pictures carries text, and glyph anti-aliasing is the only thing that moves a few pixels between two Chromium or
FreeType builds; a real change moves hundreds or thousands. A shot of a shape with no text would use 0. The baselines
were identical in 3 consecutive runs in WSL and 3 in the Playwright container, and the PNGs rendered in both places
are byte-identical, so today the margin is not used.

- Each component (not the header, which is at the top of the page) is copied alone to the top left of the page before
  the shot. In place, its picture depended on the height of everything above it: the page has text in the system
  monospace font, whose metrics differ between machines, so the component landed on another sub-pixel position and the
  danger button differed between WSL and the container. The `<code>` that names the variant inside the variant buttons
  is removed from the copy for the same reason (system font).
- Mutation results (token changed, suite run, token reverted; the 20 tests of both files):

| Mutation | Failing shots |
|---|---|
| `--accent` `#a3132b` to `#1d4ed8` | 9: landing, profile and edit profile at both sizes; primary button, primary button with focus, card |
| `--radius-md` `0.5rem` to `0.75rem` | 19 of 20 (everything except the text link) |
| `--space-4` `1rem` to `1.25rem` | 16 of 20 |
