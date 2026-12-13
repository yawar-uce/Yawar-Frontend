#!/usr/bin/env node
// Generates the app icons from the Yawar isotype (YAW-250). One source, one command, the same bytes every time.
//
//   node scripts/build-icons.mjs [--target desktop|android] [--out <folder>]
//
//   desktop (default)  desktop/build/icon.ico  7 sizes (16 24 32 48 64 128 256), every one a PNG, as electron-builder and NSIS take it
//                      desktop/build/icon.png  512 x 512, for electron-builder (Linux, macOS) and the window of a run from sources
//   android            <out>/mipmap-<density>/ic_launcher.png and ic_launcher_round.png (the legacy icons, 48 dp: 48 72 96 144 192 px)
//                      and ic_launcher_foreground.png (the adaptive layer, 108 dp: 108 162 216 324 432 px)
//                      (default <out>: mobile/android/app/src/main/res); the adaptive background colour is ICON_BACKGROUND, written
//                      to values/ic_launcher_background.xml with mipmap-anydpi-v26/ic_launcher.xml and ic_launcher_round.xml
//                      (background colour, foreground drop, and the same drop as the monochrome layer of themed icons)
//
// The source is web/public/icon-maskable.svg (a full-bleed red square with the drop inside the safe zone, see ASSETS.md).
// Desktop and Android launchers show it with rounded corners, so the square is clipped here; a platform that masks it
// itself (adaptive icons) gets the full-bleed square or only the drop. Rendering is by @resvg/resvg-js (MPL-2.0, a dev
// dependency only: nothing of it ships in an app), which draws every size from the vector instead of shrinking a bitmap.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

export const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
export const DESKTOP_PNG_SIZE = 512;
/** Brand red behind the adaptive foreground: the fill of the source. */
export const ICON_BACKGROUND = '#a3132b';
/** Launcher icon edge in px per density (48 dp), and the adaptive foreground (108 dp). */
export const ANDROID_DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
export const ANDROID_LAUNCHER_DP = 48;
export const ANDROID_FOREGROUND_DP = 108;
/** Corner radius of the rounded square, on the 512 grid (about 19 %). */
export const CORNER_RADIUS = 96;

const SOURCE_BACKGROUND = /<rect width="512" height="512" fill="#a3132b"\/>/;
const SVG_ROOT = /^\s*<svg\b[^>]*>([\s\S]*)<\/svg>\s*$/;

/** The inside of the source svg (its drawing, without the root element). Throws when the source is not the one expected. */
function innerOf(source) {
  const inner = SVG_ROOT.exec(source)?.[1];
  if (!inner || !SOURCE_BACKGROUND.test(inner) || !inner.includes('<mask')) {
    throw new Error('icon-maskable.svg is not the source the icon script knows: a 512 x 512 red square and the masked drop.');
  }
  return inner;
}

