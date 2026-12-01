import { expect, test } from '@playwright/test';

for (const path of [
  '/',
  '/scanner',
  '/analyzer',
  '/lab',
  '/history',
  '/diagnostics',
  '/settings',
]) {
  test(`no horizontal overflow on ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test('touch targets in the mobile tab bar are at least 44px tall', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'mobile only');
  await page.goto('/');
  const links = page
    .getByRole('navigation', { name: 'Primary' })
    .locator('visible=true')
    .getByRole('link');
  const n = await links.count();
  expect(n).toBe(5);
  for (let i = 0; i < n; i++) {
    const box = await links.nth(i).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
});
