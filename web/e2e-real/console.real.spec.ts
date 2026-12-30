import { expect, test, type Page } from '@playwright/test';
import { h1, signIn, signUpDonor, staff, WEB, type Account } from './support';

// The console of the browser on the screens of the campaigns and the indicators, against the real local stack: no error, no
// warning, and nothing that names a person or carries a token. Read only, but for the donor account the last test makes.

const TOKEN = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/;
const MAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/i;

interface Line {
  type: string;
  text: string;
}

/** What the app writes in the console from now on. The pages of Keycloak are not the app: their lines are left out. */
function listen(page: Page): Line[] {
  const lines: Line[] = [];
  const ofTheApp = () => page.url().startsWith(WEB);
  page.on('console', (message) => {
    if (ofTheApp()) lines.push({ type: message.type(), text: message.text() });
  });
  page.on('pageerror', (error) => {
    if (ofTheApp()) lines.push({ type: 'pageerror', text: error.message });
  });
  return lines;
}

/** Chromium says this of the hidden frame with which the Keycloak adapter watches the session: it is not of the app. */
const SESSION_FRAME = 'An iframe which has both allow-scripts and allow-same-origin for its sandbox attribute can escape its sandboxing.';

function expectClean(lines: Line[], account: Account) {
  const loud = lines.filter(({ type, text }) => (type === 'error' || type === 'warning' || type === 'pageerror') && text !== SESSION_FRAME);
  expect(loud.map(({ type, text }) => `${type}: ${text.slice(0, 200)}`), 'errors and warnings in the console').toEqual([]);
  for (const { text } of lines) {
    expect(text, 'no token in the console').not.toMatch(TOKEN);
    expect(text, 'no address in the console').not.toMatch(MAIL);
    expect(text.toLowerCase(), 'no account name in the console').not.toContain(account.username.toLowerCase());
  }
}

async function walk(page: Page, account: Account, screens: Array<[path: string, title: string]>) {
  const lines = listen(page);
  await signIn(page, account, screens[0][0]);
  for (const [path, title] of screens) {
    await page.goto(path);
    await expect(h1(page, title)).toBeVisible();
    await page.waitForLoadState('networkidle');
  }
  return lines;
}

test('recruitment walks the campaigns and the dashboard with a clean console', async ({ page }) => {
  const account = staff('yw.recruit01');
  const lines = await walk(page, account, [
    ['/staff/campaigns', 'Campañas'],
    ['/staff/campaigns/new', 'Nueva campaña'],
    ['/staff/analytics', 'Tablero de indicadores'],
  ]);
  // One campaign, when there is one: the detail asks for its results too.
  await page.goto('/staff/campaigns');
  const first = page.getByRole('main').getByRole('row').getByRole('link').first();
  if (await first.isVisible().catch(() => false)) {
    await first.click();
    await expect(h1(page, 'Detalle de la campaña')).toBeVisible();
    await page.waitForLoadState('networkidle');
  }
  expectClean(lines, account);
});

test('the administrator walks the indicators, the forecast of both datasets and the reports with a clean console', async ({ page }) => {
  const account = staff('yw.admin01');
  const lines = await walk(page, account, [
    ['/staff/analytics', 'Tablero de indicadores'],
    ['/staff/analytics/forecast', 'Pronóstico de demanda'],
    ['/staff/analytics/forecast?datos=ficticios', 'Pronóstico de demanda'],
    ['/staff/analytics/reports', 'Reportes de indicadores'],
    ['/staff/campaigns', 'Campañas'],
  ]);
  expectClean(lines, account);
});

test('the auditor reads the campaigns and the forecast with a clean console', async ({ page }) => {
  const account = staff('yw.auditor01');
  const lines = await walk(page, account, [
    ['/staff/campaigns', 'Campañas'],
    ['/staff/analytics', 'Tablero de indicadores'],
    ['/staff/analytics/forecast?datos=ficticios', 'Pronóstico de demanda'],
  ]);
  expectClean(lines, account);
});

test('a donor walks the notices, the invitation switch and the consents, and a visitor the unsubscribe page, with a clean console', async ({ page, browser }) => {
  const lines = listen(page);
  const account = await signUpDonor(page, `${Date.now()}`.slice(-6) + 'con');
  for (const path of ['/donor', '/donor/notifications', '/donor/notifications/settings', '/donor/consents', '/donor/profile']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
  }
  expectClean(lines, account);

  // The page of the link of the mail, with a code nobody gave: it needs no session and asks for nothing until the button.
  const visitor = await (await browser.newContext()).newPage();
  const seen = listen(visitor);
  await visitor.goto('/unsubscribe#AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  await expect(h1(visitor, 'Invitaciones a donar')).toBeVisible();
  await visitor.waitForLoadState('networkidle');
  expectClean(seen, account);
});
