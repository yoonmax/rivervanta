/**
 * Cold-start measurement of the production build: CPU throttled 4× and a "Fast 3G/4G"-like
 * network profile via CDP. Reports First Contentful Paint and time until the home actions
 * are interactive, plus transferred bytes. Chromium emulation only — not an iPhone measurement.
 * Usage (preview on :4173): pnpm exec tsx scripts/perf-startup.ts
 */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const runs: Record<string, number>[] = [];
const browser = await chromium.launch();
for (let i = 0; i < 3; i++) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (9 * 1024 * 1024) / 8,
    uploadThroughput: (3 * 1024 * 1024) / 8,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  let bytes = 0;
  cdp.on(
    'Network.loadingFinished',
    (e: { encodedDataLength: number }) => (bytes += e.encodedDataLength),
  );
  const t0 = Date.now();
  await page.goto('http://localhost:4173/', { waitUntil: 'commit' });
  await page.getByRole('link', { name: /Start Scanner/ }).waitFor();
  const interactive = Date.now() - t0;
  await page.waitForLoadState('networkidle');
  const fcp = await page.evaluate(
    () => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
  );
  runs.push({
    fcpMs: Math.round(fcp ?? -1),
    interactiveMs: interactive,
    transferredKB: Math.round(bytes / 1024),
  });
  await ctx.close();
}
await browser.close();
const median = (k: string) => [...runs.map((r) => r[k]!)].sort((a, b) => a - b)[1]!;
const summary = {
  profile: 'Chromium, CPU 4x throttle, 150 ms RTT, 9 Mbps down, cold cache, no service worker',
  median: {
    fcpMs: median('fcpMs'),
    interactiveMs: median('interactiveMs'),
    transferredKB: median('transferredKB'),
  },
  runs,
};
console.log(JSON.stringify(summary));
const out = fileURLToPath(new URL('../../../docs/benchmarks/', import.meta.url));
mkdirSync(out, { recursive: true });
writeFileSync(
  `${out}startup-${process.argv[2] ?? 'current'}.json`,
  JSON.stringify(summary, null, 1) + '\n',
);
