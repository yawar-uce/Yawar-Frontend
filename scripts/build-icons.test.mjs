import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  ANDROID_DENSITIES,
  androidIcons,
  circleSvg,
  desktopIcons,
  encodeIco,
  foregroundSvg,
  ICO_SIZES,
  main,
  parseArguments,
  pngSize,
  readIcoDirectory,
  renderPng,
  roundedSvg,
} from './build-icons.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let source;

beforeAll(async () => {
  source = await readFile(path.join(root, 'web', 'public', 'icon-maskable.svg'), 'utf8');
});

/** RGBA of the pixel (x, y) of an svg drawn at `size` px. */
function pixel(svg, size, x, y) {
  const { pixels, width } = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render();
  const at = (y * width + x) * 4;
  return [...pixels.subarray(at, at + 4)];
}

describe('the ICO file', () => {
  it('declares the seven sizes, smallest first, each a 32-bit PNG that is as large as the entry says', () => {
    const ico = desktopIcons(source).get('icon.ico');
    const directory = readIcoDirectory(ico);

    expect(directory.map((entry) => entry.width)).toEqual(ICO_SIZES);
    expect(directory.map((entry) => entry.width)).toEqual([16, 24, 32, 48, 64, 128, 256]);
    for (const entry of directory) {
      expect(entry.height).toBe(entry.width);
      expect(entry.bitCount).toBe(32);
      const image = ico.subarray(entry.offset, entry.offset + entry.bytes);
      expect(pngSize(image)).toEqual({ width: entry.width, height: entry.width });
    }
  });

  it('stores 256 as 0 in the directory, as the format says, and the images follow the directory without gaps', () => {
    const ico = desktopIcons(source).get('icon.ico');

    expect(ico.readUInt8(6 + 16 * 6)).toBe(0); // the seventh entry, 256 px
    const directory = readIcoDirectory(ico);
    expect(directory[0].offset).toBe(6 + 16 * directory.length);
    directory.slice(1).forEach((entry, index) => expect(entry.offset).toBe(directory[index].offset + directory[index].bytes));
    const last = directory.at(-1);
    expect(last.offset + last.bytes).toBe(ico.length);
  });

  it('refuses an image outside 1 to 256 px and a file that is not an ICO', () => {
    expect(() => encodeIco([{ size: 512, data: Buffer.alloc(1) }])).toThrow('1 to 256 px');
    expect(() => readIcoDirectory(Buffer.from('not an icon'))).toThrow('Not an ICO file');
    expect(() => pngSize(Buffer.alloc(40))).toThrow('Not a PNG file');
  });
});

describe('the desktop files', () => {
  it('are icon.ico and a 512 px icon.png, the same bytes on every run', () => {
    const first = desktopIcons(source);
    const second = desktopIcons(source);

    expect([...first.keys()]).toEqual(['icon.ico', 'icon.png']);
    expect(pngSize(first.get('icon.png'))).toEqual({ width: 512, height: 512 });
    for (const [name, data] of first) expect(data.equals(second.get(name)), name).toBe(true);
  });

  it('have rounded corners: transparent at the corner, brand red near the edge, white in the drop', () => {
    const rounded = roundedSvg(source);

    expect(pixel(rounded, 256, 0, 0)[3]).toBe(0);
    expect(pixel(rounded, 256, 255, 0)[3]).toBe(0);
    expect(pixel(rounded, 256, 128, 6)).toEqual([0xa3, 0x13, 0x2b, 255]);
    // The drop is white where the pulse does not cut it: the middle of its body, above the pulse line.
    expect(pixel(rounded, 256, 128, 100)).toEqual([255, 255, 255, 255]);
  });

  it('draw every size from the vector: the 16 px image is not empty and is not a copy of the 256 px one', () => {
    const small = renderPng(roundedSvg(source), 16);
    const large = renderPng(roundedSvg(source), 256);

    expect(pngSize(small)).toEqual({ width: 16, height: 16 });
    expect(small.length).toBeLessThan(large.length);
    expect(pixel(roundedSvg(source), 16, 8, 8)[3]).toBe(255);
  });

  it('are the ones committed: the ICO and the PNG in desktop/build have the sizes the installer needs', async () => {
    const ico = await readFile(path.join(root, 'desktop', 'build', 'icon.ico'));
    const png = await readFile(path.join(root, 'desktop', 'build', 'icon.png'));

    expect(readIcoDirectory(ico).map((entry) => entry.width)).toEqual(ICO_SIZES);
    expect(pngSize(png)).toEqual({ width: 512, height: 512 });
  });
});

