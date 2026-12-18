import { expect, type Page } from '@playwright/test';
import { test } from './fixtures';
import { COLD_NOW } from '@yawar/shared/testing/coldChain';
import { coldChainBackend } from './coldChainBackend';
import { mockBackend } from './mockBackend';

// Visual regression of the main screens (YAW-247), with Keycloak and the API simulated (see mockBackend.ts).
// It runs only with VISUAL=1 (see playwright.mock.config.ts); the baselines in __screenshots__/ are Linux + Chromium.
// To make a render reproducible: light theme forced, fixed time zone and locale, animations and caret off, the fonts
// loaded and fixed data (no screen shows "Actualizado hace N s" because the simulated gateway sends no X-Data-Age).
const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

interface Screen {
  name: string;
  path: string;
  h1: string;
  roles: string[];
  signedIn: boolean;
  /** Waits for the content that arrives after the heading. */
  ready: (page: Page) => Promise<void>;
  /** Adds the simulated services of the screen, and fixes the clock, before the page opens. */
  prepare?: (page: Page) => Promise<void>;
}

/** The cold chain (YAW-249): the service of the fixtures at a fixed instant, so the state, the hours and the chart never change. */
const coldChain = async (page: Page) => {
  await page.clock.setFixedTime(COLD_NOW);
  await coldChainBackend(page);
};

const noLoading = (page: Page) => expect(page.getByText(/^Cargando/)).toHaveCount(0);

const SCREENS: Screen[] = [
  {
    name: 'landing',
    path: '/',
    h1: 'Dona sangre en Ecuador',
    roles: ['donor'],
    signedIn: false,
    ready: async () => {},
  },
  {
    name: 'donor-portal',
    path: '/donor',
    h1: 'Portal del donante',
    roles: ['donor'],
    signedIn: true,
    ready: async (page) => {
      await expect(page.getByRole('link', { name: 'Mi perfil', exact: true })).toBeVisible();
      await noLoading(page);
    },
  },
  {
    name: 'profile',
    path: '/donor/profile',
    h1: 'Mi perfil',
    roles: ['donor'],
    signedIn: true,
    ready: async (page) => {
      await expect(page.getByText('Ana Prueba').first()).toBeVisible();
      await noLoading(page);
    },
  },
  {
    name: 'edit-profile',
    path: '/donor/profile/edit',
    h1: 'Editar mi perfil',
    roles: ['donor'],
    signedIn: true,
    ready: async (page) => {
      await expect(page.getByRole('button', { name: 'Guardar cambios' })).toBeVisible();
      await noLoading(page);
    },
  },
  {
    name: 'staff-dashboard',
    path: '/staff',
    h1: 'Panel de logística',
    roles: ['donor', 'logistics'],
    signedIn: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 2, name: 'Cadena de frío' })).toBeVisible();
    },
  },
  {
    name: 'cold-chain',
    path: '/staff/cold-chain',
    h1: 'Cadena de frío',
    roles: ['logistics'],
    signedIn: true,
    prepare: coldChain,
    ready: async (page) => {
      await expect(page.getByText('4 unidades: 1 en rango, 2 en excursión, 1 sin datos.')).toBeVisible();
      await expect(page.getByText('Mostrando 4 unidades.')).toBeVisible();
      await noLoading(page);
    },
  },
  {
    name: 'cold-chain-unit',
    path: '/staff/cold-chain?unidad=f1000000-0000-4000-8000-0000003f9a1c',
    h1: 'Cadena de frío',
    roles: ['logistics'],
    signedIn: true,
    prepare: coldChain,
    ready: async (page) => {
      await expect(page.getByRole('figure', { name: 'Temperatura de Glóbulos rojos 1, banco de sangre, las últimas 6 horas' })).toBeVisible();
      await expect(page.getByRole('table', { name: /^Lecturas de temperatura de / })).toBeVisible();
      await noLoading(page);
    },
  },
];

for (const { name: viewportName, width, height } of VIEWPORTS) {
  test.describe(`visual regression, ${viewportName} ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, colorScheme: 'light', locale: 'es-EC', timezoneId: 'UTC', reducedMotion: 'reduce' });

    for (const screen of SCREENS) {
      test(`${screen.name} looks as the baseline`, async ({ page }) => {
        // The choice "light" is stored, so the theme never depends on the runner.
        await page.addInitScript(() => window.localStorage.setItem('yawar.theme', 'light'));
        const backend = await mockBackend(page, screen.roles, undefined, { startSignedIn: screen.signedIn });
        await screen.prepare?.(page);
        // A complete profile with fixed values: the screens show data, not an empty form.
        Object.assign(backend.profile(), {
          birthDate: '1994-03-12',
          sex: 'FEMALE',
          weightKg: 62,
          phone: '+593991234567',
          bloodType: 'O+',
          bloodTypeConfirmed: true,
          profileComplete: true,
          missingFields: [],
        });

        await page.goto(screen.path);
        await expect(page.getByRole('heading', { level: 1, name: screen.h1 })).toBeVisible();
        // The header answers last: a public page can be painted while the session is still being checked, and its sign-in
        // controls are same-size placeholders until then. The shot waits for the controls, not for a moment in time.
        await expect(
          page.getByRole('banner').getByRole('button', { name: screen.signedIn ? 'Cerrar sesión' : 'Iniciar sesión' }),
        ).toBeVisible();
        await screen.ready(page);
        await page.evaluate(() => document.fonts.ready);

        // The tolerance (100 pixels, threshold 0.1) is in playwright.mock.config.ts.
        await expect(page).toHaveScreenshot(`${screen.name}-${viewportName}.png`, { fullPage: true });
      });
    }
  });
}
