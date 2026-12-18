// The loading screen of the desktop app (YAW-250): the isotype and «Cargando…», drawn by the page itself, before any script
// runs. It is put inside the empty <div id="root"> of the web build's index.html when the desktop build is made (the web
// build and the other clients are untouched), so it is painted with the very first frame of the page and stays up until
// React renders the app, which replaces the content of #root. Nothing is fetched: the markup and the style are inline, there
// is no image, font or address in them.
//
// Colours follow the system theme, as the window background does (see appInfo.js): the tokens `--bg`, `--text` and
// `--accent-text` of web/src/tokens.css, light and dark. The text is 4.5:1 or better on the background in both.

/** Keep the drop in sync with web/src/brand/Isotype.tsx (32 x 32 grid). */
const DROP = 'M16 2.5C16 2.5 5.5 13.6 5.5 20a10.5 10.5 0 0 0 21 0C26.5 13.6 16 2.5 16 2.5Z';

export const SPLASH_MARKUP =
  '<div class="yawar-splash" role="status" aria-live="polite">' +
  '<svg class="yawar-splash__mark" viewBox="0 0 32 32" width="72" height="72" focusable="false" aria-hidden="true">' +
  '<mask id="yawar-splash-pulse" maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">' +
  `<path fill="white" d="${DROP}"/>` +
  '<polyline points="9.5,20.5 13,20.5 15,15.5 18,25 20,20.5 22.5,20.5" fill="none" stroke="black" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' +
  '</mask>' +
  `<path fill="currentColor" mask="url(#yawar-splash-pulse)" d="${DROP}"/>` +
  '</svg>' +
  '<p class="yawar-splash__text">Cargando…</p>' +
  '</div>';

export const SPLASH_STYLE = `.yawar-splash{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:#f1f2ee;color:#a3132b;font:500 1.125rem/1.4 system-ui,"Segoe UI",sans-serif}
.yawar-splash__mark{animation:yawar-splash-pulse 1.6s ease-in-out infinite}
.yawar-splash__text{margin:0;color:#221b33}
@keyframes yawar-splash-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.7;transform:scale(.94)}}
@media (prefers-color-scheme:dark){.yawar-splash{background:#14101c;color:#ff8d9b}.yawar-splash__text{color:#f3eff8}}
@media (prefers-reduced-motion:reduce){.yawar-splash__mark{animation:none}}`;

const EMPTY_ROOT = '<div id="root"></div>';

/**
 * The index.html of the web build with the loading screen inside the empty root and its style at the end of the head.
 * Throws when the page has no empty `<div id="root"></div>` (the web app changed: the loader would not show), and leaves a page
 * that already has the loader as it is.
 */
export function injectSplash(html) {
  if (html.includes('yawar-splash')) return html;
  if (!html.includes(EMPTY_ROOT) || !html.includes('</head>')) {
    throw new Error('The desktop loading screen needs index.html to have <div id="root"></div> and a </head>.');
  }
  return html
    .replace('</head>', () => `<style id="yawar-splash-style">${SPLASH_STYLE}</style></head>`)
    .replace(EMPTY_ROOT, () => `<div id="root">${SPLASH_MARKUP}</div>`);
}

/** A Vite plugin that adds the loading screen to the desktop build only. */
export function splashPlugin() {
  return { name: 'yawar-desktop-splash', transformIndexHtml: { order: 'post', handler: injectSplash } };
}
