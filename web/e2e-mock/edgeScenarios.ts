import type { BrowserContext, Page } from '@playwright/test';
import { COLD_FRIDGES, COLD_NOW, FRIDGE_DEMO, FRIDGE_RED } from '@yawar/shared/testing/coldChain';
import { connectPolicy } from '../../scripts/connectPolicy.mjs';
import { coldChainBackend } from './coldChainBackend';
import { BALANCER_WS_URL, edge, EDGE_URL } from './edge';
import { expect, test } from './fixtures';
import { mockBackend } from './mockBackend';

// The edge of the backend (ADR-051, YAW-332) seen from a client: the execute-api address, its errors, the tokens of R20, the
// same origin when it is off, and the demonstration fridges. The same scenarios run in web, Android and desktop; each spec
// says where its app is served and how it gets a page.

export interface Client {
  origin: string;
  /** True for the builds that carry their Content-Security-Policy in the page. */
  bakedPolicy: boolean;
  /** The page of the app, and what to route (the page itself, or the context of the Electron window). */
  open(page: Page): { page: Page; target: Page | BrowserContext };
  /** Signs in when the build cannot restore the session by itself (Android). */
  signIn?(page: Page): Promise<void>;
}

const TOKEN_SECONDS = 300;
/** Past the margin of 60 seconds before the token expires, and before it does. */
const INSIDE_THE_MARGIN_MS = 250_000;

