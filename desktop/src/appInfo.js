/**
 * Identity of the app. These are the values electron-builder reads from desktop/electron-builder.yml (appId, productName,
 * copyright); a test keeps both in line. The version is NOT here: it is the `version` of desktop/package.json, which
 * electron-builder stamps on the installer and the executable and which `app.getVersion()` returns.
 */
export const APP_ID = 'ec.yawar.desktop';
export const APP_NAME = 'Yawar';
export const COPYRIGHT = 'Copyright © 2026 Yawar';

/**
 * The page background of the web app (`--bg` of web/src/tokens.css, light and dark). The window is painted with it before
 * the first page exists, so opening the app never flashes white; a test keeps it equal to the tokens.
 */
export const BACKGROUND = { light: '#f1f2ee', dark: '#14101c' };

/** The window background for the current system theme. */
export const backgroundFor = (dark) => (dark ? BACKGROUND.dark : BACKGROUND.light);

/** The options of the "Acerca de Yawar" message box. */
export function aboutDetails(version) {
  return {
    type: 'info',
    title: `Acerca de ${APP_NAME}`,
    message: APP_NAME,
    detail: `Versión ${version}\nRed de donación de sangre de Ecuador.\n${COPYRIGHT}`,
    buttons: ['Aceptar'],
    noLink: true,
  };
}
