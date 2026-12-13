import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';
import { expectNoSeriousA11yViolations } from './a11y';
import { mockBackend } from './mockBackend';

// The internal design system page (YAW-247) in a real browser: layout at four widths, axe in both themes, the Modal and
// the keyboard behaviour that jsdom cannot judge. Keycloak and the API are simulated (see mockBackend.ts).
async function openPage(page: Page, viewport = { width: 1024, height: 768 }) {
  await page.setViewportSize(viewport);
  await mockBackend(page);
  await page.goto('/design-system');
  await expect(page.getByRole('heading', { level: 1, name: 'Sistema de diseño' })).toBeVisible();
}

const openDialog = async (page: Page) => {
  await page.getByRole('button', { name: 'Abrir diálogo' }).click();
  await expect(page.getByRole('dialog', { name: 'Diálogo de ejemplo' })).toBeVisible();
};

for (const viewport of [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
]) {
  test(`layout: at ${viewport.width} px the page does not scroll sideways`, async ({ page }) => {
    await openPage(page, viewport);

    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);

    expect(scrollWidth).toBeLessThanOrEqual(viewport.width);
  });
}

test('axe: no serious violations in the light theme', async ({ page }) => {
  await openPage(page);

  await expectNoSeriousA11yViolations(page);
});

test('axe: no serious violations in the dark theme', async ({ page }) => {
  await openPage(page);
  await page.getByLabel('Tema').selectOption({ label: 'Oscuro' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await expectNoSeriousA11yViolations(page);
});

for (const theme of ['Claro', 'Oscuro']) {
  test(`axe: no serious violations with the dialog open (${theme})`, async ({ page }) => {
    await openPage(page);
    await page.getByLabel('Tema').selectOption({ label: theme });
    await openDialog(page);

    await expectNoSeriousA11yViolations(page);
  });
}

test('modal: focus goes inside, Esc closes and focus returns to the opener', async ({ page }) => {
  await openPage(page);
  const opener = page.getByRole('button', { name: 'Abrir diálogo' });
  await opener.focus();
  await opener.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Diálogo de ejemplo' });
  await expect(dialog).toBeVisible();

  expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);

  await page.keyboard.press('Escape');

  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test('modal: clicking the backdrop closes it', async ({ page }) => {
  await openPage(page);
  await openDialog(page);

  await page.mouse.click(4, 4);

  await expect(page.getByRole('dialog')).toBeHidden();
});

test('modal: hovering the close button keeps the icon readable', async ({ page }) => {
  await openPage(page);
  await openDialog(page);
  const close = page.getByRole('button', { name: 'Cerrar', exact: true });

  await close.hover();

  // Contrast between the icon colour and the first non-transparent background, measured in the page (WCAG 1.4.11).
  const contrast = () =>
    close.evaluate((element) => {
      const toRgba = (css: string) => {
        const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = css;
        context.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
        return { r, g, b, a };
      };
      const luminance = ({ r, g, b }: { r: number; g: number; b: number }) => {
        const [lr, lg, lb] = [r, g, b].map((channel) => {
          const value = channel / 255;
          return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * lr! + 0.7152 * lg! + 0.0722 * lb!;
      };
      let background = toRgba('rgba(0, 0, 0, 0)');
      for (let node: Element | null = element; node; node = node.parentElement) {
        const candidate = toRgba(getComputedStyle(node).backgroundColor);
        if (candidate.a > 0) {
          background = candidate;
          break;
        }
      }
      const foreground = toRgba(getComputedStyle(element).color);
      const [light, dark] = [luminance(foreground), luminance(background)].sort((x, y) => y - x);
      return (light! + 0.05) / (dark! + 0.05);
    });
  await expect.poll(contrast).toBeGreaterThanOrEqual(3);
});

test('modal: the page does not scroll while it is open and scrolls again after', async ({ page }) => {
  await openPage(page, { width: 360, height: 400 });
  const overflow = () => page.evaluate(() => getComputedStyle(document.body).overflow);
  expect(await overflow()).toBe('visible');
  await expect(page.locator('body')).not.toHaveClass(/ui-modal-open/);

  await openDialog(page);
  expect(await overflow()).toBe('hidden');
  await expect(page.locator('body')).toHaveClass(/ui-modal-open/);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await overflow()).toBe('visible');
  await expect(page.locator('body')).not.toHaveClass(/ui-modal-open/);
});

test('keyboard: Tab reaches the wide table and the arrows scroll it; the narrow one is not a tab stop', async ({ page }) => {
  await openPage(page, { width: 360, height: 740 });
  const wide = page.getByRole('region', { name: 'Tabla ancha con desplazamiento' });
  await expect(wide).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tabla angosta' })).toHaveCount(0);
  await expect(page.locator('.ui-table-wrap').first()).not.toHaveAttribute('tabindex', /.*/);

  for (let presses = 0; presses < 80; presses += 1) {
    if (await wide.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(wide).toBeFocused();

  expect(await wide.evaluate((element) => element.scrollLeft)).toBe(0);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => wide.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
});

test('touch targets: every button, select, input and link button is at least 44 x 44 px at 360 px', async ({ page }) => {
  await openPage(page, { width: 360, height: 740 });

  const small = await page.locator('button, select, input, a.ui-button').evaluateAll((elements) =>
    elements
      .map((element) => ({ element, box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && box.height > 0)
      .filter(({ box }) => box.width < 44 || box.height < 44)
      .map(({ element, box }) => `${element.outerHTML.slice(0, 80)} is ${box.width}x${box.height}`),
  );

  expect(small).toEqual([]);
});

for (const theme of ['Claro', 'Oscuro']) {
  test(`buttons: a Lucide icon inside a button stays a 20 x 20 stroke glyph (${theme})`, async ({ page }) => {
    await openPage(page);
    await page.getByLabel('Tema').selectOption({ label: theme });
    const svg = page.getByRole('button', { name: 'Con ícono' }).locator('svg');

    await expect(svg).toHaveCount(1);
    // jsdom cannot compute CSS: this guards the .ui-button__icon rule against filling the outline.
    await expect(svg).toHaveCSS('fill', 'none');
    const box = await svg.boundingBox();
    expect(box?.width).toBe(20);
    expect(box?.height).toBe(20);
  });
}

test('brand: the favicon is served as an SVG image and the page links it', async ({ page, request }) => {
  await openPage(page);

  const response = await request.get('/favicon.svg');

  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('image/svg+xml');
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.svg');
});

for (const theme of ['Claro', 'Oscuro']) {
  test(`brand: the section shows the isotype, the logo and the icons (${theme})`, async ({ page }) => {
    await openPage(page);
    await page.getByLabel('Tema').selectOption({ label: theme });
    const brand = page.getByRole('region', { name: 'Marca e íconos' });

    await expect(brand).toBeVisible();
    await expect(brand.locator('.ui-logo')).toHaveCount(3);
    await expect(brand.locator('.ds-icon svg')).toHaveCount(30);
    await expectNoSeriousA11yViolations(page, { include: ['#ds-brand'] });
  });
}