export function edgeScenarios(client: Client) {
  /** The staff portal of a logistics user, with the API at `apiUrl` and tokens of five minutes. */
  async function start(fixture: Page, apiUrl: string = EDGE_URL, wsUrl?: string) {
    const { page, target } = client.open(fixture);
    await page.clock.install({ time: COLD_NOW });
    const backend = await mockBackend(target, ['logistics'], client.origin, { scriptRedirect: true });
    backend.tokens.lifetime(TOKEN_SECONDS);
    const cold = await coldChainBackend(target, { origin: client.origin });
    const api = await edge(target, backend, { origin: client.origin, apiUrl, wsUrl });
    await page.goto(`${client.origin}/staff`);
    await client.signIn?.(page);
    await expect(page.getByRole('link', { name: 'Cadena de frío' })).toBeVisible();
    return { page, backend, cold, api };
  }
  const openColdChain = (page: Page) => page.getByRole('link', { name: 'Cadena de frío' }).click();
  const summary = (page: Page, text = '4 unidades: 1 en rango, 2 en excursión, 1 sin datos.') => expect(page.locator('.cold-status')).toHaveText(text);

  test('edge on: every call goes to the execute-api address, and the policy of the page allows that host and no other', async ({ page: fixture }) => {
    const { page, api } = await start(fixture);
    await openColdChain(page);
    await summary(page);

    expect(api.calls.length).toBeGreaterThan(0);
    expect([...new Set(api.calls.map((call) => call.origin))]).toEqual([EDGE_URL]);
    expect(api.bakedPolicy()).toBe(client.bakedPolicy);
    expect(api.blocked).toEqual([]);
    const other = await page.evaluate(() => fetch('https://other.example.test/').then(() => 'allowed', () => 'blocked'));
    expect(other).toBe('blocked');
    await expect.poll(() => api.blocked).toEqual(['https://other.example.test/']);
  });

  for (const [where, wsUrl, address] of [
    ['on the balancer when the environment says so', BALANCER_WS_URL, `${BALANCER_WS_URL}/ws`],
    ['on the host of the API without its own address', undefined, `${EDGE_URL.replace('https', 'wss')}/ws`],
  ] as const) {
    test(`edge on: the messages in real time are ${where}`, async ({ page: fixture }) => {
      const { api } = await start(fixture, EDGE_URL, wsUrl);
      await expect.poll(() => [...new Set(api.sockets)]).toEqual([address]);
      expect([...new Set(api.calls.map((call) => call.origin))]).toEqual([EDGE_URL]);
      expect(api.blocked).toEqual([]);
    });
  }

  // The scenarios play the server of the WebSocket, and a WebSocket that is played does not go through the policy. Here it is the one of the browser.
  test('the policy lets a WebSocket go to the balancer, and to no other host', async ({ page: fixture }) => {
    const { page, target } = client.open(fixture);
    const policy = connectPolicy({ apiUrl: EDGE_URL, wsUrl: BALANCER_WS_URL, keycloakUrl: 'http://localhost:8080' });
    await target.route(`${client.origin}/policy`, (route) => route.fulfill({ contentType: 'text/html', headers: { 'content-security-policy': policy }, body: '<p>policy</p>' }));
    await page.goto(`${client.origin}/policy`);

    const blocked = (address: string) =>
      page.evaluate(
        (url) =>
          new Promise<boolean>((resolve) => {
            document.addEventListener('securitypolicyviolation', () => resolve(true), { once: true });
            // Nobody answers at that address: an error without a violation means that the policy let it try.
            new WebSocket(url).onerror = () => setTimeout(() => resolve(false), 100);
          }),
        address,
      );
    expect(await blocked(`${BALANCER_WS_URL}/ws`)).toBe(false);
    expect(await blocked(`${EDGE_URL.replace('https', 'wss')}/ws`)).toBe(true);
    expect(await blocked('wss://other.example.test/ws')).toBe(true);
  });

  test('edge on: the token is renewed before it expires, so the edge never sees an old one', async ({ page: fixture }) => {
    const { page, backend, api } = await start(fixture);
    const first = backend.tokens.issued().at(-1);
    const before = api.calls.length;

    await page.clock.fastForward(INSIDE_THE_MARGIN_MS);
    await expect.poll(() => backend.tokens.issued().at(-1)).not.toBe(first);
    const second = backend.tokens.issued().at(-1);
    // As the edge would an instant later: the first token is over, and the second one is renewed in its turn.
    api.expireTokens();
    // The page sets the timer of the next renewal only once the second token has arrived, a moment after the backend
    // issued it; so the clock moves on until a third token comes, and only then does the page call the edge.
    await expect
      .poll(async () => {
        await page.clock.fastForward(INSIDE_THE_MARGIN_MS);
        return backend.tokens.issued().at(-1);
      })
      .not.toBe(second);
    await openColdChain(page);
    await summary(page);

    const used = api.calls.slice(before);
    expect(used.length).toBeGreaterThan(0);
    expect(used.every((call) => call.refused === undefined && call.token !== first)).toBe(true);
  });

  test('edge on: a 403 {"message"} for an expired token renews it and repeats the request once', async ({ page: fixture }) => {
    const { page, backend, api } = await start(fixture);
    // Keycloak does not answer while the token runs out, and is back when the edge refuses it.
    backend.tokens.refresh('down');
    await page.clock.fastForward(INSIDE_THE_MARGIN_MS);
    api.expireTokens(() => backend.tokens.refresh('ok'));
    await openColdChain(page);
    await summary(page);

    const refused = api.calls.filter((call) => call.refused === 403);
    expect(refused.length).toBeGreaterThan(0);
    for (const { path, token } of refused) {
      const repeated = api.calls.filter((call) => call.path === path && call.refused === undefined && call.token !== token);
      expect(repeated.length, path).toBeGreaterThan(0);
    }
    await expect(page.getByText('no tiene acceso')).toHaveCount(0);
  });

  test('edge on: a 403 {"message"} for an expired token that cannot be renewed asks to sign in again', async ({ page: fixture }) => {
    const { page, backend, api } = await start(fixture);
    backend.tokens.refresh('down');
    await page.clock.fastForward(INSIDE_THE_MARGIN_MS);
    api.expireTokens();
    await openColdChain(page);

    await expect(page.getByText('Tu sesión expiró. Vuelve a ingresar.').first()).toBeVisible();
    await expect(page.getByText('no tiene acceso')).toHaveCount(0);

    backend.tokens.refresh('ok');
    await page.getByRole('button', { name: 'Ingresar de nuevo' }).click();
    await summary(page);
  });

  test('edge on: a 403 {"message"} with a good token is about the role: no permission, and the token is not renewed', async ({ page: fixture }) => {
    const { page, backend, api } = await start(fixture);
    const issued = backend.tokens.issued().length;
    api.refuseAll(403);
    await openColdChain(page);

    await expect(page.getByText('Tu cuenta no tiene acceso a la cadena de frío.').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ingresar de nuevo' })).toHaveCount(0);
    expect(backend.tokens.issued()).toHaveLength(issued);
  });

  test('edge on: its 429 has no Retry-After: the screen asks to wait a minute, and recovers', async ({ page: fixture }) => {
    const { page, api } = await start(fixture);
    api.refuseAll(429);
    await openColdChain(page);
    const wait = page.getByText('Hiciste demasiadas solicitudes. Espera un minuto e inténtalo de nuevo.').first();
    // The automatic retry of the screen waits on the clock of the page.
    await expect(async () => {
      await page.clock.runFor(5_000);
      await expect(wait).toBeVisible({ timeout: 500 });
    }).toPass();

    api.refuseAll(null);
    await page.getByRole('button', { name: 'Reintentar' }).first().click();
    await summary(page);
  });

  test('edge off: the API is on the public host', async ({ page: fixture }) => {
    const { page, api } = await start(fixture, client.origin);
    await openColdChain(page);
    await summary(page);

    expect(api.calls.length).toBeGreaterThan(0);
    expect([...new Set(api.calls.map((call) => call.origin))]).toEqual([client.origin]);
    expect(api.blocked).toEqual([]);
  });

  test('a demonstration unit and its excursions say «Demostración», and a real one does not', async ({ page: fixture }) => {
    const { page, cold } = await start(fixture);
    cold.setFleet([FRIDGE_DEMO, ...COLD_FRIDGES]);
    await openColdChain(page);
    await summary(page, '5 unidades: 1 en rango, 3 en excursión, 1 sin datos.');

    const open = page.getByRole('region', { name: 'Excursiones abiertas' });
    const card = open.getByRole('article', { name: FRIDGE_DEMO.label });
    await expect(card.getByText('Demostración', { exact: true })).toBeVisible();
    await expect(open.getByRole('article', { name: FRIDGE_RED.label }).getByText('Demostración')).toHaveCount(0);
    await expect(page.getByText('Los totales incluyen las unidades de demostración')).toBeVisible();

    await card.getByRole('link', { name: `Ver detalle de ${FRIDGE_DEMO.label}` }).click();
    const excursions = page.getByRole('region', { name: /^Excursiones de / });
    await expect(excursions.getByRole('listitem').first()).toContainText('Demostración');
    await expect(page.locator('.cold-detail__state')).toContainText('Demostración');
  });
}
