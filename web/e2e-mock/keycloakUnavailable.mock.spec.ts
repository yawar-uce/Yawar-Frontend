import { expect, type Page, type Route } from '@playwright/test';
import { test } from './fixtures';
import { expectNoSeriousA11yViolations } from './a11y';

// A slow or unreachable Keycloak must not keep the app waiting for ever (YAW-247, ADR-031): the public pages render at once,
// and after the bounded wait of the app (5 s, auth/initTimeout.ts) the visitor is anonymous and a notice says the sign-in
// service did not answer. Nothing here uses mockBackend: the identity service is the thing that is broken.
//
// The waits are driven by the Playwright clock, not by the wall clock: the timers of the page are frozen after the load and
// move only with `clock.runFor`, so the 5 s bound is checked to the millisecond and the suite does not depend on how fast the
// machine is. One smoke test at the end runs in real time with a generous bound.
const KEYCLOAK = 'http://localhost:8080/**';
const COOKIE_CHECK = '/protocol/openid-connect/3p-cookies/step1.html';
/** The bound of the app (auth/initTimeout.ts), and the two sides of it. */
const BOUND_MS = 5000;
const JUST_BEFORE_MS = BOUND_MS - 100;
const JUST_AFTER_MS = 200;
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
 * frame has no timeout in keycloak-js: only the timer of AuthProvider ends the wait. `silentFrameRequested` settles when
 * that request has reached the network, so the test moves the clock only after keycloak-js has set all of its timers.
 */
function stuckSilentFrame() {
  let requested!: () => void;
  const silentFrameRequested = new Promise<void>((resolve) => (requested = resolve));
  const answer = async (route: Route) => {
    if (route.request().url().includes(COOKIE_CHECK)) {
      return route.fulfill({ contentType: 'text/html', body: '<script>parent.postMessage("supported", "*")</script>' });
    }
    requested();
    return never();
  };
  return { answer, silentFrameRequested };
}

const notice = (page: Page) => page.locator('.auth-notice');

