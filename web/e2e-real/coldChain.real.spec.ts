import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { API, COLD_CHAIN, h1, shot, signIn, staff, tokenOf } from './support';

// The panel of the cold chain. No screen registers a refrigerator, so the demonstration one is registered through the public API
// with the session of logistics, once: the next runs find it.

const DEMO = 'Demo: nevera de la exposición';

test.skip(!COLD_CHAIN, 'the stack runs without ms-cold-chain');

test('h) logistics sees the refrigerators, and the demonstration one says «Demostración»', async ({ page }) => {
  let authorization = '';
  await test.step('a demonstration refrigerator exists', async () => {
    authorization = await tokenOf(page, () => signIn(page, staff('yw.logistics02'), '/staff/cold-chain'));
    const first = await page.request.get(`${API}/api/v1/fridges`, { params: { page: 0, size: 50 }, headers: { authorization } });
    expect(first.status()).toBe(200);
    const fridges = (await first.json()).items as Array<{ label: string; demo: boolean }>;
    if (fridges.some((fridge) => fridge.label === DEMO)) return;
    const created = await page.request.post(`${API}/api/v1/fridges`, {
      headers: { authorization, 'Idempotency-Key': randomUUID() },
      data: { label: DEMO, locationId: randomUUID(), component: 'RED_CELLS', demo: true },
    });
    expect(created.status()).toBe(201);
  });

  await page.reload();
  await expect(h1(page, 'Cadena de frío')).toBeVisible();
  await expect(page.locator('.cold-status')).toContainText(/^\d+ unidades: /);
  const rows = page.getByRole('table', { name: 'Unidades de la cadena de frío' }).getByRole('row');
  const demo = rows.filter({ hasText: DEMO });
  await expect(demo.getByText('Demostración', { exact: true })).toBeVisible();
  await expect(rows.filter({ hasNotText: DEMO }).getByText('Demostración', { exact: true })).toHaveCount(0);
  await shot(page, 'h1-cadena-de-frio');

  await demo.getByRole('link', { name: `Ver detalle de ${DEMO}` }).click();
  await expect(page.locator('.cold-detail__state')).toContainText('Demostración');
  await shot(page, 'h2-nevera-demo');
});
