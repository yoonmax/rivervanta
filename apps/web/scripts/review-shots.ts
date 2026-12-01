/** Captures every screen at several viewports into a scratch folder for visual review. */
import { chromium } from '@playwright/test';
const out = process.argv[2]!;
const sizes = [
  { name: 'se', width: 375, height: 667 },
  { name: 'pro', width: 393, height: 852 },
  { name: 'ipad', width: 820, height: 1180 },
  { name: 'desk', width: 1440, height: 900 },
];
const routes = [
  '/',
  '/scanner',
  '/analyzer?demo=1',
  '/lab',
  '/history',
  '/diagnostics',
  '/settings',
];
const browser = await chromium.launch();
for (const s of sizes.filter((x) =>
  (process.argv[3] ?? 'se,pro,ipad,desk').split(',').includes(x.name),
)) {
  const ctx = await browser.newContext({
    viewport: { width: s.width, height: s.height },
    deviceScaleFactor: 1,
    isMobile: s.width < 800,
    hasTouch: s.width < 800,
    reducedMotion: 'reduce',
  });
  const page = await ctx.newPage();
  for (const r of routes) {
    await page.goto('http://localhost:4173' + r);
    await page.waitForTimeout(r.includes('demo') ? 4000 : 1200);
    await page.screenshot({
      path: `${out}/${s.name}${r.replace(/[/?=]/g, '_') || '_home'}.png`,
      fullPage: true,
    });
  }
  await ctx.close();
}
await browser.close();
