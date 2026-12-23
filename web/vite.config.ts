import react from '@vitejs/plugin-react';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { defineConfig, type Plugin } from 'vitest/config';
import { fontPreload } from './src/build/fontPreload';
import { chunkFileName } from './src/build/staffCore';

/** Packages whose licence we must ship with the build: the icon library and the two self-hosted fonts. */
const LICENSED_PACKAGES = [
  'lucide-react',
  '@fontsource-variable/bricolage-grotesque',
  '@fontsource-variable/atkinson-hyperlegible-next',
] as const;

/**
 * Emits `third-party-licenses.txt` next to the bundle with the licence text of each package above, read from
 * node_modules at build time. Fails the build when a package or its LICENSE file is missing, so we never ship
 * without the notices. It only runs in `vite build`: Vitest and the dev server ignore it.
 */
function thirdPartyLicenses(): Plugin {
  return {
    name: 'yawar-third-party-licenses',
    apply: 'build',
    generateBundle() {
      const require = createRequire(import.meta.url);
      const sections = LICENSED_PACKAGES.map((name) => {
        const dir = dirname(require.resolve(`${name}/package.json`));
        const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].map((f) => `${dir}/${f}`).find((f) => existsSync(f));
        if (!file) throw new Error(`third-party-licenses: no LICENSE file found for ${name} in ${dir}`);
        const { version } = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')) as { version: string };
        return `${name} ${version}\n${'='.repeat(60)}\n${readFileSync(file, 'utf8').trim()}\n`;
      });
      this.emitFile({ type: 'asset', fileName: 'third-party-licenses.txt', source: sections.join('\n\n') });
    },
  };
}

export default defineConfig({
  plugins: [react(), thirdPartyLicenses(), fontPreload()],
  server: { port: 5173, strictPort: true },
  // dist/.vite/manifest.json: which chunks and stylesheets each lazy route needs. scripts/check-bundle-size.mjs reads it to
  // budget a route as a whole. It only lists file names, so it is harmless if served.
  build: { manifest: true, rolldownOptions: { output: { chunkFileNames: chunkFileName } } },
  test: {
    name: 'web',
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
  },
});
