// Builds the web app for the Android client into mobile/dist/web and copies it into the Android project.
import { execFileSync } from 'node:child_process';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build, loadEnv } from 'vite';
import { connectPolicyPlugin } from '../../scripts/connectPolicy.mjs';
import { externalSignInOrigin, targetVariables } from '../../scripts/target.mjs';
import { installShell } from './shellAssets.mjs';

const mobile = path.join(import.meta.dirname, '..');
const web = path.join(mobile, '..', 'web');
const outDir = path.join(mobile, 'dist', 'web');

// Its own PKCE client; every other VITE_* value comes from the environment or web/.env*, as in the web build.
process.env.VITE_KEYCLOAK_CLIENT_ID = 'yawar-mobile';
// Android does not let the app answer the redirect into the silent single sign-on frame.
process.env.VITE_SILENT_SSO = 'off';
Object.assign(process.env, targetVariables(process.env)); // PUBLIC_URL, EDGE_API_URL, WS_URL, YAWAR_ENV

const { VITE_API_URL: apiUrl, VITE_WS_URL: wsUrl, VITE_KEYCLOAK_URL: keycloakUrl } = loadEnv('production', web, 'VITE_');
await build({ root: web, plugins: [connectPolicyPlugin({ apiUrl, wsUrl, keycloakUrl })], build: { outDir, emptyOutDir: true } });
await copyFile(path.join(mobile, 'static', 'error.html'), path.join(outDir, 'error.html'));
// The shell of the app (mobile/shell: theme of the system bars, ...) next to the web app, which does not import it.
await installShell({ shell: path.join(mobile, 'shell'), outDir });

const cli = createRequire(import.meta.url).resolve('@capacitor/cli/package.json');
execFileSync(process.execPath, [path.join(path.dirname(cli), 'bin', 'capacitor'), 'sync', 'android'], {
  cwd: mobile,
  stdio: 'inherit',
});

// A Keycloak outside localhost: AppRedirectWebViewClient reads its origin to keep the sign-in pages in the app. Written
// after the sync, which creates this file anew every time.
const origin = externalSignInOrigin(keycloakUrl || 'http://localhost:8080');
if (origin) {
  const file = path.join(mobile, 'android', 'app', 'src', 'main', 'assets', 'capacitor.config.json');
  const config = JSON.parse(await readFile(file, 'utf8'));
  config.plugins = { ...config.plugins, SignIn: { origin } };
  await writeFile(file, JSON.stringify(config, null, 2));
}
