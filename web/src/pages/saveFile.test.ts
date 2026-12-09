import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveFile } from './saveFile';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('saveFile', () => {
  it('clicks a temporary link named after the file, then revokes the URL and removes the link', () => {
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

    saveFile({ blob, fileName: 'yawar-my-data-2026-12-09.json' });

    expect(create).toHaveBeenCalledWith(blob);
    expect(seen).toEqual([
      { href: 'blob:fake-1', download: 'yawar-my-data-2026-12-09.json', attached: true },
    ]);
    expect(revoke).toHaveBeenCalledWith('blob:fake-1');
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('revokes the URL even when the click throws', () => {
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: () => 'blob:fake-2', revokeObjectURL: revoke });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
      throw new Error('blocked');
    });

    expect(() =>
      saveFile({ blob: new Blob(['x']), fileName: 'yawar-my-data.json' }),
    ).toThrow('blocked');
    expect(revoke).toHaveBeenCalledWith('blob:fake-2');
    expect(document.querySelector('a[download]')).toBeNull();
  });
});
