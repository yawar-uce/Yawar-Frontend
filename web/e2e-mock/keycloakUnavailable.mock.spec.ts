import { expect, test, type Page, type Route } from '@playwright/test';
import { expectNoSeriousA11yViolations } from './a11y';

// A slow or unreachable Keycloak must not keep the app waiting for ever (YAW-247, ADR-031): after the bounded wait of the app
// (5 s, auth/initTimeout.ts) the visitor is anonymous and a notice says the sign-in service did not answer. Nothing here uses
// mockBackend: the identity service is the thing that is broken.
const KEYCLOAK = 'http://localhost:8080/**';
const COOKIE_CHECK = '/protocol/openid-connect/3p-cookies/step1.html';
/** The app gives up on Keycloak after 5 s; this leaves a margin for the notice to render. */
const FALLBACK_MS = 7000;
const never = () => new Promise<void>(() => {});

const BROKEN: ReadonlyArray<{ name: string; answer: (route: Route) => Promise<void> }> = [
  // The request is never answered: a handler that never settles.
  { name: 'never answers', answer: never },
  { name: 'answers 500', answer: (route) => route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' }) },
  { name: 'refuses the connection', answer: (route) => route.abort('connectionrefused') },
];

/**
 * The case keycloak-js does not bound by itself: the third-party-cookie check answers "supported" (so its own timeout, which
 * only covers that step, is satisfied) and then the silent check-sso request to `/auth` never gets an answer. The silent
 * frame has no timeout in keycloak-js: only the timer of AuthProvider ends the wait.
 */
const SILENT_FRAME_STUCK = async (route: Route) => {
  if (route.request().url().includes(COOKIE_CHECK)) {
    return route.fulfill({ contentType: 'text/html', body: '<script>parent.postMessage("supported", "*")</script>' });
  }
  return never();
};

const notice = (page: Page) => page.locator('.auth-notice');

async function open(page: Page, path: string, answer: (route: Route) => Promise<void>) {
  await page.route(KEYCLOAK, answer);
  const started = Date.now();
  await page.goto(path, { waitUntil: 'commit' });
  return started;
}

for (const { name, answer } of BROKEN) {
  test.describe(`Keycloak ${name}`, () => {
    test('after the bounded wait the visitor is anonymous, the header offers sign-in and a notice explains it', async ({ page }) => {
      await open(page, '/', answer);

      await expect(notice(page)).toBeVisible({ timeout: FALLBACK_MS });
      const header = page.getByRole('banner');
      await expect(header.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
      await expect(header.getByRole('link', { name: 'Crear cuenta' })).toBeVisible();
      await expect(notice(page)).toHaveAttribute('role', 'status');
      await expect(notice(page)).toContainText('No pudimos conectar con el servicio de acceso.');
      await expect(notice(page).getByRole('button', { name: 'Reintentar' })).toBeVisible();
      await expectNoSeriousA11yViolations(page);

      // It does not block the page, and it closes with its button.
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Dona sangre en Ecuador');
      await notice(page).getByRole('button', { name: 'Cerrar aviso' }).click();
      await expect(notice(page)).toHaveCount(0);
    });

    test('a page that needs the session says so once the wait is over, instead of loading for ever', async ({ page }) => {
      await open(page, '/donor', answer);

      await expect(page.getByRole('status')).toContainText('Cargando');
      await expect(page.getByRole('heading', { level: 1, name: 'Inicia sesión para continuar' })).toBeVisible({ timeout: FALLBACK_MS });
    });
  });
}

test.describe('Keycloak answers the cookie check but never the silent frame', () => {
  test('the app timer, and only it, ends the wait: the notice appears between 5 and 7 s', async ({ page }) => {
    const started = await open(page, '/', SILENT_FRAME_STUCK);

    await expect(notice(page)).toBeVisible({ timeout: FALLBACK_MS + 1000 });
    const elapsed = Date.now() - started;
    test.info().annotations.push({ type: 'notice appeared after (ms)', description: String(elapsed) });

    // Not at the 4 s of keycloak-js's own timeout (which does not cover this step), but at the 5 s of the app.
    expect(elapsed).toBeGreaterThanOrEqual(5000);
    expect(elapsed).toBeLessThan(FALLBACK_MS);
  });

  test('the notice can be closed with Escape from inside it', async ({ page }) => {
    await open(page, '/', SILENT_FRAME_STUCK);
    await expect(notice(page)).toBeVisible({ timeout: FALLBACK_MS + 1000 });

    await notice(page).getByRole('button', { name: 'Reintentar' }).focus();
    await page.keyboard.press('Escape');

    await expect(notice(page)).toHaveCount(0);
  });
});

test('at 360 px the notice does not hide the end of the page: the body reserves its height', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page, '/', never);
  await expect(notice(page)).toBeVisible({ timeout: FALLBACK_MS });

  const { inset, noticeHeight, padding } = await page.evaluate(() => {
    const element = document.querySelector('.auth-notice')!;
    return {
      inset: Number.parseFloat(document.documentElement.style.getPropertyValue('--auth-notice-inset')),
      noticeHeight: element.getBoundingClientRect().height,
      padding: Number.parseFloat(getComputedStyle(document.body).paddingBottom),
    };
  });

  expect(noticeHeight).toBeGreaterThan(100);
  expect(padding).toBe(inset);
  expect(padding).toBeGreaterThanOrEqual(noticeHeight);
});
