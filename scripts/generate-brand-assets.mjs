/**
 * Generates RiverVanta brand assets (SVG + PNG) into assets/branding and apps/web/public.
 * Text is pre-outlined from Geist (SIL OFL 1.1) by scripts/brand/outline_text.py, so the
 * assets render identically without fonts installed.
 *
 * Usage: pnpm brand
 */
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const brandDir = join(root, 'assets/branding');
const publicDir = join(root, 'apps/web/public');
mkdirSync(brandDir, { recursive: true });
mkdirSync(join(publicDir, 'icons'), { recursive: true });
const outlines = JSON.parse(readFileSync(join(root, 'scripts/brand/outlines.json'), 'utf8'));

const COLORS = {
  bg: '#090C12',
  surface: '#10151F',
  ice: '#DCE6FF',
  periwinkle: '#567EF4',
  secondary: '#B4CBFF',
  text: '#F0F4FF',
  muted: '#8D9BB1',
};

// Geometry refined from the brief: vertically centred (shifted up 2 units) with a uniform
// notch gap between the inner triangle and the wings.
const OUTER = 'M10 13 L50 87 L90 13 H70 L50 52 L30 13 Z';
const INNER = 'M37 13 H63 L50 38 Z';

const gradient = (id, x1 = 20, y1 = 10, x2 = 66, y2 = 90) =>
  `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${COLORS.ice}"/><stop offset="0.5" stop-color="#9DB5FD"/><stop offset="1" stop-color="${COLORS.periwinkle}"/></linearGradient>`;

const mark = (fill) => `<path d="${OUTER}" fill="${fill}"/><path d="${INNER}" fill="${fill}"/>`;

const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none" role="img" aria-label="RiverVanta"><defs>${gradient('rv-a')}</defs>${mark('url(#rv-a)')}</svg>\n`;
const logoMonoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none" role="img" aria-label="RiverVanta">${mark('currentColor')}</svg>\n`;
const logoMonoLightSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none" role="img" aria-label="RiverVanta">${mark(COLORS.text)}</svg>\n`;

const W = outlines.wordmark;
const textScale = 0.72;
const baseline = 70;
const lockupWidth = Math.ceil(122 + W.width * textScale + 6);
const wordmark = (fill) =>
  `<path transform="translate(122 ${baseline - W.ascent * textScale}) scale(${textScale})" d="${W.d}" fill="${fill}"/>`;
const lockupSvg = (textFill, markFill, defs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lockupWidth} 100" fill="none" role="img" aria-label="rivervanta">${defs}${mark(markFill)}${wordmark(textFill)}</svg>\n`;

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs>${gradient('rv-f')}</defs><rect width="100" height="100" rx="22" fill="${COLORS.bg}"/><g transform="translate(14 13) scale(0.72)">${mark('url(#rv-f)')}</g></svg>\n`;

const appIcon = (size, inset, radius) => {
  const s = (size * (1 - inset * 2)) / 100;
  const off = size * inset;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs><radialGradient id="bgg" cx="50%" cy="38%" r="70%"><stop offset="0" stop-color="#121A2A"/><stop offset="1" stop-color="${COLORS.bg}"/></radialGradient>${gradient('rv-i')}</defs><rect width="${size}" height="${size}" rx="${radius}" fill="url(#bgg)"/><g transform="translate(${off} ${off + size * 0.01}) scale(${s})">${mark('url(#rv-i)')}</g></svg>`;
};

const T = outlines.tagline;
const og = (() => {
  const w = 1200;
  const h = 630;
  const lines = [];
  for (let x = 0; x <= w; x += 40)
    lines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${h}" stroke="#121826" stroke-width="1"/>`);
  for (let y = 0; y <= h; y += 40)
    lines.push(`<line x1="0" y1="${y}" x2="${w}" y2="${y}" stroke="#121826" stroke-width="1"/>`);
  const wmScale = 1.35;
  const tgScale = 0.3;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${gradient('rv-o')}<radialGradient id="glow" cx="30%" cy="45%" r="60%"><stop offset="0" stop-color="#16203A" stop-opacity="0.9"/><stop offset="1" stop-color="${COLORS.bg}" stop-opacity="0"/></radialGradient></defs><rect width="${w}" height="${h}" fill="${COLORS.bg}"/>${lines.join('')}<rect width="${w}" height="${h}" fill="url(#glow)"/><g transform="translate(110 205) scale(2.2)">${mark('url(#rv-o)')}</g><path transform="translate(380 ${318 - W.ascent * wmScale}) scale(${wmScale})" d="${W.d}" fill="${COLORS.text}"/><path transform="translate(384 ${392 - T.ascent * tgScale}) scale(${tgScale})" d="${T.d}" fill="${COLORS.muted}"/><rect x="380" y="430" width="64" height="3" rx="1.5" fill="${COLORS.periwinkle}"/></svg>`;
})();

const write = (name, content) => {
  writeFileSync(join(brandDir, name), content);
};
write('logo.svg', logoSvg);
write('logo-mono.svg', logoMonoSvg);
write('logo-mono-light.svg', logoMonoLightSvg);
write(
  'wordmark-lockup.svg',
  lockupSvg(COLORS.text, 'url(#rv-l)', `<defs>${gradient('rv-l')}</defs>`),
);
write('wordmark-lockup-mono.svg', lockupSvg('currentColor', 'currentColor'));
write('favicon.svg', favicon);
writeFileSync(join(brandDir, 'og-image.svg'), og);

const png = async (svg, size, out) => {
  await sharp(Buffer.from(svg)).resize(size, size).png({ compressionLevel: 9 }).toFile(out);
};
await png(appIcon(512, 0.2, 0), 192, join(brandDir, 'icon-192.png'));
await png(appIcon(512, 0.2, 0), 512, join(brandDir, 'icon-512.png'));
// Maskable: keep the mark inside the 80% safe zone with a full-bleed background.
await png(appIcon(512, 0.26, 0), 512, join(brandDir, 'icon-maskable-512.png'));
await png(appIcon(512, 0.2, 0), 180, join(brandDir, 'apple-touch-icon.png'));
await png(favicon, 32, join(brandDir, 'favicon-32.png'));
await sharp(Buffer.from(og)).png({ compressionLevel: 9 }).toFile(join(brandDir, 'og-image.png'));
await sharp(Buffer.from(lockupSvg(COLORS.text, 'url(#rv-l)', `<defs>${gradient('rv-l')}</defs>`)))
  .resize({ width: 1280 })
  .png()
  .toFile(join(brandDir, 'wordmark-lockup.png'));

for (const f of [
  'favicon.svg',
  'favicon-32.png',
  'apple-touch-icon.png',
  'og-image.png',
  'logo.svg',
])
  copyFileSync(join(brandDir, f), join(publicDir, f));
for (const f of ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png'])
  copyFileSync(join(brandDir, f), join(publicDir, 'icons', f));
console.log('Brand assets written to assets/branding and apps/web/public');