describe('the Android files', () => {
  it('are a launcher, a round launcher and an adaptive foreground per density, 48 dp and 108 dp, and three XML files', () => {
    const files = androidIcons(source);

    expect(files.size).toBe(Object.keys(ANDROID_DENSITIES).length * 3 + 3);
    expect(pngSize(files.get('mipmap-mdpi/ic_launcher.png'))).toEqual({ width: 48, height: 48 });
    expect(pngSize(files.get('mipmap-xxxhdpi/ic_launcher_round.png'))).toEqual({ width: 192, height: 192 });
    expect(pngSize(files.get('mipmap-mdpi/ic_launcher_foreground.png'))).toEqual({ width: 108, height: 108 });
    expect(pngSize(files.get('mipmap-xxxhdpi/ic_launcher_foreground.png'))).toEqual({ width: 432, height: 432 });
    expect(pngSize(files.get('mipmap-hdpi/ic_launcher.png'))).toEqual({ width: 72, height: 72 });
  });

  it('have the exact pixel size of every density: 48 dp launchers and 108 dp layers', () => {
    const files = androidIcons(source);
    const launcher = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
    const layer = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };

    expect(Object.keys(ANDROID_DENSITIES)).toEqual(Object.keys(launcher));
    for (const density of Object.keys(launcher)) {
      for (const name of ['ic_launcher', 'ic_launcher_round']) {
        const { width, height } = pngSize(files.get(`mipmap-${density}/${name}.png`));
        expect([name, density, width, height]).toEqual([name, density, launcher[density], launcher[density]]);
      }
      const { width, height } = pngSize(files.get(`mipmap-${density}/ic_launcher_foreground.png`));
      expect([density, width, height]).toEqual([density, layer[density], layer[density]]);
    }
  });

  it('are the files committed in the Android project, byte for byte', async () => {
    const files = androidIcons(source);
    const res = path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'res');

    for (const [name, data] of files) {
      const committed = await readFile(path.join(res, name));
      expect(committed.equals(Buffer.from(data)), `${name} is out of date: run node scripts/build-icons.mjs --target android`).toBe(true);
    }
  });

  it('keep the drop inside the safe zone of the adaptive layer: the circle of 66 dp in the 108 dp square', () => {
    const size = 432; // xxxhdpi: 4 px per dp
    const { pixels, width } = new Resvg(foregroundSvg(source), { fitTo: { mode: 'width', value: size } }).render();
    const radius = (66 / 108) * (size / 2); // 66 dp of 108 dp, as a radius of the layer
    let drawn = 0;
    let farthest = 0;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        if (pixels[(y * width + x) * 4 + 3] === 0) continue;
        drawn += 1;
        farthest = Math.max(farthest, Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2));
      }
    }

    expect(drawn).toBeGreaterThan(0);
    expect(farthest).toBeLessThanOrEqual(radius);
  });

  it('give the same layer as the monochrome one of the themed icons: opaque white with a hole for the pulse', () => {
    const { pixels, width } = new Resvg(foregroundSvg(source), { fitTo: { mode: 'width', value: 216 } }).render();
    const opaque = new Set();
    for (let at = 0; at < pixels.length; at += 4) if (pixels[at + 3] === 255) opaque.add(`${pixels[at]},${pixels[at + 1]},${pixels[at + 2]}`);

    expect([...opaque]).toEqual(['255,255,255']);
    // the pulse is cut out of the drop: transparent where the line crosses its body (16, 25 of the 32 grid), not around it
    const centre = (gridX, gridY) => pixels[(Math.round((gridY - 16.5) * 4.21875 + 108) * width + Math.round((gridX - 16) * 4.21875 + 108)) * 4 + 3];
    expect(centre(18, 25)).toBe(0);
    expect(centre(16, 12)).toBe(255);
    expect(readFileSync(path.join(root, 'mobile', 'android', 'app', 'src', 'main', 'res', 'mipmap-anydpi-v26', 'ic_launcher.xml'), 'utf8')).toContain(
      '<monochrome android:drawable="@mipmap/ic_launcher_foreground" />',
    );
  });

  it('cut the round icon to a circle and leave the foreground transparent but for the drop', () => {
    expect(pixel(circleSvg(source), 256, 4, 4)[3]).toBe(0);
    expect(pixel(circleSvg(source), 256, 128, 6)).toEqual([0xa3, 0x13, 0x2b, 255]);
    expect(pixel(foregroundSvg(source), 256, 4, 4)[3]).toBe(0);
    expect(pixel(foregroundSvg(source), 256, 128, 100)).toEqual([255, 255, 255, 255]);
    expect(pixel(foregroundSvg(source), 256, 128, 6)[3]).toBe(0);
  });
});

describe('the source', () => {
  it('is checked: a different svg stops the script instead of drawing something else', () => {
    expect(() => roundedSvg('<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>')).toThrow('not the source');
    expect(() => foregroundSvg('not an svg')).toThrow('not the source');
  });
});

describe('the command', () => {
  let out;
  afterEach(async () => {
    if (out) await rm(out, { recursive: true, force: true });
    out = undefined;
  });

  it('writes the desktop icons into the folder it is given and says what it wrote', async () => {
    out = await mkdtemp(path.join(tmpdir(), 'yawar-icons-'));
    const lines = [];

    const written = await main({ root, argv: ['--out', out], log: (line) => lines.push(line) });

    expect(written).toEqual(['icon.ico', 'icon.png']);
    expect(lines).toHaveLength(2);
    const ico = await readFile(path.join(out, 'icon.ico'));
    expect(readIcoDirectory(ico)).toHaveLength(7);
  });

  it('writes the Android icons by density with --target android', async () => {
    out = await mkdtemp(path.join(tmpdir(), 'yawar-icons-'));

    const written = await main({ root, argv: ['--target', 'android', '--out', out], log: () => {} });

    expect(written).toContain('mipmap-xhdpi/ic_launcher.png');
    const launcher = await readFile(path.join(out, 'mipmap-xhdpi', 'ic_launcher.png'));
    expect(pngSize(launcher)).toEqual({ width: 96, height: 96 });
  });

  it('rejects an argument or a target it does not know', () => {
    expect(() => parseArguments(['--size', '1'])).toThrow('Unknown argument "--size"');
    expect(() => parseArguments(['--target', 'ios'])).toThrow('Unknown target "ios"');
    expect(() => parseArguments(['--out'])).toThrow('--out needs a value');
    expect(parseArguments([])).toEqual({ target: 'desktop', out: undefined });
  });
});
