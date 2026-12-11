import { describe, expect, it, vi } from 'vitest';
import { createMenuTemplate } from './menu.js';

const actions = () => ({ goHome: vi.fn(), showAbout: vi.fn() });
const build = (isPackaged) => createMenuTemplate({ isPackaged, ...actions() });
const labels = (submenu) => submenu.filter((entry) => entry.type !== 'separator' && entry.visible !== false).map((entry) => entry.label);
const flat = (template) => template.flatMap((menu) => menu.submenu);

describe('the menu', () => {
  it('has the four menus in Spanish: Archivo, Editar, Ver and Ayuda', () => {
    expect(build(true).map((menu) => menu.label)).toEqual(['Archivo', 'Editar', 'Ver', 'Ayuda']);
  });

  it('has Volver al inicio and Salir in Archivo', () => {
    expect(labels(build(true)[0].submenu)).toEqual(['Volver al inicio', 'Salir']);
  });

  it('has undo, redo, cut, copy, paste and select all in Editar', () => {
    expect(labels(build(true)[1].submenu)).toEqual(['Deshacer', 'Rehacer', 'Cortar', 'Copiar', 'Pegar', 'Seleccionar todo']);
  });

  it('has reload, actual size, zoom in, zoom out and full screen in Ver', () => {
    expect(labels(build(true)[2].submenu)).toEqual(['Recargar', 'Tamaño real', 'Acercar', 'Alejar', 'Pantalla completa']);
  });

  it('has Acerca de Yawar in Ayuda, which shows the about box', () => {
    const { showAbout, goHome } = actions();
    const [help] = createMenuTemplate({ isPackaged: true, goHome, showAbout }).slice(3);

    expect(labels(help.submenu)).toEqual(['Acerca de Yawar']);
    help.submenu[0].click();
    expect(showAbout).toHaveBeenCalledTimes(1);
  });

  it('goes home from Volver al inicio, which keeps its id for the way back from a sign-in page', () => {
    const { showAbout, goHome } = actions();
    const [file] = createMenuTemplate({ isPackaged: true, goHome, showAbout });
    const home = file.submenu.find((entry) => entry.id === 'home');

    home.click();

    expect(goHome).toHaveBeenCalledTimes(1);
    expect(home.accelerator).toBe('CmdOrCtrl+Shift+H');
  });

  it('uses the standard roles and shortcuts', () => {
    const entries = flat(build(true));
    const accelerator = (role) => entries.find((entry) => entry.role === role)?.accelerator;

    expect(accelerator('quit')).toBe('CmdOrCtrl+Q');
    expect(accelerator('undo')).toBe('CmdOrCtrl+Z');
    expect(accelerator('redo')).toBe('CmdOrCtrl+Y');
    expect(accelerator('cut')).toBe('CmdOrCtrl+X');
    expect(accelerator('copy')).toBe('CmdOrCtrl+C');
    expect(accelerator('paste')).toBe('CmdOrCtrl+V');
    expect(accelerator('selectAll')).toBe('CmdOrCtrl+A');
    expect(accelerator('reload')).toBe('CmdOrCtrl+R');
    expect(accelerator('resetZoom')).toBe('CmdOrCtrl+0');
    expect(accelerator('zoomIn')).toBe('CmdOrCtrl+Plus');
    expect(accelerator('zoomOut')).toBe('CmdOrCtrl+-');
    expect(accelerator('togglefullscreen')).toBe('F11');
  });

  it('zooms in with Ctrl+= too, through a hidden twin of Acercar (the "+" key needs Shift on most keyboards)', () => {
    const zoomIn = flat(build(true)).filter((entry) => entry.role === 'zoomIn');

    expect(zoomIn.map((entry) => entry.accelerator)).toEqual(['CmdOrCtrl+Plus', 'CmdOrCtrl+=']);
    expect(zoomIn.map((entry) => entry.visible)).toEqual([undefined, false]);
  });

  it('gives no two items the same shortcut', () => {
    const accelerators = flat(build(false)).map((entry) => entry.accelerator).filter(Boolean);

    expect(new Set(accelerators).size).toBe(accelerators.length);
  });

  it('is Spanish all through: every item has a label and none is an English role name', () => {
    for (const entry of flat(build(false)).filter((item) => item.type !== 'separator' && item.visible !== false)) {
      expect(entry.label, JSON.stringify(entry)).toMatch(/^[A-ZÁÉÍÓÚ][\p{L} ]+$/u);
    }
  });

  it('has no developer tools in a packaged app, in the menu or by shortcut', () => {
    const entries = flat(build(true));

    expect(entries.some((entry) => entry.role === 'toggleDevTools' || /desarrollo/i.test(entry.label ?? ''))).toBe(false);
    expect(entries.some((entry) => entry.accelerator === 'F12')).toBe(false);
  });

  it('has them only in a run from the sources, as the last item of Ver', () => {
    const view = build(false)[2].submenu;

    expect(view.at(-1)).toMatchObject({ role: 'toggleDevTools', label: 'Herramientas de desarrollo', accelerator: 'F12' });
  });

  it('has no entry that opens a web page of the project: no address of it is on the list of links the app allows', () => {
    const entries = flat(build(true));

    expect(entries.some((entry) => /https?:|github|sitio|proyecto/i.test(JSON.stringify(entry)))).toBe(false);
  });
});
