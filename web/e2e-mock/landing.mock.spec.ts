import { expect, test, type Page } from '@playwright/test';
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

      const controls = page.locator('main .ui-button, main .home-footer__links a');
      const count = await controls.count();
      expect(count).toBeGreaterThanOrEqual(5);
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

  expect(backend.calls).toEqual([]);
});

test('the illustration reserves its space before it loads (no layout shift)', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openLanding(page);

  const art = page.locator('svg.home-art');
  const box = await art.boundingBox();

  expect(box).not.toBeNull();
  expect(box!.width / box!.height).toBeCloseTo(480 / 400, 1);
  await expect(art).toHaveAttribute('aria-hidden', 'true');
});
