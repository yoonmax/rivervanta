import { expect, test } from '@playwright/test';

test('web app manifest is installable', async ({ request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.ok()).toBe(true);
  const m = await res.json();
  expect(m.name).toBe('RiverVanta');
  expect(m.display).toBe('standalone');
  expect(m.start_url).toBe('/');
  const sizes = m.icons.map((i: { sizes: string }) => i.sizes);
  expect(sizes).toContain('192x192');
  expect(sizes).toContain('512x512');
  expect(m.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
  for (const icon of m.icons) expect((await request.get(icon.src)).ok()).toBe(true);
  expect((await request.get('/apple-touch-icon.png')).ok()).toBe(true);
});

test('service worker caches the shell and the app works offline', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Wait until the precache is populated.
  await expect
    .poll(
      async () =>
        page.evaluate(async () => (await caches.keys()).some((k) => k.includes('precache'))),
      { timeout: 30_000 },
    )
    .toBe(true);
  await page.reload();
  await expect
    .poll(async () => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  await context.setOffline(true);
  await page.goto('/lab');
  await expect(page.getByRole('heading', { level: 1, name: 'Simulation Lab' })).toBeVisible();
  await expect(page.getByTestId('hero-equity')).toHaveText(/%$/);
  await context.setOffline(false);
});

test('large model assets are not precached; the glyph model is', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => navigator.serviceWorker.ready);
  await expect
    .poll(async () => page.evaluate(async () => (await caches.keys()).length), { timeout: 30_000 })
    .toBeGreaterThan(0);
  const urls = await page.evaluate(async () => {
    const out: string[] = [];
    for (const k of await caches.keys())
      for (const r of await (await caches.open(k)).keys()) out.push(r.url);
    return out;
  });
  // Large opt-in assets stay out of the precache; the 260 KB glyph model is cached for offline
  // retrospective analysis.
  expect(
    urls.some((u) => u.endsWith('.wasm') || u.endsWith('.onnx') || u.includes('card-classifier')),
  ).toBe(false);
  expect(urls.some((u) => u.includes('/models/glyphnet-v1.json'))).toBe(true);
});

test('diagnostics reports browser capabilities', async ({ page }) => {
  await page.goto('/diagnostics');
  await expect(page.getByText('WebAssembly', { exact: true })).toBeVisible();
  await expect(page.getByText('Secure context (HTTPS)')).toBeVisible();
});
