import { expect, test } from '@playwright/test';
import { watchErrors } from './helpers';

test('equity lab computes an exact flop equity and decision comparison', async ({ page }) => {
  const watch = watchErrors(page);
  await page.goto('/lab');
  const equity = page.getByTestId('hero-equity');
  await expect(equity).toHaveText(/^\d+\.\d%$/);
  await expect(page.getByText('exact', { exact: true })).toBeVisible();
  await expect(page.getByText('Decision comparison')).toBeVisible();
  // Changing the villain range changes the result.
  const before = await equity.textContent();
  await page.getByRole('button', { name: 'Premium' }).click();
  await expect(equity).not.toHaveText(before!);
  watch.assertClean();
});

test('hand simulator deals and plays a hand to completion', async ({ page }) => {
  const watch = watchErrors(page);
  await page.goto('/lab');
  await page.getByRole('tab', { name: 'Hand simulator' }).click();
  await page.getByRole('button', { name: 'Deal hand' }).click();
  for (let i = 0; i < 12; i++) {
    if (await page.getByRole('button', { name: 'Next hand' }).isVisible()) break;
    const check = page.getByRole('button', { name: 'Check', exact: true });
    const call = page.getByRole('button', { name: /^Call / });
    const run = page.getByRole('button', { name: 'Run to completion' });
    if (await check.isVisible()) await check.click();
    else if (await call.isVisible()) await call.click();
    else if (await run.isVisible()) await run.click();
    await page.waitForTimeout(150);
  }
  await expect(page.getByRole('button', { name: 'Next hand' })).toBeVisible();
  await expect(page.getByText(/wins \d+/)).toBeVisible();
  watch.assertClean();
});

test('decision comparison uses size-dependent folds by default and can switch to fixed', async ({
  page,
}) => {
  await page.goto('/lab');
  await expect(page.getByTestId('hero-equity')).toHaveText(/%$/);
  await expect(page.getByText(/Folds \d+%, equity when called/).first()).toBeVisible();
  await page.getByRole('radio', { name: 'Fixed %' }).click();
  await expect(page.getByLabel('Fold frequency (all sizes)')).toBeVisible();
});

test('river equilibrium solver runs on a river spot and reports exploitability', async ({
  page,
}) => {
  const watch = watchErrors(page);
  await page.goto('/lab');
  await page.getByRole('button', { name: 'Board card 4: empty' }).click();
  await page.getByRole('button', { name: '9d', exact: true }).click();
  await page.getByRole('button', { name: 'Board card 5: empty' }).click();
  await page.getByRole('button', { name: '4s', exact: true }).click();
  await page.getByRole('button', { name: 'Solve spot' }).click();
  await expect(page.getByTestId('river-solution')).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText(/exploitability [\d.]+% of pot/)).toBeVisible();
  watch.assertClean();
});
