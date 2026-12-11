import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BACKGROUND } from './appInfo.js';
import { injectSplash, SPLASH_MARKUP, SPLASH_STYLE, splashPlugin } from './splash.js';

const webIndex = readFileSync(path.join(import.meta.dirname, '..', '..', 'web', 'index.html'), 'utf8');
const tokens = readFileSync(path.join(import.meta.dirname, '..', '..', 'web', 'src', 'tokens.css'), 'utf8');
const page = '<!doctype html><html lang="es"><head><title>t</title></head><body><div id="root"></div><script type="module" src="/a.js"></script></body></html>';

/** WCAG relative luminance and contrast ratio of two #rrggbb colours. */
function contrast(a, b) {
  const luminance = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

describe('injectSplash', () => {
  it('puts the loading screen inside the empty root and its style in the head', () => {
    const html = injectSplash(page);

    expect(html).toContain(`<div id="root">${SPLASH_MARKUP}</div>`);
    expect(html).toMatch(/<style id="yawar-splash-style">[\s\S]*<\/style><\/head>/);
    expect(html.indexOf('yawar-splash-style')).toBeLessThan(html.indexOf('<body>'));
    expect(html).toContain('<script type="module" src="/a.js"></script>');
  });

  it('is applied once: a page that has the loader is not changed again', () => {
    const once = injectSplash(page);

    expect(injectSplash(once)).toBe(once);
  });

  it('fails when the web page no longer has an empty root or a head, instead of building an app with no loader', () => {
    expect(() => injectSplash('<html><head></head><body><div id="root"><p>x</p></div></body></html>')).toThrow('needs index.html');
    expect(() => injectSplash('<div id="root"></div>')).toThrow('needs index.html');
  });

  it('works on the real index.html of the web app', () => {
    const html = injectSplash(webIndex);

    expect(html).toContain('<div id="root"><div class="yawar-splash"');
    expect(html).toContain('<script type="module" src="/src/main.tsx"></script>');
    expect(webIndex).not.toContain('yawar-splash'); // the web build itself is untouched
  });

  it('is a Vite plugin that runs after the others, on the html only', () => {
    const plugin = splashPlugin();

    expect(plugin.name).toBe('yawar-desktop-splash');
    expect(plugin.transformIndexHtml.order).toBe('post');
    expect(plugin.transformIndexHtml.handler(page)).toBe(injectSplash(page));
  });
});

describe('the loading screen', () => {
  it('says «Cargando…» in a status region and hides the decorative isotype from assistive technology', () => {
    expect(SPLASH_MARKUP).toContain('role="status"');
    expect(SPLASH_MARKUP).toContain('aria-live="polite"');
    expect(SPLASH_MARKUP).toContain('>Cargando…</p>');
    expect(SPLASH_MARKUP).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  it('needs no network: no address, no image, no font, no script, no stylesheet link', () => {
    const everything = SPLASH_MARKUP + SPLASH_STYLE;

    expect(everything).not.toMatch(/https?:|\/\/|@import|@font-face|<script|<link|<img|src=/i);
    expect(everything.match(/url\(([^)]*)\)/g)).toEqual(['url(#yawar-splash-pulse)']); // only the mask inside the svg
  });

  it('follows the system theme with the colours of the app, and stops moving for whoever asks for less motion', () => {
    expect(SPLASH_STYLE).toContain(`background:${BACKGROUND.light}`);
    expect(SPLASH_STYLE).toMatch(new RegExp(`prefers-color-scheme:dark\\)\\{\\.yawar-splash\\{background:${BACKGROUND.dark}`));
    expect(SPLASH_STYLE).toContain('prefers-reduced-motion:reduce');
  });

  it('uses colours of tokens.css, and its text has the 4.5:1 contrast AA asks for in both themes', () => {
    for (const color of ['#221b33', '#f3eff8', '#a3132b', '#ff8d9b']) expect(tokens.toLowerCase()).toContain(color);
    expect(contrast('#221b33', BACKGROUND.light)).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#f3eff8', BACKGROUND.dark)).toBeGreaterThanOrEqual(4.5);
    // The isotype is a graphic: 3:1 is the minimum for it.
    expect(contrast('#a3132b', BACKGROUND.light)).toBeGreaterThanOrEqual(3);
    expect(contrast('#ff8d9b', BACKGROUND.dark)).toBeGreaterThanOrEqual(3);
  });

  it('covers the whole window and has the same drop as the isotype of the web app', () => {
    const isotype = readFileSync(path.join(import.meta.dirname, '..', '..', 'web', 'src', 'brand', 'Isotype.tsx'), 'utf8');
    const drop = /<path\s+fill="white"\s+d="([^"]+)"/.exec(isotype)?.[1];

    expect(SPLASH_STYLE).toContain('position:fixed;inset:0');
    expect(drop).toBeTruthy();
    expect(SPLASH_MARKUP).toContain(`d="${drop}"`);
  });
});
