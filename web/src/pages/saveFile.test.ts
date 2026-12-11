import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  isNative: vi.fn(() => false),
  writeFile: vi.fn(),
  getUri: vi.fn(),
  deleteFile: vi.fn(),
  share: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: mocks.isNative } }));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {
    writeFile: mocks.writeFile,
    getUri: mocks.getUri,
    deleteFile: mocks.deleteFile,
  },
}));
vi.mock('@capacitor/share', () => ({ Share: { share: mocks.share } }));

import { saveFile } from './saveFile';

beforeEach(() => {
  mocks.isNative.mockReturnValue(false);
  mocks.writeFile.mockResolvedValue({ uri: 'file:///cache/ignored' });
  mocks.getUri.mockResolvedValue({ uri: 'file:///cache/yawar-my-data-2026-12-09.json' });
  mocks.deleteFile.mockResolvedValue(undefined);
  mocks.share.mockResolvedValue({ activityType: 'x' });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('saveFile in a browser or Electron', () => {
  it('clicks a temporary link named after the file, then revokes the URL and removes the link', async () => {
    const create = vi.fn(() => 'blob:fake-1');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const seen: { href: string; download: string; attached: boolean }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      seen.push({
        href: this.getAttribute('href') ?? '',
        download: this.download,
        attached: document.body.contains(this),
      });
    });
    const blob = new Blob(['{}'], { type: 'application/json' });

    await saveFile({ blob, fileName: 'yawar-my-data-2026-12-09.json' });

    expect(create).toHaveBeenCalledWith(blob);
    expect(seen).toEqual([
      { href: 'blob:fake-1', download: 'yawar-my-data-2026-12-09.json', attached: true },
    ]);
    expect(revoke).toHaveBeenCalledWith('blob:fake-1');
    expect(document.querySelector('a[download]')).toBeNull();
    expect(mocks.writeFile).not.toHaveBeenCalled();
    expect(mocks.share).not.toHaveBeenCalled();
  });

  it('revokes the URL even when the click throws', async () => {
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: () => 'blob:fake-2', revokeObjectURL: revoke });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
      throw new Error('blocked');
    });

    await expect(
      saveFile({ blob: new Blob(['x']), fileName: 'yawar-my-data.json' }),
    ).rejects.toThrow('blocked');
    expect(revoke).toHaveBeenCalledWith('blob:fake-2');
    expect(document.querySelector('a[download]')).toBeNull();
  });
});

describe('saveFile in the Android app', () => {
  const file = () => ({
    blob: new Blob(['{"profile":{}}'], { type: 'application/json' }),
    fileName: 'yawar-my-data-2026-12-09.json',
  });

  beforeEach(() => {
    mocks.isNative.mockReturnValue(true);
    Object.assign(URL, { createObjectURL: vi.fn(), revokeObjectURL: vi.fn() });
  });

  it('writes the file into the cache, shares its URI and deletes it afterwards', async () => {
    await saveFile(file());

    expect(mocks.writeFile).toHaveBeenCalledWith({
      path: 'yawar-my-data-2026-12-09.json',
      data: '{"profile":{}}',
      directory: 'CACHE',
      encoding: 'utf8',
    });
    expect(mocks.getUri).toHaveBeenCalledWith({
      path: 'yawar-my-data-2026-12-09.json',
      directory: 'CACHE',
    });
    expect(mocks.share).toHaveBeenCalledWith({
      title: 'yawar-my-data-2026-12-09.json',
      files: ['file:///cache/yawar-my-data-2026-12-09.json'],
    });
    expect(mocks.deleteFile).toHaveBeenCalledWith({
      path: 'yawar-my-data-2026-12-09.json',
      directory: 'CACHE',
    });
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it('keeps a path out of the cache write', async () => {
    await saveFile({ blob: new Blob(['{}']), fileName: '../../evil/yawar-my-data.json' });

    expect(mocks.writeFile.mock.calls[0]?.[0].path).toBe('yawar-my-data.json');
  });

  it('deletes the cached file even when the share fails, and passes the failure on', async () => {
    mocks.share.mockRejectedValue(new Error('no share target'));

    await expect(saveFile(file())).rejects.toThrow('no share target');
    expect(mocks.deleteFile).toHaveBeenCalledTimes(1);
  });

  it('does not treat a cancelled share sheet as an error', async () => {
    mocks.share.mockRejectedValue(new Error('Share canceled'));

    await expect(saveFile(file())).resolves.toBeUndefined();
    expect(mocks.deleteFile).toHaveBeenCalledTimes(1);
  });

  it('ignores a failed delete of the cached copy', async () => {
    mocks.deleteFile.mockRejectedValue(new Error('gone already'));

    await expect(saveFile(file())).resolves.toBeUndefined();
  });

  it('fails without sharing when the file cannot be written', async () => {
    mocks.writeFile.mockRejectedValue(new Error('disk full'));

    await expect(saveFile(file())).rejects.toThrow('disk full');
    expect(mocks.share).not.toHaveBeenCalled();
  });
});
