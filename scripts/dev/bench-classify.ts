import { classifyCardTemplate, randomScene, recognizeFrame, renderScene } from '@rivervanta/vision';
const frames = [1, 2, 3, 4].map((s) => renderScene(randomScene(400 + s).scene));
// Warm up + collect boxes via the full pipeline.
const boxes: {
  img: (typeof frames)[number];
  box: { x: number; y: number; width: number; height: number };
}[] = [];
for (const f of frames) {
  const r = await recognizeFrame(f, { frameId: 0, timestamp: 0, source: 'synthetic' });
  for (const c of r.cards) if (c.box) boxes.push({ img: r.debug.rectified!, box: c.box });
}
const rects = await Promise.all(
  frames.map((f) => recognizeFrame(f, { frameId: 0, timestamp: 0, source: 'synthetic' })),
);
const crops = rects.flatMap((r) => r.cards.map(() => r.debug.rectified!));
void crops;
// Time classification on rectified-scene boxes (pipeline's own candidate boxes).
const { detectCardCandidates } = await import('@rivervanta/vision');
const jobs = rects.flatMap((r) =>
  detectCardCandidates(r.debug.rectified!)
    .filter((c) => c.kind === 'card')
    .map((c) => ({ img: r.debug.rectified!, box: c.box })),
);
let sig = 0;
const t0 = performance.now();
const reps = 5;
for (let k = 0; k < reps; k++)
  for (const j of jobs) sig += classifyCardTemplate(j.img, j.box).confidence;
const ms = (performance.now() - t0) / (reps * jobs.length);
console.log(
  `template classify: ${ms.toFixed(2)} ms/card over ${jobs.length * reps} cards (checksum ${sig.toFixed(4)})`,
);
