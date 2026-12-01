import { expect, test } from '@playwright/test';
import { watchErrors } from './helpers';

test('fake camera stream is analysed in the worker and recognises the controlled display', async ({
  page,
}) => {
  const watch = watchErrors(page);
  await page.goto('/scanner');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByRole('button', { name: 'Stop' }).first()).toBeVisible();
  // The fake camera plays a synthetic capture of the controlled display.
  await expect(page.getByText('Controlled simulator')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Hero equity vs \d random hand/)).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Stop' }).first().click();
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeVisible();
  watch.assertClean();
});

test('camera permission denial shows a recoverable error', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException('denied', 'NotAllowedError'));
  });
  await page.goto('/scanner');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByRole('alert')).toContainText('Camera permission denied');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});
