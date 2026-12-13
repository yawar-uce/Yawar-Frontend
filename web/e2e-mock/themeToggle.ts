import { expect, type Locator, type Page } from '@playwright/test';

/** The theme button of the header: a toggle named "Tema oscuro" (see web/src/ui/ThemeToggle.tsx). */
export const themeToggle = (page: Page): Locator => page.getByRole('button', { name: 'Tema oscuro' });

/**
 * Leaves the theme chosen explicitly ("Claro" or "Oscuro"), as a person would: with the button. When the page already
 * shows that theme only because the operating system does, it clicks twice so the choice ends up stored.
 */
export async function chooseTheme(page: Page, label: string): Promise<void> {
  const target = label === 'Oscuro' ? 'dark' : 'light';
  const toggle = themeToggle(page);
  const html = page.locator('html');
  if ((await html.getAttribute('data-theme')) === target) return;
  if ((await toggle.getAttribute('data-mode')) === target) await toggle.click();
  await toggle.click();
  await expect(html).toHaveAttribute('data-theme', target);
}
