/**
 * Exports card crops exactly as the TypeScript pipeline feeds them to a learned classifier
 * (software-rendered scenes → simulated camera → marker rectification → component detection
 * → 48×64 crop). Used by research/evaluation/evaluate.py for cross-renderer evaluation.
 *
 * Usage: pnpm --filter @rivervanta/vision export:crops [framesPerCondition]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  BENCHMARK_CONDITIONS,
  cropForLearned,
  detectCardCandidates,
  randomScene,
  recognizeFrame,
  renderScene,
  simulateCapture,
  type CardClassification,
  type CardClassifier,
} from '../src';

const out = fileURLToPath(
  new URL('../../../research/datasets/generated/ts_crops/', import.meta.url),
);
mkdirSync(out, { recursive: true });
const perCondition = Number(process.argv[2] ?? 12);

// Pass-through classifier: we only need detection + slot association here.
const passthrough: CardClassifier = {
  kind: 'template',
  version: 'none',
  async classify(_img, boxes) {
    return boxes.map(
      () =>
        ({
          rank: 'A',
          suit: 's',
          rankScores: Array(13).fill(0),
          suitScores: Array(4).fill(0),
          rankConfidence: 0,
          suitConfidence: 0,
          confidence: 1,
        }) as CardClassification,
    );
  },
};

const labels: { file: string; card: string; condition: string; slot: string }[] = [];
let n = 0;
for (const cond of BENCHMARK_CONDITIONS) {
  for (let i = 0; i < perCondition; i++) {
    const seed = 50_000 + i * 31 + cond.id.length * 7;
    const { scene, truth } = randomScene(seed, [5, 4, 3][i % 3]);
    const display = renderScene(scene);
    const frame = cond.capture ? simulateCapture(display, { ...cond.capture, seed }) : display;
    const res = await recognizeFrame(
      frame,
      { frameId: i, timestamp: 0, source: 'synthetic' },
      { classifier: passthrough },
    );
    const rect = res.debug.rectified;
    if (!rect) continue;
    // The pipeline classifies candidates in detection order, so res.cards[k] ↔ cands[k].
    const cands = detectCardCandidates(rect).filter((c) => c.kind === 'card');
    for (let k = 0; k < res.cards.length; k++) {
      const o = res.cards[k]!;
      const card = truth.get(o.slot);
      const cand = cands[k];
      if (!card || !cand) continue;
      const crop = cropForLearned(rect, cand.box);
      const file = `${cond.id}-${String(n++).padStart(5, '0')}.png`;
      await sharp(Buffer.from(crop.data.buffer), {
        raw: { width: crop.width, height: crop.height, channels: 4 },
      })
        .removeAlpha()
        .png()
        .toFile(join(out, file));
      labels.push({ file, card: `${card.rank}${card.suit}`, condition: cond.id, slot: o.slot });
    }
  }
}
writeFileSync(join(out, 'labels.json'), JSON.stringify(labels, null, 1));
console.log(`exported ${labels.length} crops to ${out}`);
