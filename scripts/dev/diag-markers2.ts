import sharp from 'sharp';
import {
  BENCHMARK_CONDITIONS,
  brightMask,
  connectedComponents,
  randomScene,
  renderScene,
  resize,
  simulateCapture,
} from '@rivervanta/vision';
const cond = BENCHMARK_CONDITIONS.find((c) => c.id === 'angle')!;
const i = Number(process.argv[2] ?? 2);
const seed = 9000 + i * 13 + cond.id.length * 101;
const frame = simulateCapture(renderScene(randomScene(seed).scene), { ...cond.capture!, seed });
const work = resize(frame, 640, 360);
const { mask, threshold } = brightMask(work);
console.log('thr', threshold);
for (const c of connectedComponents(mask, 640, 360, 30))
  if (c.box.x < 90 || c.box.x > 540)
    console.log(
      JSON.stringify(c.box),
      'fill',
      c.fill.toFixed(2),
      'aspect',
      (c.box.width / c.box.height).toFixed(2),
    );
await sharp(Buffer.from(frame.data.buffer), {
  raw: { width: frame.width, height: frame.height, channels: 4 },
})
  .png()
  .toFile(process.argv[3]!);
