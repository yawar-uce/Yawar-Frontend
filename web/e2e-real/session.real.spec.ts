import { expect, test, type Page } from '@playwright/test';
import { API, KEYCLOAK, shot, signIn, staff, tokenOf } from './support';

// The session stays open longer than the access token lives (five minutes in the realm): the person goes on working with no
// sign-in and no error. Two tabs of two people wait at the same time: a visible one, whose token is renewed by the timer, and a
// hidden one, which does not renew by itself and has to do it before its next request.

const claims = (authorization: string) => JSON.parse(Buffer.from(authorization.split('.')[1], 'base64url').toString()) as { iat: number; exp: number };

test('the token is renewed while the session stays open longer than it lives', async ({ page, browser }) => {
  test.setTimeout(480_000);
  const hidden = await (await browser.newContext()).newPage();
  const watch = (target: Page) => {
    const seen = { refused: [] as number[], renewals: 0 };
    target.on('response', (response) => {
      if (response.url().startsWith(API) && [401, 403].includes(response.status())) seen.refused.push(response.status());
      if (response.url().startsWith(KEYCLOAK) && response.url().endsWith('/token') && response.ok()) seen.renewals += 1;
    });
    return seen;
  };

  const open = async (target: Page, user: string) => {
    const authorization = await tokenOf(target, () => signIn(target, staff(user), '/staff/inventory'));
    await expect(target.getByText(/disponibles, .* en cuarentena/)).toBeVisible();
    return authorization;
  };
  const first = await open(page, 'yw.auditor01');
  const firstHidden = await open(hidden, 'yw.admin01');
  await hidden.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }));
  const visibleSeen = watch(page);
  const hiddenSeen = watch(hidden);

  const { exp } = claims(firstHidden);
  await page.waitForTimeout(exp * 1000 - Date.now() + 10_000);
  expect(visibleSeen.renewals, 'the timer of the visible tab renewed it').toBeGreaterThan(0);
  expect(hiddenSeen.renewals, 'the hidden tab kept the old one').toBe(0);

  for (const [target, old] of [[page, first], [hidden, firstHidden]] as const) {
    const answer = target.waitForResponse((response) => response.url().includes('/api/v1/stock/summary') && response.request().method() === 'GET');
    const renewed = await tokenOf(target, () => target.getByRole('button', { name: 'Actualizar' }).click());
    expect(claims(old).exp * 1000, 'the first token had expired').toBeLessThan(Date.now());
    expect(claims(renewed).exp, 'the request carries a token that lives').toBeGreaterThan(Date.now() / 1000);
    expect((await answer).status()).toBe(200);
    await expect(target.getByRole('button', { name: 'Cerrar sesión' })).toBeVisible();
  }
  expect([...visibleSeen.refused, ...hiddenSeen.refused]).toEqual([]);
  await shot(page, 'sesion-renovada');
});
