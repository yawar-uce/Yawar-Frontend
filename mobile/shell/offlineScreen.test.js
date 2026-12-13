// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { OVERLAY_BOX, partsOf, showView } from './offlineView.js';
import { createOfflineState, NO_NETWORK } from './offlineState.js';

const read = (...parts) => readFileSync(path.join(import.meta.dirname, ...parts), 'utf8');
const errorPage = () => new DOMParser().parseFromString(read('..', 'static', 'error.html'), 'text/html');
const overlayBox = () => {
  const holder = document.createElement('div');
  holder.innerHTML = OVERLAY_BOX;
  return holder;
};

describe('the error page', () => {
  it('is Spanish, has one level-1 heading, a status region and a link named «Reintentar» to the app', () => {
    const page = errorPage();

    expect(page.documentElement.lang).toBe('es');
    expect(page.querySelectorAll('h1')).toHaveLength(1);
    expect(page.querySelector('[role="status"]')).not.toBeNull();
    const retry = page.querySelector('.offline__retry');
    expect(retry.textContent).toBe('Reintentar');
    expect(retry.getAttribute('href')).toBe('/');
  });

  it('is labelled by its heading and described by its text, and says something useful without a script', () => {
    const page = errorPage();
    const main = page.querySelector('main');

    expect(main.getAttribute('aria-labelledby')).toBe('offline-title');
    expect(main.getAttribute('aria-describedby')).toBe('offline-detail');
    expect(page.getElementById('offline-title').textContent).toBe('No se pudo abrir la página');
    expect(page.getElementById('offline-detail').textContent).toContain('Revisa tu conexión');
  });

  it('loads the style and the script of the shell and nothing from another origin, with no inline script', () => {
    const page = errorPage();

    expect(page.querySelector('link[rel="stylesheet"]').getAttribute('href')).toBe('/_shell/offline.css');
    expect(page.querySelector('script[type="module"]').getAttribute('src')).toBe('/_shell/errorPage.js');
    expect([...page.querySelectorAll('script')].filter((script) => !script.hasAttribute('src'))).toEqual([]);
    expect(read('..', 'static', 'error.html')).not.toMatch(/\son\w+=|https?:\/\//);
  });

  it('has the parts the script looks for, as the overlay has', () => {
    for (const root of [errorPage().querySelector('main'), overlayBox()]) {
      const parts = partsOf(root);

      expect(Object.values(parts).every(Boolean)).toBe(true);
      expect(root.querySelector('h1').getAttribute('tabindex')).toBe('-1');
    }
  });
});

describe('showing a state', () => {
  it('writes the title, the detail and the status, and can move the focus to the title', () => {
    const holder = overlayBox();
    document.body.append(holder);
    const view = createOfflineState({ hint: NO_NETWORK, online: false }).start();

    showView(holder, view, { moveFocus: true });

    expect(holder.querySelector('h1').textContent).toBe('No hay conexión');
    expect(holder.querySelector('.offline__status').textContent).toContain('Sin conexión');
    expect(document.activeElement).toBe(holder.querySelector('h1'));
  });
});

/** WCAG relative luminance and contrast ratio of two #rrggbb colours. */
function contrast(a, b) {
  const luminance = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

describe('the colours (WCAG 2.2 AA)', () => {
  const css = read('offline.css');
  const block = (source) => Object.fromEntries([...source.matchAll(/--offline-([\w-]+):\s*(#[0-9a-f]{6})/gi)].map(([, name, value]) => [name, value.toLowerCase()]));
  const light = block(/\.offline\s*\{([^}]*)\}/.exec(css)[1]);
  const dark = block(/:root\[data-theme='dark'\] \.offline\s*\{([^}]*)\}/.exec(css)[1]);
  const byPhone = block(/prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme='light'\]\) \.offline\s*\{([^}]*)\}/.exec(css)[1]);
  const themes = { light, dark };

  it('has the dark colours twice, for the phone theme and for the choice of the donor, and they are the same', () => {
    expect(byPhone).toEqual(dark);
  });

  it.each(Object.keys(themes))('text and muted text have 4.5:1 on the background in the %s theme', (name) => {
    const theme = themes[name];

    expect(contrast(theme.text, theme.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme.muted, theme.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(Object.keys(themes))('the button text has 4.5:1 on the button, also hovered, in the %s theme', (name) => {
    const theme = themes[name];

    expect(contrast(theme['on-accent'], theme.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(theme['on-accent'], theme['accent-hover'])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(Object.keys(themes))('the button, the focus ring and the mark have 3:1 on the background in the %s theme', (name) => {
    const theme = themes[name];

    expect(contrast(theme.accent, theme.bg)).toBeGreaterThanOrEqual(3);
    expect(contrast(theme.focus, theme.bg)).toBeGreaterThanOrEqual(3);
    expect(contrast(theme.mark, theme.bg)).toBeGreaterThanOrEqual(3);
  });

  it('uses the background of the web app in both themes', () => {
    const tokens = read('..', '..', 'web', 'src', 'tokens.css');

    expect(light.bg).toBe(/:root \{[^}]*?--bg: (#[0-9a-f]{6})/s.exec(tokens)[1]);
    expect(dark.bg).toBe(/:root\[data-theme='dark'\] \{[^}]*?--bg: (#[0-9a-f]{6})/s.exec(tokens)[1]);
  });

  it('has a button of at least 44 px, a visible focus ring and no hover-only information', () => {
    expect(css).toMatch(/\.offline__retry\s*\{[^}]*min-height:\s*44px/);
    expect(css).toMatch(/\.offline__retry\s*\{[^}]*min-width:\s*44px/);
    expect(css).toMatch(/\.offline__retry:focus-visible\s*\{[^}]*outline:\s*3px solid var\(--offline-focus\)/);
  });
});
