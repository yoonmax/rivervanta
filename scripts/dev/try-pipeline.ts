import { parseCards } from '@rivervanta/shared';
import {
  buildScene,
  rasterize,
  simulateCapture,
  recognizeFrame,
  SCENE_WIDTH,
  SCENE_HEIGHT,
} from '@rivervanta/vision';

const [b0, b1, b2, b3, h0, h1, v0, v1] = parseCards('Ah 7c Td 2s Qs Jh 9c 9d');
const scene = buildScene({
  sessionCode: 517,
  board: [b0!, b1!, b2!, b3!, null],
  pot: 42.5,
  seats: [
    { seat: 0, status: 'active', stack: 187.25, cards: [h0!, h1!], isDealer: false },
    { seat: 1, status: 'folded', stack: 96, cards: 'none', isDealer: true },
    { seat: 2, status: 'active', stack: 210, cards: 'hidden', isDealer: false },
    { seat: 3, status: 'all-in', stack: 0, cards: [v0!, v1!], isDealer: false },
    { seat: 4, status: 'empty', stack: null, cards: 'none', isDealer: false },
    { seat: 5, status: 'active', stack: 55.5, cards: 'hidden', isDealer: false },
  ],
});
let t = performance.now();
const display = rasterize(scene, 1200, 675, 1200 / SCENE_WIDTH);
console.log('raster ms', (performance.now() - t).toFixed(1), SCENE_HEIGHT);
const variants: [string, Parameters<typeof simulateCapture>[1] | null][] = [
  ['direct', null],
  [
    'camera',
    {
      width: 1280,
      height: 720,
      perspective: 0.04,
      seed: 3,
      gain: 0.85,
      bias: 8,
      noise: 4,
      blur: 1,
    },
  ],
  [
    'harsh',
    {
      width: 960,
      height: 540,
      perspective: 0.06,
      seed: 9,
      gain: 0.7,
      noise: 8,
      blur: 1,
      glare: { x: 300, y: 200, radius: 140, strength: 0.5 },
    },
  ],
];
for (const [name, opts] of variants) {
  const frame = opts ? simulateCapture(display, opts) : display;
  t = performance.now();
  const res = await recognizeFrame(frame, { frameId: 1, timestamp: 0, source: 'synthetic' });
  console.log(
    `\n== ${name} (${(performance.now() - t).toFixed(1)} ms)`,
    res.status,
    res.screen.status,
    'code',
    res.screen.sessionCode,
    JSON.stringify(res.timings),
  );
  console.log('quality', JSON.stringify(res.quality));
  for (const c of res.cards)
    console.log(
      ' ',
      c.slot,
      c.card ? c.card.rank + c.card.suit : '??',
      c.status,
      c.confidence.score,
      JSON.stringify(c.confidence.components),
    );
  if (res.table) {
    console.log(
      ' pot',
      res.table.pot?.value,
      res.table.pot?.confidence.score,
      'street',
      res.table.street.value,
    );
    for (const p of res.table.players)
      console.log(
        '  seat',
        p.seat,
        p.status,
        'stack',
        p.stack?.value,
        p.stack?.confidence.score,
        p.holeCards
          .map((h) => h.status + (h.card ? ':' + h.card.rank + h.card.suit : ''))
          .join(','),
      );
  }
  for (const i of res.issues) console.log('  issue', i.code, i.message);
}
