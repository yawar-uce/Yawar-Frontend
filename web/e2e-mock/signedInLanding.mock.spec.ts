import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';
import { mockBackend } from './mockBackend';

// A signed-in user who opens "/" (YAW-247): the page paints the hero before the session answers, and the answer must only fill
// the block of calls to action. No flash of the visitor's sign-in buttons, no swap of one page for another, no sign-up form
// for a signed-in user on /signup. Keycloak and the API are simulated (mockBackend); the token endpoint is delayed to make
// the session answer late.
const SLOW_TOKEN_MS = 800;

async function countLayoutShifts(page: Page) {
  await page.addInitScript(() => {
    const state = { cls: 0 };
    (window as unknown as { __cls: typeof state }).__cls = state;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as Array<{ value: number; hadRecentInput: boolean }>) {
        if (!entry.hadRecentInput) state.cls += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  return () => page.evaluate(() => (window as unknown as { __cls: { cls: number } }).__cls.cls);
}

/** Records every moment at which a visitor's call to action is in the page, not just the final state. */
async function recordVisitorButtons(page: Page) {
  await page.addInitScript(() => {
    const seen = { visitor: false };
    (window as unknown as { __visitor: typeof seen }).__visitor = seen;
    const check = () => {
      const labels = ['Ya tengo cuenta: entrar', 'Crear mi cuenta de donante'];
      const headerLabels = ['Crear cuenta', 'Iniciar sesión'];
      const offered = [...document.querySelectorAll('a, button')].some(
        (element) => labels.some((label) => element.textContent?.includes(label)) || headerLabels.includes(element.textContent?.trim() ?? ''),
      );
      if (offered) {
        seen.visitor = true;
      }
    };
    new MutationObserver(check).observe(document, { childList: true, subtree: true, characterData: true });
  });
  return () => page.evaluate(() => (window as unknown as { __visitor: { visitor: boolean } }).__visitor.visitor);
}

async function delayToken(page: Page, ms: number) {
  // Registered after mockBackend, so it runs first and hands the request on to it.
  await page.route(/\/protocol\/openid-connect\/token/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await route.fallback();
  });
}

for (const { width, height } of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  for (const [label, delay] of [
    ['an instant token', 0],
    [`a token delayed ${SLOW_TOKEN_MS} ms`, SLOW_TOKEN_MS],
  ] as const) {
    test(`a signed-in user on / with ${label} shifts nothing at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await mockBackend(page, ['donor']);
      if (delay > 0) await delayToken(page, delay);
      const layoutShift = await countLayoutShifts(page);
      const visitorButtonSeen = await recordVisitorButtons(page);

      await page.goto('/');
      await expect(page.getByRole('link', { name: 'Ir a mi portal de donante' })).toBeVisible({ timeout: 5000 });
      // The visitor's buttons were never offered, and the sections of a visitor are gone.
      await expect(page.getByRole('button', { name: 'Ya tengo cuenta: entrar' })).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 2 })).toHaveCount(0);
      // Let any late shift be reported.
      await page.waitForTimeout(500);

      // Not even for one frame: the observer saw every change of the page, from the first paint on.
      expect(await visitorButtonSeen()).toBe(false);

      const cls = await layoutShift();
      test.info().annotations.push({ type: 'CLS', description: cls.toFixed(4) });
      expect(cls).toBeLessThan(0.1);
    });
  }
}

// A long display name must not wrap the header onto a second row (which would push the whole page down): it is cut with an
// ellipsis. It is compared with a short name at the narrowest width the app supports.
async function headerOf(page: Page, name: string) {
  await page.setViewportSize({ width: 360, height: 740 });
  await mockBackend(page, ['donor'], undefined, { name });
  const layoutShift = await countLayoutShifts(page);
  await page.goto('/');
  await expect(page.locator('header nav .who')).toHaveText(name);
  await page.waitForTimeout(500);
  const measures = await page.evaluate(() => {
    const who = document.querySelector('header nav .who') as HTMLElement;
    const nav = document.querySelector('header nav') as HTMLElement;
    return {
      height: (document.querySelector('header') as HTMLElement).getBoundingClientRect().height,
      truncated: who.scrollWidth > who.clientWidth,
      textOverflow: getComputedStyle(who).textOverflow,
      // Every control of the row ends inside the viewport, and the page has no sideways scroll.
      fits: [...nav.children].every((child) => child.getBoundingClientRect().right <= window.innerWidth + 0.5),
      pageWidth: document.documentElement.scrollWidth,
    };
  });
  return { ...measures, cls: await layoutShift() };
}

test('a 40-character display name at 360 px is truncated: the header keeps its height and nothing shifts', async ({ page }) => {
  const longName = 'Maria de los Angeles Fernandez Villacis!';
  expect(longName).toHaveLength(40);
  const short = await headerOf(page, 'Ana Prueba');
  const long = await headerOf(await page.context().newPage(), longName);

  expect(short.truncated).toBe(false);
  expect(long.truncated).toBe(true);
  expect(long.textOverflow).toBe('ellipsis');
  expect(long.fits).toBe(true);
  expect(long.pageWidth).toBeLessThanOrEqual(360);
  // Same single row as the short name.
  expect(long.height).toBe(short.height);
  test.info().annotations.push({ type: 'CLS', description: long.cls.toFixed(4) });
  expect(long.cls).toBeLessThan(0.1);
});

test('a signed-in user on /signup never sees the sign-up form: a loading state, then the start page', async ({ page }) => {
  await mockBackend(page, ['donor']);
  await delayToken(page, SLOW_TOKEN_MS);
  // Record any moment at which the form is in the page, not just the end state.
  await page.addInitScript(() => {
    const seen = { form: false };
    (window as unknown as { __seen: typeof seen }).__seen = seen;
    new MutationObserver(() => {
      if ([...document.querySelectorAll('h1')].some((h1) => h1.textContent?.includes('Crea tu cuenta de donante'))) seen.form = true;
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });

  await page.goto('/signup');
  await expect(page.getByRole('status').filter({ hasText: 'Cargando' })).toBeVisible();
  await expect(page).toHaveURL('/', { timeout: 5000 });
  await expect(page.getByRole('link', { name: 'Ir a mi portal de donante' })).toBeVisible();

  expect(await page.evaluate(() => (window as unknown as { __seen: { form: boolean } }).__seen.form)).toBe(false);
});
