import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './fixtures';
import { mockBackend } from './mockBackend';

// Component-level visual regression (YAW-247): each shot is one component of /design-system, so a token change that no
// whole-screen shot shows (a danger button, a field error) still moves a picture. It runs only with VISUAL=1 (see
// playwright.mock.config.ts); the baselines in __screenshots__/ are Linux + Chromium, made as docs/design-system.md
// section 13 says.
//
// maxDiffPixels is 20, not the 100 of the config and not 0. Every picture here carries text (a button label, a link, an
// alert, the header), and text is the only thing that can differ between two Chromium or FreeType builds: glyph
// anti-aliasing moves a handful of pixels. 20 absorbs that and is still far below what a real change moves (a colour or a
// radius changes hundreds to thousands of pixels in a picture this small; see the mutations in docs/design-system.md).
// A picture of a shape with no text would keep 0. The baselines were compared byte by byte between WSL and the Playwright
// noble image and are identical, so today the margin is not used. The threshold stays the one of the config (0.1).
const TEXT = { maxDiffPixels: 20 } as const;
const PAD = 8;

async function openDesignSystem(page: Page, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  // The choice "light" is stored, so the theme never depends on the runner.
  await page.addInitScript(() => window.localStorage.setItem('yawar.theme', 'light'));
  await mockBackend(page, ['donor'], undefined, { startSignedIn: false });
  await page.goto('/design-system');
  await expect(page.getByRole('heading', { level: 1, name: 'Sistema de diseño' })).toBeVisible();
  // The header answers last (same-size placeholders until the session is known), so wait for its controls.
  await expect(page.getByRole('banner').getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/**
 * Puts a copy of a component alone at the top left of the page and returns the box that holds it. Taking it in place
 * would make the picture depend on the height of everything above it: the page has text in the system monospace font
 * whose metrics differ between machines, so the component lands on another sub-pixel position and its anti-aliasing
 * changes. A variant button also ends with a <code> naming the variant, in that same font: it is not part of the
 * component and is removed from the copy. The original stays where it is.
 */
async function isolate(page: Page, component: Locator, { focus = false } = {}): Promise<Locator> {
  await component.evaluate(
    (element, { pad, focus: focusIt }) => {
      document.getElementById('shot-stage')?.remove();
      const copy = element.cloneNode(true) as HTMLElement;
      // Without the <code> its width is the one of its own text; otherwise it keeps the width it has in the page.
      const hadCode = copy.querySelector('code') !== null;
      copy.querySelectorAll('code').forEach((code) => code.remove());
      const width = hadCode ? 'max-content' : `${element.getBoundingClientRect().width}px`;
      const stage = document.createElement('div');
      stage.id = 'shot-stage';
      stage.style.cssText = `position:fixed;top:0;left:0;z-index:2147483647;box-sizing:content-box;width:${width};padding:${pad}px;background:var(--bg)`;
      stage.appendChild(copy);
      document.body.appendChild(stage);
      // A whole number of pixels, so the box (and its opaque background) covers every pixel of the picture.
      const size = copy.getBoundingClientRect();
      stage.style.width = `${Math.ceil(size.width)}px`;
      stage.style.height = `${Math.ceil(size.height)}px`;
      window.scrollTo(0, 0);
      if (focusIt) copy.focus();
    },
    { pad: PAD, focus },
  );
  return page.locator('#shot-stage');
}

async function shotOf(page: Page, name: string, component: Locator, options: { focus?: boolean } = {}) {
  const stage = await isolate(page, component, options);
  await expect(stage).toHaveScreenshot(`component-${name}.png`, TEXT);
}

test.describe('visual regression of the components, light theme', () => {
  test.use({ colorScheme: 'light', locale: 'es-EC', timezoneId: 'UTC', reducedMotion: 'reduce' });

  test.describe('desktop 1024x768', () => {
    test.beforeEach(async ({ page }) => openDesignSystem(page, { width: 1024, height: 768 }));

    test('primary button', async ({ page }) => {
      await shotOf(page, 'button-primary', page.getByRole('button', { name: /^Principal mediano/ }));
    });

    test('primary button with the keyboard focus ring', async ({ page }) => {
      // A key press first, so the browser treats the focus as the keyboard's and draws the ring (:focus-visible).
      await page.keyboard.press('Tab');
      await shotOf(page, 'button-primary-focus', page.getByRole('button', { name: /^Principal mediano/ }), { focus: true });
    });

    test('secondary button', async ({ page }) => {
      await shotOf(page, 'button-secondary', page.getByRole('button', { name: /^Secundario mediano/ }));
    });

    test('danger button', async ({ page }) => {
      await shotOf(page, 'button-danger', page.getByRole('button', { name: /^Peligro mediano/ }));
    });

    test('text link', async ({ page }) => {
      await shotOf(page, 'link', page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Crear cuenta' }));
    });

    test('alerts, one of each tone', async ({ page }) => {
      await shotOf(page, 'alerts', page.locator('section[aria-labelledby="ds-alerts"] .ds-stack'));
    });

    test('field with an error', async ({ page }) => {
      await shotOf(page, 'field-error', page.locator('.ui-field', { has: page.getByLabel('Campo con error') }));
    });

    test('card', async ({ page }) => {
      await shotOf(page, 'card', page.locator('article.ui-card'));
    });
  });

  // The header is at the top of the page, so it is taken in place.
  for (const viewport of [
    { name: 'mobile', width: 390, height: 844 },
    { name: 'desktop', width: 1440, height: 900 },
  ]) {
    test(`site header, ${viewport.name} ${viewport.width}x${viewport.height}`, async ({ page }) => {
      await openDesignSystem(page, viewport);
      const header = page.locator('header', { has: page.getByRole('navigation', { name: 'Principal' }) });
      await expect(header).toHaveScreenshot(`component-header-${viewport.name}.png`, TEXT);
    });
  }
});
