import { readFileSync } from 'node:fs';
import path from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { aboutDetails, APP_NAME, BACKGROUND, backgroundFor, COPYRIGHT } from './appInfo.js';

const desktop = path.join(import.meta.dirname, '..');
const manifest = JSON.parse(readFileSync(path.join(desktop, 'package.json'), 'utf8'));
const config = load(readFileSync(path.join(desktop, 'electron-builder.yml'), 'utf8'));
const tokens = readFileSync(path.join(desktop, '..', 'web', 'src', 'tokens.css'), 'utf8');

describe('aboutDetails', () => {
  it('is the Spanish "Acerca de Yawar" box with the version it is given, the copyright and one button', () => {
    const about = aboutDetails('1.2.3');

    expect(about.title).toBe('Acerca de Yawar');
    expect(about.message).toBe('Yawar');
    expect(about.detail).toContain('Versión 1.2.3');
    expect(about.detail).toContain(COPYRIGHT);
    expect(about.buttons).toEqual(['Aceptar']);
    expect(about.type).toBe('info');
  });

  it('shows the version of package.json when the app gives it, the single place the version is written', () => {
    expect(aboutDetails(manifest.version).detail).toContain(`Versión ${manifest.version}`);
  });
});

describe('the identity', () => {
  it('is the name and the copyright of the builder configuration', () => {
    expect(APP_NAME).toBe(config.productName);
    expect(COPYRIGHT).toBe(config.copyright);
  });
});

describe('the window background', () => {
  /** `--bg` of the first light block and of the dark one. */
  const bg = (block) => new RegExp(`${block}[^}]*?--bg:\\s*(#[0-9a-f]{6})`, 'i').exec(tokens)?.[1].toLowerCase();

  it('is the page background of the web app in the light and the dark theme, so the window never flashes another colour', () => {
    expect(BACKGROUND.light).toBe(bg(':root \\{'));
    expect(BACKGROUND.dark).toBe(bg("\\[data-theme='dark'\\]"));
  });

  it('follows the system theme', () => {
    expect(backgroundFor(false)).toBe('#f1f2ee');
    expect(backgroundFor(true)).toBe('#14101c');
  });
});
