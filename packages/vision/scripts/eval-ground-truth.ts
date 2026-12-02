/**
 * Scores recognition against the manually verified ground truth in
 * research/evaluation/ground_truth/*.json (labels only; the media are private and local).
 *
 * Metrics per source:
 *  - card recall: labelled cards (board + hero) whose identity was reported (multiset match);
 *  - card precision: reported identities that are in the frame's label set;
 *  - board exact: frames whose ordered board (slot board:i) exactly equals the label;
 *  - pot exact: frames whose pot equals the label (when labelled).
 *
 * Usage: pnpm --filter @rivervanta/vision exec tsx scripts/eval-ground-truth.ts [--label before|after] [--classifier template|onnx]
 * Writes docs/benchmarks/ground-truth-<label>.json.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { cardToCode } from '@rivervanta/shared';
import { TinyCnn, recognizeFrame, type RgbaImage, type TinyModelJson } from '../src';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const args = process.argv.slice(2);
const label =
  args[args.indexOf('--label') + 1] && args.includes('--label')
    ? args[args.indexOf('--label') + 1]!
    : 'current';
const gtDir = `${root}research/evaluation/ground_truth/`;
const useRetro = !args.includes('--no-retrospective');
const net = useRetro
  ? new TinyCnn(
      JSON.parse(
        readFileSync(`${root}apps/web/public/models/glyphnet-v1.json`, 'utf8'),
      ) as TinyModelJson,
    )
  : null;
const frameDir = `${root}research/datasets/generated/gt_frames/`;
const refDir = `${root}reference-media/`;

interface GtFrame {
  t: number;
  board: string[];
  boardFaceDown: number;
  hero: string[];
  /** Face-up opponent cards: reporting them is neither a hit nor an error. */
  others?: string[];
  pot: number | null;
}
interface GtDoc {
  source: string;
  matchNameSha256?: string;
  capture: string;
  frames: GtFrame[];
}

function resolveMedia(doc: GtDoc): string {
  const files = readdirSync(refDir);
  // Private media are matched by exact name or by the SHA-256 of their file name, so no
  // third-party titles need to appear in the repository.
  const f = files.find(
    (x) =>
      x === doc.source ||
      (doc.matchNameSha256 && createHash('sha256').update(x).digest('hex') === doc.matchNameSha256),
  );
  if (!f) throw new Error(`media for ${doc.source} not found in reference-media/`);
  return refDir + f;
}

async function frameAt(media: string, key: string, t: number): Promise<RgbaImage> {
  const dir = `${frameDir}${key}/`;
  mkdirSync(dir, { recursive: true });
  const file = `${dir}${t.toFixed(1)}.png`;
  if (!existsSync(file))
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-ss',
      String(t),
      '-i',
      media,
      '-frames:v',
      '1',
      '-update',
      '1',
      file,
    ]);
  const { data, info } = await sharp(file)
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    width: info.width,
    height: info.height,
    data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
  };
}

const report: Record<string, unknown> = { label, date: new Date().toISOString(), sources: {} };
for (const file of readdirSync(gtDir).filter((f) => f.endsWith('.json'))) {
  const doc = JSON.parse(readFileSync(gtDir + file, 'utf8')) as GtDoc;
  const media = resolveMedia(doc);
  const key = file.replace('.json', '');
  let truthN = 0;
  let recalled = 0;
  let reported = 0;
  let correct = 0;
  let boardExact = 0;
  let boardFrames = 0;
  let heroExact = 0;
  let heroFrames = 0;
  let potLabelled = 0;
  let potExact = 0;
  const latencies: number[] = [];
  const perFrame: unknown[] = [];
  for (const f of doc.frames) {
    const img = await frameAt(media, key, f.t);
    const t0 = performance.now();
    const res = await recognizeFrame(
      img,
      { frameId: Math.round(f.t * 10), timestamp: f.t * 1000, mediaTime: f.t, source: 'video' },
      { retrospective: net },
    );
    latencies.push(performance.now() - t0);
    const truth = [...f.board, ...f.hero];
    const got = res.cards
      .filter((c) => c.status === 'identified' && c.card)
      .map((c) => cardToCode(c.card!));
    const pool = [...truth];
    let hit = 0;
    const allowed = [...(f.others ?? [])];
    let neutral = 0;
    for (const g of got) {
      const i = pool.indexOf(g);
      if (i >= 0) {
        pool.splice(i, 1);
        hit++;
      } else {
        const j = allowed.indexOf(g);
        if (j >= 0) {
          allowed.splice(j, 1);
          neutral++;
        }
      }
    }
    truthN += truth.length;
    recalled += hit;
    reported += got.length - neutral;
    correct += hit;
    const board = res.table
      ? res.table.board
          .filter((b) => b.status === 'identified' && b.card)
          .map((b) => cardToCode(b.card!))
      : [];
    const boardOk = board.length === f.board.length && board.every((c, i) => c === f.board[i]);
    if (f.board.length > 0) {
      boardFrames++;
      if (boardOk) boardExact++;
    }
    const hero = res.table
      ? (res.table.players.find((p) => p.isHero)?.holeCards ?? [])
          .filter((h) => h.status === 'identified' && h.card)
          .map((h) => cardToCode(h.card!))
      : [];
    if (f.hero.length > 0) {
      heroFrames++;
      if (hero.length === f.hero.length && [...hero].sort().join() === [...f.hero].sort().join())
        heroExact++;
    }
    if (f.pot !== null) {
      potLabelled++;
      if (res.table?.pot?.value != null && Math.abs(res.table.pot.value - f.pot) < 1e-9) potExact++;
    }
    perFrame.push({ t: f.t, truth, got, board, status: res.status, boardOk });
  }
  const mean = latencies.reduce((a, b) => a + b, 0) / latencies.length;
  (report.sources as Record<string, unknown>)[key] = {
    source: doc.source,
    capture: doc.capture,
    frames: doc.frames.length,
    labelledCards: truthN,
    cardRecall: recalled / truthN,
    cardPrecision: reported ? correct / reported : null,
    reported,
    boardExact: boardFrames ? boardExact / boardFrames : null,
    boardFrames,
    heroExact: heroFrames ? heroExact / heroFrames : null,
    heroFrames,
    potExact: potLabelled ? potExact / potLabelled : null,
    meanLatencyMs: mean,
    perFrame,
  };
  console.log(
    `${key}: recall ${((recalled / truthN) * 100).toFixed(1)}% (${recalled}/${truthN}), precision ${reported ? ((correct / reported) * 100).toFixed(1) + '%' : 'n/a'} (${reported} reported), board exact ${boardExact}/${boardFrames}, hero exact ${heroExact}/${heroFrames}, pot ${potExact}/${potLabelled}, ${mean.toFixed(0)} ms/frame`,
  );
}
mkdirSync(`${root}docs/benchmarks`, { recursive: true });
writeFileSync(
  `${root}docs/benchmarks/ground-truth-${label}.json`,
  JSON.stringify(report, null, 1) + '\n',
);
