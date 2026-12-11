import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { APP_ID, APP_NAME } from './appInfo.js';

const desktop = path.join(import.meta.dirname, '..');
const read = (...parts) => readFileSync(path.join(desktop, ...parts), 'utf8');
const config = load(read('electron-builder.yml'));
const manifest = JSON.parse(read('package.json'));

/** Sizes declared by the directory of an ICO file. */
function icoSizes(file) {
  const ico = readFileSync(file);
  return Array.from({ length: ico.readUInt16LE(4) }, (_, index) => ico.readUInt8(6 + 16 * index) || 256);
}

describe('the builder configuration', () => {
  it('is valid for the schema of the installed electron-builder, which is what would stop a build on an unknown option', async () => {
    const { validateConfiguration } = createRequire(import.meta.url)('app-builder-lib/out/util/config/config.js');

    await expect(validateConfiguration(config, { isEnabled: false, add: () => {} })).resolves.toBeUndefined();
    // The check is real: an option the schema does not know is refused.
    await expect(validateConfiguration({ ...config, win: { ...config.win, noSuchOption: true } }, { isEnabled: false, add: () => {} })).rejects.toThrow();
  });
});

describe('the identity of the app', () => {
  it('is the same in the builder configuration, the manifest and the constants the code uses', () => {
    expect(config.appId).toBe(APP_ID);
    expect(config.productName).toBe(APP_NAME);
    expect(manifest.productName).toBe(APP_NAME);
    expect(config.nsis.shortcutName).toBe(APP_NAME);
    expect(config.nsis.uninstallDisplayName).toBe(APP_NAME);
  });

  it('names the publisher, the description and the copyright that become the file properties of Yawar.exe', () => {
    expect(manifest.author).toBe('Yawar'); // electron-builder takes the company name of the file properties from it
    expect(manifest.description).toMatch(/donación de sangre/);
    expect(config.copyright).toMatch(/^Copyright © 20\d\d Yawar$/);
  });

  it('edits the resources of the executable (icon, properties) and only skips the signature, of which there is none yet', () => {
    expect(config.win.signAndEditExecutable).not.toBe(false);
    expect(config.win.signExecutable).toBe(false);
    expect(config.win.certificateFile).toBeUndefined();
    expect(config.win.cscLink).toBeUndefined();
  });
});

describe('the version', () => {
  it('is written once, as the version of desktop/package.json, and nothing in the builder file repeats it', () => {
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(config.version).toBeUndefined();
    expect(config.buildVersion).toBeUndefined();
    expect(config.extraMetadata).toBeUndefined();
    expect(read('electron-builder.yml')).not.toContain(manifest.version);
  });

  it('is in the name of every file the build writes: the installer, the zip and the portable exe', () => {
    const names = [config.artifactName, config.nsis.artifactName, config.portable.artifactName];

    for (const name of names) expect(name).toContain('${version}');
    expect(new Set(names).size).toBe(3);
    expect(config.nsis.artifactName).toBe('Yawar-Setup-${version}-${arch}.${ext}');
  });
});

