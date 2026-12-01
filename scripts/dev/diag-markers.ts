import {
  BENCHMARK_CONDITIONS,
  detectMarkers,
  randomScene,
  renderScene,
  simulateCapture,
  randomQuad,
} from '@rivervanta/vision';
const cond = BENCHMARK_CONDITIONS.find((c) => c.id === 'angle')!;
for (let i = 0; i < 6; i++) {
  const seed = 9000 + i * 13 + cond.id.length * 101;
  const { scene } = randomScene(seed);
  const frame = simulateCapture(renderScene(scene), { ...cond.capture!, seed });
  const m = detectMarkers(frame);
  const q = randomQuad(1280, 720, 0.06, seed);
  const outside = q.filter((p) => p.x < 30 || p.y < 30 || p.x > 1250 || p.y > 690).length;
  console.log(
    i,
    'found',
    !!m.quad,
    'cands',
    m.candidates.length,
    'cornersNearEdge',
    outside,
    JSON.stringify(q.map((p) => [Math.round(p.x), Math.round(p.y)])),
  );
}
