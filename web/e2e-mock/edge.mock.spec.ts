import { connectPolicy } from '../../scripts/connectPolicy.mjs';
import { BALANCER_WS_URL, EDGE_URL } from './edge';
import { edgeScenarios } from './edgeScenarios';
import { expect, test } from './fixtures';

edgeScenarios({ origin: 'http://localhost:5173', bakedPolicy: false, open: (page) => ({ page, target: page }) });

// The scenarios play the server of the WebSocket, and a WebSocket that is played does not go through the policy. Here it is the one of the browser.
test('the policy lets a WebSocket go to the balancer, and to no other host', async ({ page }) => {
  const policy = connectPolicy({ apiUrl: EDGE_URL, wsUrl: BALANCER_WS_URL, keycloakUrl: 'http://localhost:8080' });
  await page.route('http://localhost:5173/policy', (route) => route.fulfill({ contentType: 'text/html', headers: { 'content-security-policy': policy }, body: '<p>policy</p>' }));
  await page.goto('http://localhost:5173/policy');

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
