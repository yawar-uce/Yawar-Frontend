import type { HtmlTagDescriptor, Plugin } from 'vite';

/**
 * The two web fonts the first paint of `/` needs: the `latin` subset of Bricolage Grotesque (the h1 and the headings) and of
 * Atkinson Hyperlegible Next (the text). The fonts are emitted by Vite with a content hash in the file name, so the page
 * cannot name them by hand. A face is only requested once the CSS has been parsed, the layout has found text that needs it
 * and the stylesheet's own download is over; a `preload` in the HTML starts the download with the document instead, which is
 * what makes the swap from the fallback font land early (and, with the metric-matched fallback faces of tokens.css, move
 * little). The `latin-ext` and `vietnamese` subsets are not preloaded: the browser fetches them only for the characters
 * that need them, which Spanish text rarely does.
 */
export const PRELOADED_FONTS: readonly RegExp[] = [
  /(^|\/)bricolage-grotesque-latin-standard-normal-[\w-]+\.woff2$/,
  /(^|\/)atkinson-hyperlegible-next-latin-wght-normal-[\w-]+\.woff2$/,
];

/** The `<link rel="preload">` tags for the fonts found among the emitted files, in the order of PRELOADED_FONTS. */
export function fontPreloadTags(fileNames: readonly string[], base = '/'): HtmlTagDescriptor[] {
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return PRELOADED_FONTS.flatMap((pattern) => {
    const fileName = fileNames.find((name) => pattern.test(name));
    if (!fileName) throw new Error(`font-preload: no emitted file matches ${pattern}; was the font import removed or renamed?`);
    return [
      {
        tag: 'link',
        // Fonts are always fetched in CORS mode, so a preload without `crossorigin` would be fetched twice.
        attrs: { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: true, href: `${prefix}${fileName}` },
        // 'head', not 'head-prepend': the links go after `<meta charset>` (which must be within the first 1024 bytes) and
        // still start the download long before the fonts are asked for by the layout.
        injectTo: 'head',
      } satisfies HtmlTagDescriptor,
    ];
  });
}

/** Adds the preload links to the built `index.html`. It only runs in `vite build`; the dev server serves the fonts from source. */
export function fontPreload(): Plugin {
  let base = '/';
  return {
    name: 'yawar-font-preload',
    apply: 'build',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, context) {
        // Fails the build when a font can not be found, so the preload never silently disappears.
        return fontPreloadTags(Object.keys(context.bundle ?? {}), base);
      },
    },
  };
}
