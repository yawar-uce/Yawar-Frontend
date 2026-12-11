import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';
import { expectNoSeriousA11yViolations } from './a11y';
import { mockBackend } from './mockBackend';

// The home page of a visitor (YAW-247), with Keycloak simulated and nobody signed in (see mockBackend.ts).
const VIEWPORTS = [
  { name: 'phone', width: 360, height: 740 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'laptop', width: 1024, height: 768 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

async function openLanding(page: Page) {
  const backend = await mockBackend(page, ['donor'], undefined, { startSignedIn: false });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // The hero paints before the session answers, with hidden boxes where the buttons go and no visitor links in the footer:
  // the page is the visitor's page once the header offers "Iniciar sesión".
  await expect(page.getByRole('banner').getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
  return backend;
}

for (const { name, width, height } of VIEWPORTS) {
  test.describe(`visitor home at ${width}x${height} (${name})`, () => {
    test.use({ viewport: { width, height } });

    test('shows one h1, the three sections and does not scroll sideways', async ({ page }) => {
      await openLanding(page);

      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Dona sangre en Ecuador');
      for (const section of ['Qué es Yawar', 'Cómo donar', 'Puntos de donación']) {
        await expect(page.getByRole('heading', { level: 2, name: section })).toBeVisible();
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });

    for (const scheme of ['light', 'dark'] as const) {
      test(`has no serious accessibility violation in the ${scheme} theme`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await openLanding(page);

        await expectNoSeriousA11yViolations(page);
      });
    }

    test('every button and button-link is at least 44 px', async ({ page }) => {
      await openLanding(page);

      const controls = page.locator('main .ui-button, .site-footer .ui-button');
      const count = await controls.count();
      expect(count).toBeGreaterThanOrEqual(6);
      for (let index = 0; index < count; index += 1) {
        const box = await controls.nth(index).boundingBox();
        expect(box, `control ${index}`).not.toBeNull();
        expect(box!.width, `width of control ${index}`).toBeGreaterThanOrEqual(44);
        expect(box!.height, `height of control ${index}`).toBeGreaterThanOrEqual(44);
      }
    });
  });
}

test('keyboard: Tab reaches both calls to action of the hero and shows where the focus is', async ({ page }) => {
  await openLanding(page);
  const primary = page.getByRole('link', { name: 'Crear mi cuenta de donante' });
  const secondary = page.getByRole('button', { name: 'Ya tengo cuenta: entrar' });

  const focusOrder: string[] = [];
  for (let presses = 0; presses < 12 && focusOrder.length < 2; presses += 1) {
    await page.keyboard.press('Tab');
    for (const [label, control] of [
      ['primary', primary],
      ['secondary', secondary],
    ] as const) {
      if (await control.evaluate((element) => element === document.activeElement)) focusOrder.push(label);
    }
  }

  expect(focusOrder).toEqual(['primary', 'secondary']);
  const outline = await secondary.evaluate((element) => {
    const style = getComputedStyle(element);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
  });
  expect(outline.style).not.toBe('none');
  expect(outline.width).toBeGreaterThanOrEqual(2);
});

test('keyboard: the header controls come before the content', async ({ page }) => {
  await openLanding(page);

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Yawar, inicio' })).toBeFocused();
});

test('"Crear mi cuenta de donante" opens the sign-up page', async ({ page }) => {
  await openLanding(page);

  await page.getByRole('link', { name: 'Crear mi cuenta de donante' }).click();

  await expect(page).toHaveURL('/signup');
  await expect(page.getByRole('heading', { level: 1, name: 'Crea tu cuenta de donante' })).toBeVisible();
});

test('the header keeps "Crear cuenta" and "Iniciar sesión" next to the page controls', async ({ page }) => {
  await openLanding(page);

  const header = page.getByRole('banner');

  await expect(header.getByRole('link', { name: 'Crear cuenta', exact: true })).toBeVisible();
  await expect(header.getByRole('button', { name: 'Iniciar sesión', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Crear cuenta', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Iniciar sesión', exact: true })).toHaveCount(1);
});

test('a visitor never calls the API from the home page', async ({ page }) => {
  const backend = await openLanding(page);

  await page.getByRole('heading', { level: 2, name: 'Puntos de donación' }).scrollIntoViewIfNeeded();
  await page.waitForLoadState('networkidle');

  expect(backend.calls).toEqual([]);
});

test('the illustration keeps its 6:5 aspect ratio', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openLanding(page);

  const art = page.locator('svg.home-art');
  const box = await art.boundingBox();

  expect(box).not.toBeNull();
  expect(box!.width / box!.height).toBeCloseTo(480 / 400, 1);
  await expect(art).toHaveAttribute('aria-hidden', 'true');
});

test('the page has a footer landmark (contentinfo) outside main', async ({ page }) => {
  await openLanding(page);

  const footer = page.getByRole('contentinfo');

  await expect(footer).toBeVisible();
  await expect(footer).toContainText('Red de gestión de donación de sangre del Ecuador.');
  await expect(page.locator('main').getByRole('contentinfo')).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);
});

test('the three value icons start at the same height on a laptop', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openLanding(page);

  const tops = await page.locator('.home-value__icon').evaluateAll((icons) =>
    icons.map((icon) => icon.getBoundingClientRect().top),
  );

  expect(tops).toHaveLength(3);
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
});

test('the hero buttons sit side by side on a laptop and a desktop', async ({ page }) => {
  for (const width of [1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await openLanding(page);

    const boxes = await page.locator('.home-hero .ui-button').evaluateAll((buttons) =>
      buttons.map((button) => {
        const { x, y } = button.getBoundingClientRect();
        return { x, y };
      }),
    );

    expect(boxes, `buttons at ${width}`).toHaveLength(2);
    expect(Math.abs(boxes[0].y - boxes[1].y), `same row at ${width}`).toBeLessThanOrEqual(1);
    expect(boxes[1].x).toBeGreaterThan(boxes[0].x);
  }
});

test('the footer actions share the same left edge on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openLanding(page);

  const lefts = await page.locator('.site-footer__links > *').evaluateAll((controls) =>
    controls.map((control) => control.getBoundingClientRect().left),
  );

  expect(lefts).toHaveLength(2);
  expect(Math.abs(lefts[0] - lefts[1])).toBeLessThanOrEqual(1);
});

for (const { width, height } of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`loading the home page at ${width}x${height} causes no layout shift (CLS < 0.1)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    // Buffered entries are summed from the first paint, so the observer can start late without losing any shift.
    await page.addInitScript(() => {
      const state = { cls: 0 };
      (window as unknown as { __cls: typeof state }).__cls = state;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as unknown as Array<{ value: number; hadRecentInput: boolean }>) {
          if (!entry.hadRecentInput) state.cls += entry.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await mockBackend(page, ['donor'], undefined, { startSignedIn: false });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');

    const cls = await page.evaluate(() => (window as unknown as { __cls: { cls: number } }).__cls.cls);

    expect(cls).toBeLessThan(0.1);
  });
}
