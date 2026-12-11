import { expect, test, type Page } from '@playwright/test';
import { expectNoSeriousA11yViolations } from './a11y';
import { mockBackend } from './mockBackend';

// The donor screens built with the base components (YAW-247): dark theme, 360 px and touch targets in a real browser.
// Keycloak and the API are simulated (see mockBackend.ts).
interface Screen {
  name: string;
  path: string;
  h1: string;
  signedIn: boolean;
  /** Puts the screen in the state worth checking (for example, the form with its validation errors). */
  prepare?: (page: Page) => Promise<void>;
}

const SCREENS: Screen[] = [
  { name: 'profile', path: '/donor/profile', h1: 'Mi perfil', signedIn: true },
  {
    name: 'edit with validation errors',
    path: '/donor/profile/edit',
    h1: 'Editar mi perfil',
    signedIn: true,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Guardar cambios' }).click();
      await expect(page.getByText('Indica tu fecha de nacimiento.')).toBeVisible();
      await expect(page.getByText('Elige una opción.')).toBeVisible();
    },
  },
  { name: 'consents', path: '/donor/consents', h1: 'Mis consentimientos', signedIn: true },
  { name: 'export', path: '/donor/export', h1: 'Descargar mis datos', signedIn: true },
  { name: 'delete account', path: '/donor/delete-account', h1: 'Eliminar mi cuenta', signedIn: true },
  {
    name: 'sign-up with validation errors',
    path: '/signup',
    h1: 'Crea tu cuenta de donante',
    signedIn: false,
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Continuar con correo' }).click();
      await expect(page.getByText('Escribe un correo electrónico válido.')).toBeVisible();
      await expect(page.getByText(/Necesitamos tu consentimiento/)).toBeVisible();
    },
  },
];

async function open(page: Page, screen: Screen, viewport = { width: 1024, height: 768 }) {
  await page.setViewportSize(viewport);
  await mockBackend(page, ['donor'], undefined, { startSignedIn: screen.signedIn });
  await page.goto(screen.path);
  await expect(page.getByRole('heading', { level: 1, name: screen.h1 })).toBeVisible();
  // The data of the donor screens arrives after the heading: wait until the loading state is gone.
  await expect(page.getByText(/^Cargando/)).toHaveCount(0);
  await screen.prepare?.(page);
}

for (const screen of SCREENS) {
  test(`dark theme: ${screen.name} has no serious accessibility violations`, async ({ page }) => {
    await open(page, screen);
    await page.getByLabel('Tema').selectOption({ label: 'Oscuro' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await expectNoSeriousA11yViolations(page);
  });

  test(`light theme: ${screen.name} has no serious accessibility violations`, async ({ page }) => {
    await open(page, screen);

    await expectNoSeriousA11yViolations(page);
  });

  test(`360 px: ${screen.name} does not scroll sideways`, async ({ page }) => {
    await open(page, screen, { width: 360, height: 740 });

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });
}

test('360 px: every input, select and button of the edit form is at least 44 px', async ({ page }) => {
  const edit = SCREENS[1];
  await open(page, edit, { width: 360, height: 740 });

  const sizes = await page
    .getByRole('main')
    .locator('input, select, button, a.ui-button')
    .evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        const label = element.getAttribute('aria-label') ?? element.id ?? element.tagName;
        return { label: `${element.tagName.toLowerCase()}#${label}`, width: box.width, height: box.height };
      }),
    );

  // The date, two radios, three text controls, the select and the two actions.
  expect(sizes.length).toBeGreaterThanOrEqual(9);
  for (const size of sizes) {
    expect(size.height, `${size.label} height`).toBeGreaterThanOrEqual(43.99);
    expect(size.width, `${size.label} width`).toBeGreaterThanOrEqual(43.99);
  }
});

test('360 px: the consent and confirmation checkboxes are at least 44 px', async ({ page }) => {
  await open(page, SCREENS[2], { width: 360, height: 740 });
  const consent = await page.getByRole('checkbox', { name: 'Quiero recibir mensajes de campañas' }).boundingBox();
  expect(consent!.height).toBeGreaterThanOrEqual(43.99);

  await open(page, SCREENS[4], { width: 360, height: 740 });
  const confirm = await page.getByLabel('Entiendo que es irreversible').boundingBox();
  expect(confirm!.height).toBeGreaterThanOrEqual(43.99);
  expect((await page.getByRole('button', { name: 'Eliminar mi cuenta definitivamente' }).boundingBox())!.height).toBeGreaterThanOrEqual(
    43.99,
  );
});

test('keyboard: the sex radios work with the arrow keys and show a focus outline', async ({ page }) => {
  await open(page, SCREENS[1]);

  // Reach the radio with the keyboard, so :focus-visible applies.
  await page.getByLabel('Femenino').focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Femenino')).toBeFocused();
  const outline = await page.getByLabel('Femenino').evaluate((element) => getComputedStyle(element).outlineStyle);
  expect(outline).not.toBe('none');

  await page.keyboard.press('ArrowDown');

  await expect(page.getByLabel('Masculino')).toBeChecked();
});
