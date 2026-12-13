import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';
import { mockBackend } from './mockBackend';
import { themeToggle } from './themeToggle';

// The theme button of the header (YAW-247, YAW-260) with the API and Keycloak simulated (see mockBackend.ts).
async function openDonorHome(page: Page) {
  await page.goto('/donor');
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();
}

const bodyBackground = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test.use({ colorScheme: 'light' });

test('theme: the button darkens the page and the choice survives a reload', async ({ page }) => {
  await mockBackend(page);
  await openDonorHome(page);
  const light = await bodyBackground(page);
  await expect(themeToggle(page)).toHaveAttribute('aria-pressed', 'false');

  await themeToggle(page).click();

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(themeToggle(page)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => bodyBackground(page)).not.toBe(light);
  const dark = await bodyBackground(page);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Portal del donante' })).toBeVisible();

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(themeToggle(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await bodyBackground(page)).toBe(dark);
});

test('theme: a second click goes back to light and stores it', async ({ page }) => {
  await mockBackend(page);
  await openDonorHome(page);
  await themeToggle(page).click();

  await themeToggle(page).click();

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(themeToggle(page)).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => window.localStorage.getItem('yawar.theme'))).toBe('light');
});

test.describe('theme: with a dark operating system', () => {
  test.use({ colorScheme: 'dark' });

  test('the button starts on and nothing is stored until it is used', async ({ page }) => {
    await mockBackend(page);
    await openDonorHome(page);

    await expect(themeToggle(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('html')).not.toHaveAttribute('data-theme');
    expect(await page.evaluate(() => window.localStorage.getItem('yawar.theme'))).toBeNull();

    await themeToggle(page).click();

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(themeToggle(page)).toHaveAttribute('aria-pressed', 'false');
  });
});

test('theme: the icon shows a sun in light and a moon in dark', async ({ page }) => {
  await mockBackend(page);
  await openDonorHome(page);
  const beams = themeToggle(page).locator('.ui-theme-toggle__beams');

  await expect(beams).toHaveCSS('opacity', '1');

  await themeToggle(page).click();

  await expect(beams).toHaveCSS('opacity', '0');
});

test('theme: the button is reachable with Tab, shows a focus outline and works with the keyboard', async ({ page }) => {
  await mockBackend(page);
  await openDonorHome(page);
  const toggle = themeToggle(page);

  for (let presses = 0; presses < 30; presses += 1) {
    if (await toggle.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }

  await expect(toggle).toBeFocused();
  const outlineStyle = await toggle.evaluate((element) => getComputedStyle(element).outlineStyle);
  expect(outlineStyle).not.toBe('none');

  await page.keyboard.press('Enter');

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('theme: at 360 px the button keeps a 44 px target and the page does not scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await mockBackend(page);
  await openDonorHome(page);

  const box = await themeToggle(page).boundingBox();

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

  const box = await themeToggle(page).boundingBox();

  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
