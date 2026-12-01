/**
 * Soak / performance test of the Vision Scanner in Chromium with a synthetic fake camera.
 * Optional CPU throttling approximates slower phones (it does not reproduce iPhone GPU,
 * thermal or Safari behaviour). Samples page JS heap after forced GC to detect leaks.
 *
 * Usage (preview server on :4173): pnpm exec tsx scripts/perf-soak.ts [seconds] [throttle]
 */
import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const seconds = Number(process.argv[2] ?? 120);
const throttle = Number(process.argv[3] ?? 4);
const camera = fileURLToPath(new URL('../e2e/fixtures/camera.y4m', import.meta.url));
const browser = await chromium.launch({
  args: [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-video-capture=${camera}`,
    '--js-flags=--expose-gc',
  ],
});
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  permissions: ['camera'],
});
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send('Performance.enable');
if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
await page.goto('http://localhost:4173/scanner');
await page.getByRole('button', { name: 'Start camera' }).click();
await page.getByText('Controlled simulator').waitFor({ timeout: 60_000 });
const samples: {
  t: number;
  heapMB: number;
  fps: string;
  latency: string;
  dropped: string;
  processed: string;
}[] = [];
const t0 = Date.now();
const metric = async (label: string): Promise<string> =>
  (await page.locator(`text=${label}`).first().locator('xpath=..').innerText()).split('\n')[1] ??
  '';
while ((Date.now() - t0) / 1000 < seconds) {
  await page.waitForTimeout(10_000);
  await cdp.send('HeapProfiler.collectGarbage');
  const m = await cdp.send('Performance.getMetrics');
  const heap = m.metrics.find((x) => x.name === 'JSHeapUsedSize')!.value / 1048576;
  const s = {
    t: Math.round((Date.now() - t0) / 1000),
    heapMB: +heap.toFixed(2),
    fps: await metric('Analysis'),
    latency: await metric('Latency'),
    dropped: await metric('Dropped'),
    processed: await metric('Tracking'),
  };
  samples.push(s);
  console.log(JSON.stringify(s));
}
const first = samples[1] ?? samples[0]!;
const last = samples[samples.length - 1]!;
const summary = {
  seconds,
  cpuThrottle: throttle,
  heapStartMB: first.heapMB,
  heapEndMB: last.heapMB,
  heapGrowthMB: +(last.heapMB - first.heapMB).toFixed(2),
  samples,
};
const out = fileURLToPath(new URL('../../../docs/benchmarks/', import.meta.url));
mkdirSync(out, { recursive: true });
writeFileSync(`${out}soak-${throttle}x.json`, JSON.stringify(summary, null, 1) + '\n');
console.log('heap growth', summary.heapGrowthMB, 'MB over', seconds, 's');
await browser.close();
