/**
 * Identity of the app. These are the values electron-builder reads from desktop/electron-builder.yml (appId, productName);
 * a test keeps both in line. The version is NOT here: it is the `version` of desktop/package.json, which electron-builder
 * stamps on the installer and the executable and which `app.getVersion()` returns.
 */
export const APP_ID = 'ec.yawar.desktop';
export const APP_NAME = 'Yawar';
