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
| `--font-display` | `'Bricolage Grotesque Variable', 'Arial Narrow', sans-serif` | Headings |
| `--font-text` | `'Atkinson Hyperlegible Next Variable', system-ui, sans-serif` | Body and UI |
| `--step--1` | `0.875rem` | Captions, helper text |
| `--step-0` | `1.0625rem` | Body |
| `--step-1` | `1.3125rem` | Subheadings |
| `--step-2` | `1.75rem` | Section headings |
| `--step-3` | `2.5rem` | Page titles |
| `--measure` | `38rem` | Maximum line length |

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
| `--crimson-deep` | `--accent-hover` | `--accent-hover` |
| `--mist` | `--bg` | `--bg` |
| `--sheet` | `--surface` | `--surface` |
| `--plasma` | `--warning-bg` | `--warning-bg` |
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
| `setThemePreference(pref)` | Sets `data-theme` on `<html>` (removed for `'system'`) and persists the choice |

```ts
import { setThemePreference } from './theme';
setThemePreference('dark'); // 'light' | 'dark' | 'system'
```

The saved theme is applied at startup by `applyStoredTheme()` (no inline script, to keep the CSP strict).

### Theme selector

`ThemeToggle` (`web/src/ui/ThemeToggle.tsx`) is rendered at the end of the header `nav` in `App.tsx`, for
anonymous and signed-in users. It is a native `<select>` with the options Claro, Oscuro and Sistema, labelled
"Tema" (the label is linked with a `useId()` id). Changing it calls `setThemePreference()`, so the choice
applies at once and persists.

- Keyboard and screen readers get the native select behaviour; the control is at least 44 x 44 px and keeps the global focus ring.
- At 30 rem (480 px) and narrower the visible "Tema" label is visually hidden but remains the accessible name, and the header wraps so the controls are never squashed (checked at 360 px, anonymous and signed in).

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

## 9. Components

Base components live in `web/src/ui/` (exported from `index.ts`); their styles are in `ui/ui.css`, which
`main.tsx` imports after `styles.css` so they win over the legacy element rules.

| Component | Status |
|---|---|
| Button, ButtonLink | implemented |
| Field, TextInput, Select | implemented |
| Card | implemented |
| Alert | implemented |
| Table | planned |
| Modal | planned |
| Empty / loading / error states | planned |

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
The heading uses the display font.

### Alert

`<Alert tone title onDismiss>` with `tone` `info` (default), `success`, `warning` or `danger`.

- `danger` and `warning` use `role="alert"` (assertive); `info` and `success` use `role="status"` (polite).
- Each tone has its own icon shape, so meaning never depends on colour alone (WCAG 1.4.1).
- `onDismiss` adds a "Cerrar aviso" button (44 x 44 px, with an accessible name).
