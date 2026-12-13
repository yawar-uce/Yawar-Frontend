import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './fixtures';
import { chooseTheme } from './themeToggle';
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
      // Nothing is mandatory to save (RF-03): the errors shown are the ones of the format of what was typed.
      await page.getByLabel('Teléfono (opcional)').fill('12-34');
      await page.getByLabel('Usuario de Telegram (opcional)').fill('ab');
      await page.getByRole('button', { name: 'Guardar cambios' }).click();
      await expect(page.getByText(/Escribe solo dígitos/)).toBeVisible();
      await expect(page.getByText(/Usa de 5 a 32 letras/)).toBeVisible();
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

/** The `.choice` row that holds a radio or checkbox: it is the touch target and shows the focus ring. */
const rowOf = (input: Locator) => input.locator('xpath=ancestor::*[contains(@class, "choice")][1]');

/** Presses Tab until the control has the focus (so :focus-visible applies, as for a keyboard user). */
async function tabTo(page: Page, input: Locator) {
  for (let presses = 0; presses < 40; presses += 1) {
    await page.keyboard.press('Tab');
    if (await input.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error('The control never received the keyboard focus');
}

/** The native input is really there (not hidden with opacity 0) and its row draws a visible focus ring. */
async function expectFocusedChoice(input: Locator) {
  await expect(input).toBeFocused();
  const native = await input.evaluate((element) => {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    return { opacity: style.opacity, width: box.width, height: box.height };
  });
  expect(native.opacity).toBe('1');
  expect(native.width).toBeGreaterThanOrEqual(16);
  expect(native.height).toBeGreaterThanOrEqual(16);

  const ring = await rowOf(input).evaluate((row) => {
    const style = getComputedStyle(row);
    return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
  });
  expect(ring.style).not.toBe('none');
  expect(ring.width).toBeGreaterThanOrEqual(2);
}

for (const screen of SCREENS) {
  test(`dark theme: ${screen.name} has no serious accessibility violations`, async ({ page }) => {
    await open(page, screen);
    await chooseTheme(page, 'Oscuro');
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

test('360 px: every text control, radio row, select and button of the edit form is at least 44 px', async ({
  page,
}) => {
  const edit = SCREENS[1];
  await open(page, edit, { width: 360, height: 740 });

  const sizes = await page
    .getByRole('main')
    // A radio or checkbox is a small native control inside a row: the row (the label stretches over it) is the target.
    .locator('input:not(.choice__input), select, button, a.ui-button, .choice')
    .evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        const label = element.getAttribute('aria-label') || element.id || element.className || element.tagName;
        return { label: `${element.tagName.toLowerCase()}#${label}`, width: box.width, height: box.height };
      }),
    );

  // The date, two radio rows, three text controls, the select and the two actions.
  expect(sizes.length).toBeGreaterThanOrEqual(9);
  for (const size of sizes) {
    expect(size.height, `${size.label} height`).toBeGreaterThanOrEqual(43.99);
    expect(size.width, `${size.label} width`).toBeGreaterThanOrEqual(43.99);
  }
});

test('360 px: the consent and confirmation checkboxes are at least 44 px', async ({ page }) => {
  await open(page, SCREENS[2], { width: 360, height: 740 });
  const consent = await rowOf(page.getByRole('checkbox', { name: 'Quiero recibir mensajes de campañas' })).boundingBox();
  expect(consent!.height).toBeGreaterThanOrEqual(43.99);

  await open(page, SCREENS[4], { width: 360, height: 740 });
  const confirm = await rowOf(page.getByLabel('Entiendo que es irreversible')).boundingBox();
  expect(confirm!.height).toBeGreaterThanOrEqual(43.99);
  expect((await page.getByRole('button', { name: 'Eliminar mi cuenta definitivamente' }).boundingBox())!.height).toBeGreaterThanOrEqual(
    43.99,
  );
});

test('keyboard: the sex radios work with the arrow keys and their row shows a focus ring', async ({ page }) => {
  await open(page, SCREENS[1]);

  await tabTo(page, page.getByLabel('Femenino'));
  await expectFocusedChoice(page.getByLabel('Femenino'));

  await page.keyboard.press('ArrowDown');

  await expect(page.getByLabel('Masculino')).toBeChecked();
  await expectFocusedChoice(page.getByLabel('Masculino'));
});

test('keyboard: the consent checkbox shows a focus ring and Space toggles it', async ({ page }) => {
  await open(page, SCREENS[2]);
  const consent = page.getByRole('checkbox', { name: 'Quiero recibir mensajes de campañas' });

  await tabTo(page, consent);
  await expectFocusedChoice(consent);
  await page.keyboard.press('Space');

  await expect(consent).toBeChecked();
});

test('keyboard: the deletion confirmation checkbox shows a focus ring', async ({ page }) => {
  await open(page, SCREENS[4]);

  const confirm = page.getByLabel('Entiendo que es irreversible');
  await tabTo(page, confirm);

  await expectFocusedChoice(confirm);
});

test('keyboard: the sign-up consent checkbox shows a focus ring', async ({ page }) => {
  await open(page, SCREENS[5]);

  const consent = page.getByRole('checkbox', { name: /Acepto el tratamiento de mis datos/ });
  await tabTo(page, consent);

  await expectFocusedChoice(consent);
});

test('forced colours: a checked radio and checkbox are still real, visible controls', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await open(page, SCREENS[1]);
  const radio = page.getByLabel('Femenino');
  await radio.check();
  await expectRendered(radio);

  await open(page, SCREENS[2]);
  const consent = page.getByRole('checkbox', { name: 'Quiero recibir mensajes de campañas' });
  // The state comes back from the server, so click and wait for it instead of check().
  await consent.click();
  await expect(consent).toBeChecked();
  await expectRendered(consent);
});

/** Checked, and drawn by the browser (so forced colours restyle it): a box, opacity 1, a native appearance. */
async function expectRendered(input: Locator) {
  expect(await input.evaluate((element: HTMLInputElement) => element.checked)).toBe(true);
  const rendered = await input.evaluate((element) => {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    return { opacity: style.opacity, appearance: style.appearance, width: box.width, height: box.height };
  });
  expect(rendered.width).toBeGreaterThan(0);
  expect(rendered.height).toBeGreaterThan(0);
  expect(rendered.opacity).toBe('1');
  expect(rendered.appearance).not.toBe('none');
}
