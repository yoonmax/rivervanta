/**
 * Captures real screenshots of the running production build for the README.
 * Requires `pnpm preview` on :4173 and e2e fixtures (camera.y4m) generated.
 * Usage: pnpm exec tsx scripts/capture-screenshots.ts
 */
import { chromium, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../../../docs/screenshots/', import.meta.url));
const camera = fileURLToPath(new URL('../e2e/fixtures/camera.y4m', import.meta.url));
const base = 'http://localhost:4173';

const browser = await chromium.launch({
  args: [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-video-capture=${camera}`,
  ],
});

async function shot(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}${name}.png` });
  console.log('saved', name);
}

const desktop = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  permissions: ['camera'],
  reducedMotion: 'reduce',
});
let p = await desktop.newPage();
await p.goto(base + '/');
await shot(p, 'home-desktop');
await p.goto(base + '/analyzer?demo=1');
await p.getByRole('button', { name: 'Analyse all frames' }).click();
await p.getByText('complete', { exact: true }).waitFor({ timeout: 60_000 });
await p.getByRole('button', { name: 'Previous frame' }).click();
await p.getByRole('button', { name: 'Previous frame' }).click();
await p.evaluate(() => window.scrollTo(0, 0));
await shot(p, 'analyzer-desktop');
await p.goto(base + '/lab');
await p.getByTestId('hero-equity').waitFor();
await p.waitForTimeout(1500);
await shot(p, 'lab-desktop');
await p.goto(base + '/scanner');
await p.getByRole('button', { name: 'Start camera' }).click();
await p.getByText(/Hero equity vs/).waitFor({ timeout: 40_000 });
await p.waitForTimeout(1500);
await shot(p, 'scanner-desktop');
await p.getByRole('button', { name: 'Stop' }).first().click();
await p.goto(base + '/diagnostics');
await p.getByRole('button', { name: 'Run benchmark' }).click();
await p.getByText('Card accuracy').first().waitFor({ timeout: 120_000 });
await shot(p, 'diagnostics-desktop');
await p.goto(base + '/display');
await p.waitForTimeout(1200);
await shot(p, 'display-mode');

const mobile = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  permissions: ['camera'],
  reducedMotion: 'reduce',
});
p = await mobile.newPage();
await p.goto(base + '/');
await shot(p, 'home-mobile');
await p.goto(base + '/lab');
await p.getByTestId('hero-equity').waitFor();
await p.waitForTimeout(1500);
await shot(p, 'lab-mobile');
await p.goto(base + '/scanner');
await p.getByRole('button', { name: 'Start camera' }).click();
await p.getByText('Controlled simulator').waitFor({ timeout: 40_000 });
await p.waitForTimeout(1500);
await shot(p, 'scanner-mobile');
await browser.close();
