import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';
import { mockBackend } from './mockBackend';

// The landing at 390 px while the web fonts arrive fast, 2 s late or never (YAW-247). The page renders at once in the fallback
// font; the metric-matched fallback faces of tokens.css (Arial scaled to the width and height of the web font) must make the
// swap, or its absence, move nothing: CLS under 0.1 in all three cases, and no wait for the fonts before the first paint.
//
// The fallback faces exist for Arial (and Liberation Sans / Arimo), Roboto and DejaVu Sans, each with its own measured
// overrides, so the check holds on any machine that has one of them (Windows, macOS, Linux, Android) without depending on
// which: it does not look at the system fonts and does not skip. A machine with none of the three (a font set of its own)
// uses the generic sans and may shift; that case is not supported and not tested.
const FONTS: ReadonlyArray<{ name: string; delayed?: boolean; handle: Parameters<Page['route']>[1] }> = [
  { name: 'fast', handle: (route) => route.continue() },
  {
    name: 'delayed 2 s',
    delayed: true,
    handle: async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      await route.continue();
    },
  },
  { name: 'failing', handle: (route) => route.abort('failed') },
];

for (const { name, delayed, handle } of FONTS) {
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
    // Long enough for fonts that arrive after 2 s, and for the session answer, to have swapped in.
    await page.waitForTimeout(3500);

    const { cls, fcp, fontsArrived } = await page.evaluate(() => ({
      cls: (window as unknown as { __cls: { cls: number } }).__cls.cls,
      fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? -1,
      // When each web font finished downloading, on the same clock as the first paint.
      fontsArrived: performance
        .getEntriesByType('resource')
        .filter((entry) => /\.woff2/.test(entry.name))
        .map((entry) => entry.responseEnd),
    }));
    test.info().annotations.push({ type: 'CLS', description: cls.toFixed(4) }, { type: 'FCP (ms)', description: String(Math.round(fcp)) });

    expect(cls).toBeLessThan(0.1);
    expect(fcp).toBeGreaterThan(0);
    if (delayed) {
      // Nothing waits for the fonts: the first paint happens before any of the delayed fonts has finished downloading. A
      // relative check, so it does not depend on how fast the machine is (a fixed number of ms would).
      expect(fontsArrived.length).toBeGreaterThan(0);
      expect(fcp).toBeLessThan(Math.min(...fontsArrived));
    }
  });
}
