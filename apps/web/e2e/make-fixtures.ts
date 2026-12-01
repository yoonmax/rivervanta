/**
 * Generates original synthetic fixtures for end-to-end tests:
 *  - scene.png        controlled display render (image import)
 *  - scene.webm       3-frame VP9 video of a hand progressing (video import)
 *  - camera.y4m       raw video for Chromium's fake camera (camera pipeline)
 *  - plain.png        image without the controlled display (unsupported-scene path)
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { parseCards } from '@rivervanta/shared';
import {
  colouredTable,
  randomQuad,
  rasterize,
  renderScene,
  simulateCapture,
  type SceneState,
} from '@rivervanta/vision';

const dir = fileURLToPath(new URL('./fixtures/', import.meta.url));
mkdirSync(dir, { recursive: true });
const c = parseCards('Ah Kd 7c 2s 9h Qs Js');
const base: SceneState = {
  sessionCode: 517,
  board: [c[0]!, c[1]!, c[2]!, null, null],
  pot: 24,
  seats: [
    { seat: 0, status: 'active', stack: 188, cards: [c[5]!, c[6]!], isDealer: false },
    { seat: 2, status: 'active', stack: 176, cards: 'hidden', isDealer: true },
    { seat: 4, status: 'folded', stack: 198, cards: 'none', isDealer: false },
  ],
};
const save = (img: { width: number; height: number; data: Uint8ClampedArray }, name: string) =>
  sharp(Buffer.from(img.data.buffer), {
    raw: { width: img.width, height: img.height, channels: 4 },
  })
    .removeAlpha()
    .png()
    .toFile(dir + name);

const frames = [
  base,
  { ...base, board: [c[0]!, c[1]!, c[2]!, c[3]!, null], pot: 40 },
  { ...base, board: [c[0]!, c[1]!, c[2]!, c[3]!, c[4]!], pot: 64 },
];
await save(renderScene(base, 1280), 'scene.png');
await save(renderScene({ ...base, markers: false }, 960), 'plain.png');
await save(
  rasterize(colouredTable(parseCards('Qd 9c 2h 3s'), parseCards('Kd Jc')), 1080, 1500, 1),
  'coloured.png',
);
for (let i = 0; i < frames.length; i++) {
  const cam = simulateCapture(renderScene(frames[i]!, 1280), {
    width: 1280,
    height: 720,
    quad: randomQuad(1280, 720, 0.02, 3 + i, 0.06),
    noise: 2,
    seed: i + 1,
  });
  await save(cam, `frame-${i}.png`);
}
const ffmpeg = (args: string[]) =>
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' });
if (!existsSync(dir + 'scene.webm'))
  ffmpeg([
    '-framerate',
    '1',
    '-i',
    `${dir}frame-%d.png`,
    '-c:v',
    'libvpx-vp9',
    '-pix_fmt',
    'yuv420p',
    '-b:v',
    '600k',
    dir + 'scene.webm',
  ]);
if (!existsSync(dir + 'camera.y4m'))
  ffmpeg([
    '-loop',
    '1',
    '-i',
    `${dir}frame-0.png`,
    '-t',
    '2',
    '-r',
    '10',
    '-vf',
    'scale=960:540',
    '-pix_fmt',
    'yuv420p',
    dir + 'camera.y4m',
  ]);
console.log('e2e fixtures ready in', dir);
