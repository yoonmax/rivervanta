import { expect, test } from '@playwright/test';
import { watchErrors } from './helpers';

const routes = [
  { path: '/', heading: null },
  { path: '/scanner', heading: 'Vision Scanner' },
  { path: '/analyzer', heading: 'Recording Analyzer' },
  { path: '/lab', heading: 'Simulation Lab' },
  { path: '/history', heading: 'Hand History' },
  { path: '/diagnostics', heading: 'Diagnostics' },
  { path: '/settings', heading: 'Settings' },
];

test('every primary route renders without console errors', async ({ page }) => {
  const watch = watchErrors(page);
  for (const r of routes) {
    await page.goto(r.path);
    if (r.heading)
      await expect(page.getByRole('heading', { level: 1, name: r.heading })).toBeVisible();
    else
      await expect(page.getByText('A new dimension of poker intelligence.').first()).toBeVisible();
  }
  watch.assertClean();
});

test('primary navigation moves between screens', async ({ page, isMobile }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Primary' }).locator('visible=true');
  await nav.getByRole('link', { name: isMobile ? 'Lab' : 'Simulation Lab' }).click();
  await expect(page).toHaveURL(/\/lab$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Simulation Lab' })).toBeVisible();
  await nav.getByRole('link', { name: isMobile ? 'History' : 'Hand History' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Hand History' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/lab$/);
});