describe('the Windows installer', () => {
  it('is an NSIS target next to the zip', () => {
    expect(config.win.target).toEqual([
      { target: 'nsis', arch: 'x64' },
      { target: 'zip', arch: 'x64' },
    ]);
  });

  it('is the assisted installer for the current user by default, in Spanish, with no licence page', () => {
    expect(config.nsis.oneClick).toBe(false);
    expect(config.nsis.perMachine).toBe(false);
    expect(config.nsis.allowElevation).toBe(true);
    expect(config.nsis.language).toBe('1034'); // Spanish
    expect(config.nsis.installerLanguages).toEqual(['es_ES']);
    expect(config.nsis.license).toBeUndefined();
    const buildDir = readdirSync(path.join(desktop, 'build')).map((name) => name.toLowerCase());
    expect(buildDir.filter((name) => /^(license|eula)/.test(name))).toEqual([]);
  });

  it('keeps the shortcuts and the data of the user: both shortcuts, no start menu folder, data deleted on uninstall', () => {
    expect(config.nsis.createDesktopShortcut).toBe('always');
    expect(config.nsis.createStartMenuShortcut).toBe(true);
    expect(config.nsis.menuCategory).toBe(false);
    // Privacy first: cookies and session data must not survive an uninstall.
    expect(config.nsis.deleteAppDataOnUninstall).toBe(true);
  });

  it('uses the Yawar icon for the executable, the installer and the uninstaller: an ICO with the 256 px image', () => {
    for (const icon of [config.win.icon, config.nsis.installerIcon, config.nsis.uninstallerIcon, config.nsis.installerHeaderIcon]) {
      expect(icon).toBe('icon.ico');
    }
    const file = path.join(desktop, config.directories.buildResources, 'icon.ico');
    expect(existsSync(file)).toBe(true);
    expect(icoSizes(file)).toEqual([16, 24, 32, 48, 64, 128, 256]);
  });
});

describe('the files in the package', () => {
  const patterns = config.files.filter((pattern) => !pattern.startsWith('!'));

  it('include every source file the app imports, so a module added to src/ is never left out of the installer', () => {
    const sources = readdirSync(path.join(desktop, 'src')).filter((name) => name.endsWith('.js') && !name.endsWith('.test.js'));

    expect(sources).toContain('main.js');
    expect(patterns).toContain('src/**/*.js');
    expect(config.files).toContain('!src/**/*.test.js');
    // The pattern is `src/**/*.js`: a source file elsewhere (or another extension) would not be packed.
    for (const name of sources) expect(name).toMatch(/^[A-Za-z]+\.js$/);
  });

  it('carry the web build, its configuration, the manifest, the window icon and the pages of the shell', () => {
    expect(patterns).toEqual(expect.arrayContaining(['package.json', 'dist/web/**', 'dist/config.json', 'build/icon.png', 'shell/**']));
    expect(config.files).toContain('!shell/**/*.test.js');
    expect(existsSync(path.join(desktop, 'build', 'icon.png'))).toBe(true);
    expect(existsSync(path.join(desktop, 'shell', 'offline.html'))).toBe(true);
  });

  it('cover every folder the main process reads at run time, so nothing it needs is left out of the installer', () => {
    const main = readFileSync(path.join(desktop, 'src', 'main.js'), 'utf8');
    const folders = [...main.matchAll(/import\.meta\.dirname,\s*'\.\.',\s*'([\w-]+)'/g)].map((match) => match[1]);

    expect(folders.sort()).toEqual(['build', 'dist', 'shell']);
    for (const folder of folders) {
      expect(patterns.some((pattern) => pattern.startsWith(`${folder}/`)), folder).toBe(true);
    }
    // And every module it imports is a file of src/, which the `src/**/*.js` pattern packs.
    for (const [, file] of main.matchAll(/from '\.\/([\w]+\.js)'/g)) {
      expect(existsSync(path.join(desktop, 'src', file)), file).toBe(true);
    }
  });

  it('keep the build output out of git', () => {
    expect(config.directories.output).toBe('dist/release');
    expect(readFileSync(path.join(desktop, '..', '.gitignore'), 'utf8').split('\n')).toContain('dist/');
  });
});

describe('the commands', () => {
  it('build the installer for Windows without publishing, next to the portable and the zip commands that already existed', () => {
    expect(manifest.scripts['dist:win:installer']).toBe('npm run build && electron-builder --win nsis --x64 --publish never');
    expect(manifest.scripts['dist:win:portable']).toBe('npm run build && electron-builder --win portable --x64 --publish never');
    expect(manifest.scripts['dist:win']).toBe('npm run build && electron-builder --win --publish never');
    // The zip needs neither the installer tooling nor Wine, so it is the build to check the configuration on Linux.
    expect(manifest.scripts['dist:win:zip']).toBe('npm run build && electron-builder --win zip --x64 --publish never');
  });
});
