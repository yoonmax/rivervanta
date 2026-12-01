import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { watchErrors } from './helpers';

const fixture = (n: string) => fileURLToPath(new URL(`./fixtures/${n}`, import.meta.url));

test('synthetic demo runs recognition and reconstructs a complete hand', async ({ page }) => {
  const watch = watchErrors(page);
  await page.goto('/analyzer?demo=1');
  await expect(page.getByText('Synthetic demo data')).toBeVisible();
  await page.getByRole('button', { name: 'Analyse all frames' }).click();
  await expect(page.getByRole('button', { name: 'Analyse all frames' })).toBeVisible({
    timeout: 40_000,
  });
  await expect(page.getByText('complete', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save to history' }).click();
  await page.getByRole('link', { name: 'Saved — open' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Hand History' })).toBeVisible();
  await expect(page.getByText('Synthetic demonstration hand')).toBeVisible();
  watch.assertClean();
});

test('image import recognises the controlled display', async ({ page }) => {
  const watch = watchErrors(page);
  await page.goto('/analyzer');
  await page.getByTestId('file-input').setInputFiles(fixture('scene.png'));
  await expect(page.getByText('Recognised')).toBeVisible();
  await expect(page.getByText('board:0').first()).toBeVisible();
  // JSON export
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON' }).click();
  expect((await download).suggestedFilename()).toMatch(/^rivervanta-recognition-\d+\.json$/);
  watch.assertClean();
});

test('images without the controlled display are reported honestly', async ({ page }) => {
  await page.goto('/analyzer');
  await page.getByTestId('file-input').setInputFiles(fixture('plain.png'));
  await expect(page.getByText('No calibrated display').first()).toBeVisible();
});

test('video import supports scrubbing and frame analysis', async ({ page }) => {
  const watch = watchErrors(page);
  await page.goto('/analyzer');
  await page.getByTestId('file-input').setInputFiles(fixture('scene.webm'));
  await expect(page.getByRole('slider', { name: 'Timeline' })).toBeVisible();
  await expect(page.getByText(/Recognised|Low confidence/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Next frame' }).click();
  await page.getByRole('button', { name: 'Analyse recording' }).click();
  await expect(page.getByRole('button', { name: 'Analyse recording' })).toBeVisible({
    timeout: 40_000,
  });
  await expect(page.getByText('Hand reconstruction')).toBeVisible();
  watch.assertClean();
});

test('unsupported files show an error', async ({ page }) => {
  await page.goto('/analyzer');
  await page
    .getByTestId('file-input')
    .setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(page.getByRole('alert')).toContainText('Unsupported file type');
});

test('third-party coloured-face cards are read retrospectively with inferred positions', async ({
  page,
}) => {
  const watch = watchErrors(page);
  await page.goto('/analyzer');
  await page.getByTestId('file-input').setInputFiles(fixture('coloured.png'));
  await expect(page.getByText('Third-party layout · positions inferred')).toBeVisible();
  await expect(page.getByText('hero:0')).toBeVisible();
  await expect(page.getByText(/Live analysis is disabled/)).toBeVisible();
  watch.assertClean();
});
