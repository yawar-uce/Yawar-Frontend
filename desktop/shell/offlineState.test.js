import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createOfflineState, MESSAGES, NO_NETWORK, RECOVERED, RETRYING, SERVICE, STILL_OFFLINE } from './offlineState.js';

const read = (name) => readFileSync(path.join(import.meta.dirname, name), 'utf8');

describe('the offline screen when it opens', () => {
  it('says there is no connection when the computer is offline, whatever the app reported', () => {
    for (const hint of [NO_NETWORK, SERVICE, null]) {
      const view = createOfflineState({ hint, online: false }).start();

      expect(view).toMatchObject({ kind: NO_NETWORK, title: 'No hay conexión', retry: false });
      expect(view.status).toBe('Sin conexión. Esperando a que vuelva la red…');
    }
  });

  it('says the service does not respond when the computer is online and the server did not answer', () => {
    const view = createOfflineState({ hint: SERVICE, online: true }).start();

    expect(view).toMatchObject({ kind: SERVICE, title: 'El servicio no responde', retry: false, status: '' });
    expect(view.detail).toContain('Tu equipo parece tener conexión');
  });

  it('says there is no connection when the system reported a disconnection, even if the browser still says online', () => {
    expect(createOfflineState({ hint: NO_NETWORK, online: true }).start().kind).toBe(NO_NETWORK);
  });

  it('treats an unknown hint, or no hint, as a service that does not answer', () => {
    expect(createOfflineState({ hint: 'whatever', online: true }).start().kind).toBe(SERVICE);
    expect(createOfflineState({ hint: undefined, online: undefined }).start().kind).toBe(SERVICE);
  });
});

describe('trying again', () => {
  it('goes back to the page when the button is pressed, and says it is trying', () => {
    const state = createOfflineState({ hint: SERVICE, online: true });

    expect(state.retryRequested()).toMatchObject({ retry: true, status: RETRYING, kind: SERVICE });
  });

  it('does not navigate when the button is pressed while the computer is still offline, and says so', () => {
    const state = createOfflineState({ hint: NO_NETWORK, online: false });

    const view = state.retryRequested();

    expect(view).toMatchObject({ retry: false, status: STILL_OFFLINE, kind: NO_NETWORK });
    expect(STILL_OFFLINE).toBe('Sigue sin conexión. Yawar lo intentará cuando vuelva la red.');
    // Once the network is back the next press tries again.
    expect(state.networkBack().retry).toBe(true);
    expect(state.retryRequested()).toMatchObject({ retry: true, status: RETRYING });
  });

  it('goes back by itself, once, when the system says the network is back, and clears the old failure', () => {
    const state = createOfflineState({ hint: NO_NETWORK, online: false });

    const back = state.networkBack();

    expect(back).toMatchObject({ retry: true, status: RECOVERED });
    expect(back.kind).toBe(SERVICE); // were it to fail again, it is the server, not the network
  });

  it('does not try on its own when the network goes away', () => {
    const state = createOfflineState({ hint: SERVICE, online: true });

    const lost = state.networkLost();

    expect(lost).toMatchObject({ retry: false, kind: NO_NETWORK, title: 'No hay conexión' });
    expect(lost.status).toBe(MESSAGES[NO_NETWORK].waiting);
  });

  it('follows the network through a loss and a return, trying only on the return', () => {
    const state = createOfflineState({ hint: SERVICE, online: true });

    const steps = [state.networkLost(), state.networkLost(), state.networkBack(), state.retryRequested()];

    expect(steps.map((step) => step.retry)).toEqual([false, false, true, true]);
    expect(steps.map((step) => step.kind)).toEqual([NO_NETWORK, NO_NETWORK, SERVICE, SERVICE]);
  });

  it('never asks for a clock: there is no polling, only the button and the online event', () => {
    const logic = read('offlineState.js') + read('offline.js');

    expect(logic).not.toMatch(/setInterval|setTimeout|requestAnimationFrame|fetch\(|XMLHttpRequest|WebSocket/);
    expect(read('offline.js')).toContain("addEventListener('online'");
    expect(read('offline.js')).toContain("addEventListener('offline'");
  });
});

describe('the messages', () => {
  it('are in Spanish, tell what happened and what to do, and have no technical jargon', () => {
    for (const { title, detail } of Object.values(MESSAGES)) {
      expect(title.length).toBeGreaterThan(5);
      expect(detail).toMatch(/[.]$/);
      expect(`${title} ${detail}`).not.toMatch(/\b(error|timeout|ERR_|DNS|HTTP|socket)\b/i);
    }
    expect(MESSAGES[NO_NETWORK].detail).toContain('«Reintentar»');
    expect(MESSAGES[NO_NETWORK].detail).toBe(
      'Revisa tu conexión a internet. Yawar lo intentará de nuevo cuando vuelva la conexión, o pulsa «Reintentar».',
    );
  });
});

describe('the page', () => {
  const html = read('offline.html');

  it('is Spanish, has one level-1 heading, a status region and a button named «Reintentar»', () => {
    expect(html).toContain('<html lang="es">');
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toMatch(/<p id="status"[^>]*role="status"[^>]*aria-live="polite"/);
    expect(html).toMatch(/<button id="retry"[^>]*type="button">Reintentar<\/button>/);
    expect(html).toContain('<main');
  });

  it('works under its Content-Security-Policy: no inline script, no inline style, no event handler attribute, own files only', () => {
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/); // every script has a src
    expect(html).not.toMatch(/<style\b|\sstyle=|\son[a-z]+=/i);
    for (const [, url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) expect(url, url).toMatch(/^\/_shell\/[\w.]+$/);
  });

  it('is the starting point of the markup the script fills: the ids it uses exist', () => {
    const glue = read('offline.js');

    for (const [, id] of glue.matchAll(/getElementById\('([^']+)'\)/g)) expect(html, id).toContain(`id="${id}"`);
  });

  it('moves the focus to the heading on arrival, and the button is in the normal tab order', () => {
    expect(html).toContain('<h1 id="title" tabindex="-1">');
    expect(read('offline.js')).toContain('title.focus()');
    expect(html).not.toMatch(/<button[^>]*tabindex="-/);
  });

  it('shows the same text as the Spanish message of the service while the script has not run', () => {
    expect(html).toContain(MESSAGES[SERVICE].title);
    expect(html).toContain(MESSAGES[SERVICE].detail);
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
  const css = read('shell.css');
  const block = (source) => Object.fromEntries([...source.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map(([, name, value]) => [name, value.toLowerCase()]));
  const light = block(/:root\s*\{([^}]*)\}/.exec(css)[1]);
  const dark = { ...light, ...block(/prefers-color-scheme:\s*dark\)\s*\{\s*:root\s*\{([^}]*)\}/.exec(css)[1]) };
  const themes = { light, dark };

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

  it('uses the background of the window and the colours of the app', () => {
    expect(light.bg).toBe('#f1f2ee');
    expect(dark.bg).toBe('#14101c');
  });

  it('has a button of at least 44 px and a visible focus ring', () => {
    expect(css).toMatch(/\.shell__button\s*\{[^}]*min-height:\s*44px/);
    expect(css).toMatch(/\.shell__button:focus-visible\s*\{[^}]*outline:\s*3px solid var\(--focus\)/);
  });
});