const frame = (content) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${content}</svg>`;

/** The source with rounded corners (transparent outside them). */
export function roundedSvg(source) {
  return frame(
    `<clipPath id="shape"><rect width="512" height="512" rx="${CORNER_RADIUS}"/></clipPath><g clip-path="url(#shape)">${innerOf(source)}</g>`,
  );
}

/** The source cut to a circle, for the legacy round launcher icon. */
export function circleSvg(source) {
  return frame(`<clipPath id="shape"><circle cx="256" cy="256" r="256"/></clipPath><g clip-path="url(#shape)">${innerOf(source)}</g>`);
}

/** Only the drop, on a transparent background: the foreground layer of an adaptive icon. */
export function foregroundSvg(source) {
  return frame(innerOf(source).replace(SOURCE_BACKGROUND, ''));
}

/** A PNG of `svg` that is `size` px wide and tall. */
export function renderPng(svg, size) {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: size },
    font: { loadSystemFonts: false },
  });
  return Buffer.from(resvg.render().asPng());
}

/** An ICO file holding the PNG images as they are (`[{ size, data }]`, any order; they are stored smallest first). */
export function encodeIco(images) {
  const sorted = [...images].sort((a, b) => a.size - b.size);
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // 1 = icon
  header.writeUInt16LE(sorted.length, 4);

  let offset = header.length + 16 * sorted.length;
  const entries = sorted.map(({ size, data }) => {
    if (size < 1 || size > 256) throw new Error(`An ICO image is 1 to 256 px, not ${size}.`);
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size === 256 ? 0 : size, 0); // 0 means 256
    entry.writeUInt8(size === 256 ? 0 : size, 1);
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...sorted.map(({ data }) => data)]);
}

/** What an ICO file declares: `[{ width, height, bitCount, bytes, offset }]`; throws on anything that is not an ICO. */
export function readIcoDirectory(ico) {
  if (ico.length < 6 || ico.readUInt16LE(0) !== 0 || ico.readUInt16LE(2) !== 1) throw new Error('Not an ICO file.');
  const count = ico.readUInt16LE(4);
  return Array.from({ length: count }, (_, index) => {
    const at = 6 + 16 * index;
    return {
      width: ico.readUInt8(at) || 256,
      height: ico.readUInt8(at + 1) || 256,
      bitCount: ico.readUInt16LE(at + 6),
      bytes: ico.readUInt32LE(at + 8),
      offset: ico.readUInt32LE(at + 12),
    };
  });
}

/** Width and height of a PNG, from its IHDR; throws on anything that is not a PNG. */
export function pngSize(png) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (png.length < 24 || !png.subarray(0, 8).equals(signature) || png.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('Not a PNG file.');
  }
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/** The desktop files, by path relative to desktop/build. */
export function desktopIcons(source) {
  const rounded = roundedSvg(source);
  const images = ICO_SIZES.map((size) => ({ size, data: renderPng(rounded, size) }));
  return new Map([
    ['icon.ico', encodeIco(images)],
    ['icon.png', renderPng(rounded, DESKTOP_PNG_SIZE)],
  ]);
}

/** The Android launcher files, by path relative to the res folder. */
export function androidIcons(source) {
  const square = roundedSvg(source);
  const round = circleSvg(source);
  const foreground = foregroundSvg(source);
  const files = new Map();
  for (const [density, scale] of Object.entries(ANDROID_DENSITIES)) {
    const launcher = Math.round(ANDROID_LAUNCHER_DP * scale);
    const layer = Math.round(ANDROID_FOREGROUND_DP * scale);
    files.set(`mipmap-${density}/ic_launcher.png`, renderPng(square, launcher));
    files.set(`mipmap-${density}/ic_launcher_round.png`, renderPng(round, launcher));
    files.set(`mipmap-${density}/ic_launcher_foreground.png`, renderPng(foreground, layer));
  }
  files.set('mipmap-anydpi-v26/ic_launcher.xml', ADAPTIVE_ICON_XML);
  files.set('mipmap-anydpi-v26/ic_launcher_round.xml', ADAPTIVE_ICON_XML);
  files.set('values/ic_launcher_background.xml', backgroundColorXml());
  return files;
}

/**
 * The adaptive icon (API 26 and newer; the same for the round one). The layers are the colour of the brand and the white
 * drop, transparent around it. The drop is one colour with a hole for the pulse, so the same layer is the monochrome one of
 * the themed icons of Android 13: the launcher uses its alpha and paints it with the colour of the wallpaper.
 */
export const ADAPTIVE_ICON_XML = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
    <monochrome android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`;

/** The colour resource the adaptive icon uses as its background layer: the red of the source. */
export const backgroundColorXml = () => `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${ICON_BACKGROUND}</color>
</resources>
`;

const TARGETS = {
  desktop: { files: desktopIcons, out: 'desktop/build' },
  android: { files: androidIcons, out: 'mobile/android/app/src/main/res' },
};

/** Parses `--target x --out y`; throws on anything else, so a typo does not write icons somewhere unexpected. */
export function parseArguments(argv) {
  const options = { target: 'desktop', out: undefined };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag !== '--target' && flag !== '--out') throw new Error(`Unknown argument "${flag}". Use --target desktop|android and --out <folder>.`);
    const value = argv[(index += 1)];
    if (value === undefined) throw new Error(`${flag} needs a value.`);
    options[flag.slice(2)] = value;
  }
  if (!(options.target in TARGETS)) throw new Error(`Unknown target "${options.target}". Use desktop or android.`);
  return options;
}

/** Writes the icons of a target; returns the files written (paths relative to the output folder). */
export async function main({ root, argv = [], log = console.log }) {
  const { target, out } = parseArguments(argv);
  const outDir = path.resolve(root, out ?? TARGETS[target].out);
  const source = await readFile(path.join(root, 'web', 'public', 'icon-maskable.svg'), 'utf8');
  const files = TARGETS[target].files(source);
  for (const [name, data] of files) {
    const file = path.join(outDir, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, data);
    log(`${path.relative(root, file) || file} (${data.length} bytes)`);
  }
  return [...files.keys()];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main({ root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), argv: process.argv.slice(2) }).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
