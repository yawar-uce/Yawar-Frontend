import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';
import { mockBackend } from './mockBackend';

// The theme selector of the header (YAW-247) with the API and Keycloak simulated (see mockBackend.ts).
async function openDonorHome(page: Page) {
  await page.goto('/donor');
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
}

const bodyBackground = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test('theme: choosing Oscuro darkens the page and the choice survives a reload', async ({ page }) => {
  await mockBackend(page);
  await openDonorHome(page);
  const light = await bodyBackground(page);

  await page.getByLabel('Tema').selectOption({ label: 'Oscuro' });

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(() => bodyBackground(page)).not.toBe(light);
  const dark = await bodyBackground(page);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByLabel('Tema')).toHaveValue('dark');
  expect(await bodyBackground(page)).toBe(dark);
});

test('theme: choosing Sistema removes the stored choice', async ({ page }) => {
  await mockBackend(page);
  await openDonorHome(page);
  await page.getByLabel('Tema').selectOption({ label: 'Oscuro' });

  await page.getByLabel('Tema').selectOption({ label: 'Sistema' });

  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  expect(await page.evaluate(() => window.localStorage.getItem('yawar.theme'))).toBeNull();
});

test('theme: the selector is reachable with Tab and shows a focus outline', async ({ page }) => {
  await mockBackend(page);
  await openDonorHome(page);
  const selector = page.getByLabel('Tema');

  for (let presses = 0; presses < 30; presses += 1) {
    if (await selector.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }

  await expect(selector).toBeFocused();
  const outlineStyle = await selector.evaluate((element) => getComputedStyle(element).outlineStyle);
  expect(outlineStyle).not.toBe('none');
});

test('theme: at 360 px the selector keeps a 44 px target and the page does not scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await mockBackend(page);
  await openDonorHome(page);

  const box = await page.getByLabel('Tema').boundingBox();

  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('theme: at 360 px the anonymous header also fits', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await mockBackend(page);
  await openDonorHome(page);
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByRole('link', { name: 'Crear cuenta' })).toBeVisible();

  const box = await page.getByLabel('Tema').boundingBox();

  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
