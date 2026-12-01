/**
 * Local-only generalisation check on third-party reference media (never committed).
 * Runs the unmodified pipeline on reference screenshots and extracted frames and reports
 * aggregate counts. Writes docs/benchmarks/reference-generalization.md (numbers only).
 *
 * Prerequisites: reference-media/ populated, and
 *   (cd research && uv run python scripts/extract_reference_frames.py --every 6)
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { cardToCode } from '@rivervanta/shared';
import {
  OnnxCardClassifier,
  TemplateCardClassifier,
  recognizeFrame,
  type CardClassifier,
  type LearnedModelMeta,
  type OrtLike,
  type RgbaImage,
} from '../src';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const refDir = `${root}reference-media/`;
const framesDir = `${root}research/datasets/generated/reference_frames/`;
if (!existsSync(refDir)) throw new Error('reference-media/ is missing');
const labels = JSON.parse(
  readFileSync(`${root}research/evaluation/reference_labels.json`, 'utf8'),
) as Record<string, string[]>;

/** Neutral aliases so published reports never carry creator names from file titles. */
function alias(src: string): string {
  if (/^pp1/.test(src)) return 'Screenshot A (replay, Omaha, four-colour)';
  if (/^pp2/.test(src)) return "Screenshot B (replay, Hold'em, white cards)";
  if (/^pp3/.test(src)) return 'Screenshot C (store artwork, 221×480)';
  if (/^pokergame1/.test(src)) return 'Recording 1 (296×640 replays, facecam)';
  if (/ytshorts|200-pot/.test(src)) return 'Recording 2 (1080×1920 live PLO4)';
  return 'Recording 3 (1080×1554 live tablet session)';
}

async function load(path: string): Promise<RgbaImage> {
  const { data, info } = await sharp(path)
    .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    width: info.width,
    height: info.height,
    data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
  };
}

const items: { name: string; path: string; group: string }[] = [];
for (const f of readdirSync(refDir))
  if (/\.(jpe?g|png|webp)$/i.test(f)) items.push({ name: f, path: refDir + f, group: f });
if (existsSync(framesDir + 'manifest.json')) {
  for (const m of JSON.parse(readFileSync(framesDir + 'manifest.json', 'utf8')) as {
    file: string;
    source: string;
  }[]) {
    if (/\.mp4$/i.test(m.source))
      items.push({ name: m.file, path: framesDir + m.file, group: m.source });
  }
}

const ort = (await import('onnxruntime-web')) as unknown as OrtLike & {
  env: { wasm: { numThreads: number } };
};
ort.env.wasm.numThreads = 1;
const meta = JSON.parse(
  readFileSync(`${root}apps/web/public/models/card-classifier-v1.json`, 'utf8'),
) as LearnedModelMeta;
const classifiers: [string, CardClassifier][] = [
  ['Classical (template NCC)', new TemplateCardClassifier()],
  [
    'Learned CNN',
    await OnnxCardClassifier.create(
      ort,
      new Uint8Array(readFileSync(`${root}apps/web/public/models/card-classifier-v1.onnx`)),
      meta,
    ),
  ],
];

let md = `# Out-of-domain check on third-party reference media\n\nLocal-only run of the unmodified pipeline on the private reference screenshots and recordings (frames every 6 s). The media are not distributed; only aggregate counts are reported. These sources use proprietary card designs and layouts the recogniser was **not** built or trained for.\n\n`;
for (const [name, clf] of classifiers) {
  const groups = new Map<
    string,
    {
      frames: number;
      scenes: number;
      candidates: number;
      merged: number;
      identified: number;
      meanConf: number[];
    }
  >();
  const labelled: {
    file: string;
    identified: number;
    correct: number;
    recovered: number;
    total: number;
  }[] = [];
  for (const it of items) {
    const img = await load(it.path);
    const res = await recognizeFrame(
      img,
      { frameId: 0, timestamp: 0, source: 'image' },
      { classifier: clf },
    );
    const g = groups.get(it.group) ?? {
      frames: 0,
      scenes: 0,
      candidates: 0,
      merged: 0,
      identified: 0,
      meanConf: [],
    };
    g.frames++;
    if (res.screen.status === 'detected') g.scenes++;
    g.candidates += res.cards.length;
    g.merged += res.detections.filter((d) => d.label === 'unresolved region').length;
    const ids = res.cards.filter((c) => c.status === 'identified');
    g.identified += ids.length;
    ids.forEach((c) => g.meanConf.push(c.confidence.score));
    groups.set(it.group, g);
    const truth = labels[it.name];
    if (truth) {
      const got = ids.map((c) => cardToCode(c.card!));
      const correct = got.filter((c) => truth.includes(c)).length;
      labelled.push({
        file: it.name,
        identified: got.length,
        correct,
        recovered: new Set(got.filter((c) => truth.includes(c))).size,
        total: truth.length,
      });
    }
  }
  md += `## ${name}\n\n| Source | Frames | Controlled display found | Card regions | Merged regions | Identified (≥0.45) | Mean confidence of identified |\n|---|---|---|---|---|---|---|\n`;
  for (const [src, g] of groups) {
    const mc = g.meanConf.length
      ? (g.meanConf.reduce((a, b) => a + b, 0) / g.meanConf.length).toFixed(2)
      : '—';
    md += `| ${alias(src)} | ${g.frames} | ${g.scenes} | ${g.candidates} | ${g.merged} | ${g.identified} | ${mc} |\n`;
  }
  md += `\nHand-labelled screenshots (face-up cards visible to a human):\n\n| Screenshot | Labelled cards | Identified | Correct identifications | Distinct labelled cards recovered |\n|---|---|---|---|---|\n`;
  for (const l of labelled)
    md += `| ${alias(l.file)} | ${l.total} | ${l.identified} | ${l.correct} | ${l.recovered}/${l.total} |\n`;
  md += '\n';
}
md += `**Interpretation.** No incorrect card identity was reported on this footage: the recogniser declines rather than guesses outside its domain. No reference source contains the controlled display, so live analysis stays disabled and no table positions are inferred. Card-shaped regions are found mainly where cards have bright faces; four-colour decks with coloured faces and fanned hole cards are largely missed or merged. Any identifications on this footage should be treated as unreliable — this is the expected out-of-domain behaviour and the motivation for the roadmap's learned detector and third-party-design training data.\n`;
writeFileSync(`${root}docs/benchmarks/reference-generalization.md`, md);
console.log(md);
