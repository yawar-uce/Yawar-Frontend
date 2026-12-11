import { APP_NAME } from './appInfo.js';

/**
 * The application menu, in Spanish, as the template Electron's `Menu.buildFromTemplate` takes (YAW-250). Roles give the
 * behaviour the system expects (undo, copy, zoom, full screen...); every item also names its accelerator, so the shortcuts
 * are the standard ones on every system and a test can read them.
 *
 * - `goHome` and `showAbout` are the two actions the app itself provides.
 * - The developer tools are an entry (and F12 works) only in a run from the sources: a packaged app has no way in.
 * - There is no "project page" entry: the app only opens web links the navigation policy allows, and no address of the
 *   project is on that list.
 */
export function createMenuTemplate({ isPackaged, goHome, showAbout }) {
  const item = (role, label, accelerator) => ({ role, label, accelerator });
  const developer = isPackaged ? [] : [{ type: 'separator' }, item('toggleDevTools', 'Herramientas de desarrollo', 'F12')];

  return [
    {
      label: 'Archivo',
      submenu: [
        { id: 'home', label: 'Volver al inicio', accelerator: 'CmdOrCtrl+Shift+H', click: goHome },
        { type: 'separator' },
        item('quit', 'Salir', 'CmdOrCtrl+Q'),
      ],
    },
    {
      label: 'Editar',
      submenu: [
        item('undo', 'Deshacer', 'CmdOrCtrl+Z'),
        item('redo', 'Rehacer', 'CmdOrCtrl+Y'),
        { type: 'separator' },
        item('cut', 'Cortar', 'CmdOrCtrl+X'),
        item('copy', 'Copiar', 'CmdOrCtrl+C'),
        item('paste', 'Pegar', 'CmdOrCtrl+V'),
        item('selectAll', 'Seleccionar todo', 'CmdOrCtrl+A'),
      ],
    },
    {
      label: 'Ver',
      submenu: [
        item('reload', 'Recargar', 'CmdOrCtrl+R'),
        { type: 'separator' },
        item('resetZoom', 'Tamaño real', 'CmdOrCtrl+0'),
        item('zoomIn', 'Acercar', 'CmdOrCtrl+Plus'),
        // Hidden twin: on most keyboards "+" needs Shift, so Ctrl+= (the key that carries it) zooms in too.
        { role: 'zoomIn', accelerator: 'CmdOrCtrl+=', visible: false },
        item('zoomOut', 'Alejar', 'CmdOrCtrl+-'),
        { type: 'separator' },
        item('togglefullscreen', 'Pantalla completa', 'F11'),
        ...developer,
      ],
    },
    {
      label: 'Ayuda',
      submenu: [{ id: 'about', label: `Acerca de ${APP_NAME}`, click: showAbout }],
    },
  ];
}