/** Starts counting layout shifts (CLS, without those right after a user input) before the page's own scripts run. */
async function countLayoutShifts(page: Page) {
  await page.addInitScript(() => {
    const state = { cls: 0 };
    (window as unknown as { __cls: typeof state }).__cls = state;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as Array<{ value: number; hadRecentInput: boolean }>) {
        if (!entry.hadRecentInput) state.cls += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  return () => page.evaluate(() => (window as unknown as { __cls: { cls: number } }).__cls.cls);
}

/** Opens the page with the timers frozen at the moment it loads: nothing waits for real time from here on. */
async function open(page: Page, path: string, answer: (route: Route) => Promise<void>) {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.route(KEYCLOAK, answer);
  await page.goto(path, { waitUntil: 'commit' });
}

for (const { name, answer } of BROKEN) {
  test.describe(`Keycloak ${name}`, () => {
    test('the landing renders at once, with the timers frozen: no loading state, no notice, no serious a11y violation', async ({ page }) => {
      await open(page, '/', answer);
      const h1 = page.getByRole('heading', { level: 1 });

      // The timers of the page are frozen, so "at once" does not depend on how fast this machine is.
      await expect(h1).toBeVisible();
      await expect(h1).toContainText('Dona sangre en Ecuador');
      await expect(page.getByText(/^Cargando/)).toHaveCount(0);
      await expect(notice(page)).toHaveCount(0);
      // The calls to action are hidden same-size boxes until the session is known.
      await expect(page.getByRole('button', { name: 'Ya tengo cuenta: entrar' })).toHaveCount(0);
      await page.clock.resume();
      await expectNoSeriousA11yViolations(page);
    });

    test('the calls to action replace their boxes once the wait is over', async ({ page }) => {
      await open(page, '/', answer);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

      await page.clock.runFor(BOUND_MS + JUST_AFTER_MS);

      await expect(page.getByRole('button', { name: 'Ya tengo cuenta: entrar' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Crear mi cuenta de donante' })).toBeVisible();
    });

    test('after the bounded wait the visitor is anonymous, the header offers sign-in and a notice explains it', async ({ page }) => {
      await open(page, '/', answer);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

      await page.clock.runFor(BOUND_MS + JUST_AFTER_MS);

      await expect(notice(page)).toBeVisible();
      const header = page.getByRole('banner');
      await expect(header.getByRole('button', { name: 'Iniciar sesión' })).toBeVisible();
      await expect(header.getByRole('link', { name: 'Crear cuenta' })).toBeVisible();
      // The visible notice has no live role: a hidden status region, mounted from the start, carries the announcement.
      await expect(notice(page)).not.toHaveAttribute('role', /.+/);
      await expect(page.getByTestId('auth-notice-live')).toHaveAttribute('role', 'status');
      // Out of the flow: it must not add a pixel to the height of the page (the visual baselines would move).
      await expect(page.getByTestId('auth-notice-live')).toHaveCSS('position', 'absolute');
      await expect(page.getByTestId('auth-notice-live')).toHaveText('No pudimos conectar con el servicio de acceso.');
      await expect(notice(page)).toContainText('No pudimos conectar con el servicio de acceso.');
      await expect(notice(page).getByRole('button', { name: 'Reintentar' })).toBeVisible();
      // axe waits on timers of the page: let the clock run again for the audit (the bound has already been checked).
      await page.clock.resume();
      await expectNoSeriousA11yViolations(page);

      // It does not block the page, and it closes with its button.
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Dona sangre en Ecuador');
      await notice(page).getByRole('button', { name: 'Cerrar aviso' }).click();
      await expect(notice(page)).toHaveCount(0);
      await expect(page.getByTestId('auth-notice-live')).toBeEmpty();
    });

    test('a page that needs the session says so once the wait is over, instead of loading for ever', async ({ page }) => {
      await open(page, '/donor', answer);

      await expect(page.getByRole('status').filter({ hasText: 'Cargando' })).toBeVisible();
      await page.clock.runFor(BOUND_MS + JUST_AFTER_MS);

      await expect(page.getByRole('heading', { level: 1, name: 'Inicia sesión para continuar' })).toBeVisible();
    });
  });
}

test.describe('Keycloak answers the cookie check but never the silent frame', () => {
  test('the landing renders at once, and the notice waits for the 5 s of the app, not the 4 s of keycloak-js', async ({ page }) => {
    const stuck = stuckSilentFrame();
    await open(page, '/', stuck.answer);

    // Timers frozen: the landing is there and there is no notice yet.
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Dona sangre en Ecuador');
    await stuck.silentFrameRequested;
    await expect(notice(page)).toHaveCount(0);

    // Past the 4 s of keycloak-js's own timer (which does not cover this step) and still short of the app's 5 s.
    await page.clock.runFor(JUST_BEFORE_MS);
    await expect(notice(page)).toHaveCount(0);

    await page.clock.runFor(JUST_AFTER_MS);
    await expect(notice(page)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Dona sangre en Ecuador');
  });

  test('the notice can be closed with Escape from inside it', async ({ page }) => {
    const stuck = stuckSilentFrame();
    await open(page, '/', stuck.answer);
    await stuck.silentFrameRequested;
    await page.clock.runFor(BOUND_MS + JUST_AFTER_MS);
    await expect(notice(page)).toBeVisible();

    await notice(page).getByRole('button', { name: 'Reintentar' }).focus();
    await page.keyboard.press('Escape');

    await expect(notice(page)).toHaveCount(0);
  });
});

test('at 360 px the notice does not hide the end of the page: the body reserves its height', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page, '/', never);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.clock.runFor(BOUND_MS + JUST_AFTER_MS);
  await expect(notice(page)).toBeVisible();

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

test.describe('real time', () => {
  // The only test on the wall clock: a smoke check that the notice does arrive without any fake timers. The bound is generous
  // on purpose (the exact 5 s is checked above with the clock), so a slow runner does not make it flaky.
  test('smoke: with a silent frame that never answers the notice appears on its own', async ({ page }) => {
    const stuck = stuckSilentFrame();
    await page.route(KEYCLOAK, stuck.answer);
    await page.goto('/', { waitUntil: 'commit' });

    await expect(notice(page)).toBeVisible({ timeout: 20_000 });
  });
});

for (const { width, height } of [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
]) {
  test(`Keycloak never answers: the whole fallback of the landing (placeholders replaced, notice shown) shifts nothing at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const layoutShift = await countLayoutShifts(page);
    await open(page, '/', never);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.clock.runFor(BOUND_MS + JUST_AFTER_MS);
    await expect(notice(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ya tengo cuenta: entrar' })).toBeVisible();

    expect(await layoutShift()).toBeLessThan(0.1);
  });

  // The footer used to be in view while a guarded page loaded, and the answer pushed it down (CLS 0.112 here).
  test(`Keycloak never answers: /donor loading, then "Inicia sesión", shifts nothing at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const layoutShift = await countLayoutShifts(page);
    await open(page, '/donor', never);
    await expect(page.getByRole('status').filter({ hasText: 'Cargando' })).toBeVisible();
    await page.clock.runFor(BOUND_MS + JUST_AFTER_MS);
    await expect(page.getByRole('heading', { level: 1, name: 'Inicia sesión para continuar' })).toBeVisible();
    await expect(notice(page)).toBeVisible();

    const cls = await layoutShift();
    test.info().annotations.push({ type: 'CLS', description: cls.toFixed(4) });
    expect(cls).toBeLessThan(0.1);
  });
}
