// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { fontPreload, fontPreloadTags } from './fontPreload';

const EMITTED = [
  'assets/index-Dz_XdbzQ.css',
  'assets/atkinson-hyperlegible-next-latin-ext-wght-normal-C6vrW8VD.woff2',
  'assets/atkinson-hyperlegible-next-latin-wght-normal-BcXVPD7q.woff2',
  'assets/bricolage-grotesque-latin-ext-standard-normal-qp-RdZgh.woff2',
  'assets/bricolage-grotesque-latin-standard-normal-C5Lc8Qmc.woff2',
  'assets/bricolage-grotesque-vietnamese-standard-normal-Br4FGdAc.woff2',
];

describe('fontPreloadTags', () => {
  it('preloads the two latin faces only, not latin-ext or vietnamese', () => {
    const hrefs = fontPreloadTags(EMITTED).map((tag) => (tag.attrs as Record<string, unknown>).href);

    expect(hrefs).toEqual([
      '/assets/bricolage-grotesque-latin-standard-normal-C5Lc8Qmc.woff2',
      '/assets/atkinson-hyperlegible-next-latin-wght-normal-BcXVPD7q.woff2',
    ]);
  });

  it('writes a font preload in CORS mode, at the start of the head', () => {
    for (const tag of fontPreloadTags(EMITTED)) {
      expect(tag.tag).toBe('link');
      expect(tag.attrs).toMatchObject({ rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: true });
      expect(tag.injectTo).toBe('head-prepend');
    }
  });

  it('follows the base of the build', () => {
    const [first] = fontPreloadTags(EMITTED, '/app');

    expect((first.attrs as Record<string, unknown>).href).toBe('/app/assets/bricolage-grotesque-latin-standard-normal-C5Lc8Qmc.woff2');
  });

  it('fails the build when a font is not among the emitted files', () => {
    expect(() => fontPreloadTags(EMITTED.filter((name) => !name.includes('atkinson-hyperlegible-next-latin-wght')))).toThrow(
      /no emitted file matches/,
    );
  });
});

describe('fontPreload plugin', () => {
  it('only applies to the build, after the other HTML transforms', () => {
    const plugin = fontPreload();
    const transform = plugin.transformIndexHtml as { order: string };

    expect(plugin.apply).toBe('build');
    expect(transform.order).toBe('post');
  });
});
