import { expect, test, type Page } from '@playwright/test';
import { mockBackend } from './mockBackend';

// The landing at 390 px while the web fonts arrive fast, 2 s late or never (YAW-247). The page renders at once in the fallback
// font; the metric-matched fallback faces of tokens.css (Arial scaled to the width and height of the web font) must make the
// swap, or its absence, move nothing: CLS under 0.1 in all three cases, and no wait for the fonts before the first paint.
//
// The fallback faces are the local Arial or Liberation Sans. A machine with neither (a minimal Linux, Android) falls back to
// another font and the swap shifts the text; the check needs one of them, so it skips itself there (CI has Liberation Sans).
const FONTS: ReadonlyArray<{ name: string; handle: Parameters<Page['route']>[1] }> = [
  { name: 'fast', handle: (route) => route.continue() },
  {
    name: 'delayed 2 s',
    handle: async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      await route.continue();
    },
  },
  { name: 'failing', handle: (route) => route.abort('failed') },
];

/** True when the browser has Arial or its metric twin, by comparing the width of a text with a known generic font. */
async function hasArialLikeFont(page: Page) {
  return page.evaluate(() => {
    const context = document.createElement('canvas').getContext('2d')!;
    const width = (family: string) => {
      context.font = `32px ${family}`;
      return context.measureText('The quick brown fox jumps over the lazy dog 0123456789').width;
    };
    const reference = width('monospace');
    return ['Arial', '"Liberation Sans"'].some((family) => width(`${family}, monospace`) !== reference);
  });
}

for (const { name, handle } of FONTS) {
  test(`the landing at 390 px shifts nothing when the fonts are ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockBackend(page, ['donor'], undefined, { startSignedIn: false });
    await page.route(/\.woff2/, handle);
    await page.addInitScript(() => {
      const state = { cls: 0 };
      (window as unknown as { __cls: typeof state }).__cls = state;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as unknown as Array<{ value: number; hadRecentInput: boolean }>) {
          if (!entry.hadRecentInput) state.cls += entry.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });

    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    test.skip(!(await hasArialLikeFont(page)), 'needs Arial or Liberation Sans on this machine');
    // Long enough for fonts that arrive after 2 s, and for the session answer, to have swapped in.
    await page.waitForTimeout(3500);

    const { cls, fcp } = await page.evaluate(() => ({
      cls: (window as unknown as { __cls: { cls: number } }).__cls.cls,
      fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? -1,
    }));
    test.info().annotations.push({ type: 'CLS', description: cls.toFixed(4) }, { type: 'FCP (ms)', description: String(Math.round(fcp)) });

    expect(cls).toBeLessThan(0.1);
    // Nothing waits for the fonts: the first paint comes long before the 2 s at which they arrive.
    expect(fcp).toBeGreaterThan(0);
    expect(fcp).toBeLessThan(1500);
  });
}
