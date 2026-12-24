// Builds the web app for the desktop client into desktop/dist and records the Keycloak URL it was built with.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build, loadEnv } from 'vite';
import { connectPolicyPlugin } from '../../scripts/connectPolicy.mjs';
import { targetVariables } from '../../scripts/target.mjs';
import { splashPlugin } from '../src/splash.js';

const desktop = path.join(import.meta.dirname, '..');
const web = path.join(desktop, '..', 'web');
const dist = path.join(desktop, 'dist');

// Its own PKCE client; every other VITE_* value comes from the environment or web/.env*, as in the web build.
process.env.VITE_KEYCLOAK_CLIENT_ID = 'yawar-desktop';
Object.assign(process.env, targetVariables(process.env)); // PUBLIC_URL, EDGE_API_URL, WS_URL, YAWAR_ENV
const env = loadEnv('production', web, 'VITE_');
const addresses = { apiUrl: env.VITE_API_URL, wsUrl: env.VITE_WS_URL, keycloakUrl: env.VITE_KEYCLOAK_URL };

// The loading screen is added to this build only (src/splash.js); web and mobile keep their index.html as it is.
await build({ root: web, plugins: [splashPlugin(), connectPolicyPlugin(addresses)], build: { outDir: path.join(dist, 'web'), emptyOutDir: true } });
await mkdir(dist, { recursive: true });
await writeFile(
  path.join(dist, 'config.json'),
  JSON.stringify({ keycloakUrl: env.VITE_KEYCLOAK_URL || 'http://localhost:8080' }),
);
