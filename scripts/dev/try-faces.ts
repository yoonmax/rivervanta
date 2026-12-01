import { readFileSync, readdirSync } from 'node:fs';
import sharp from 'sharp';
import { cardToCode } from '@rivervanta/shared';
import { TinyCnn, readFaceCards, type TinyModelJson } from '@rivervanta/vision';

const root = new URL('../../', import.meta.url).pathname;
const net = new TinyCnn(
  JSON.parse(
    readFileSync(root + 'apps/web/public/models/glyphnet-v1.json', 'utf8'),
  ) as TinyModelJson,
);
const which = process.argv[2] ?? 'img_0043';
const gt = JSON.parse(
  readFileSync(`${root}research/evaluation/ground_truth/${which}.json`, 'utf8'),
) as { frames: { t: number; board: string[]; hero: string[] }[] };
let tp = 0,
  fp = 0,
  tn = 0;
const tsum = { planes: 0, components: 0, regions: 0, classify: 0, total: 0 };
const missed: Record<string, number> = {};
const wrong: Record<string, number> = {};
for (const f of gt.frames) {
  const file = `${root}research/datasets/generated/gt_frames/${which}/${f.t.toFixed(1)}.png`;
  const { data, info } = await sharp(file)
    .resize({
      width: Number(process.env.MAXSIDE ?? 1600),
      height: Number(process.env.MAXSIDE ?? 1600),
      fit: 'inside',
      withoutEnlargement: true,
    })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const t0 = performance.now();
  const res = readFaceCards(
    {
      width: info.width,
      height: info.height,
      data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
    },
    net,
  );
  const ms = performance.now() - t0;
  for (const k of ['planes', 'components', 'regions', 'classify'] as const)
    tsum[k] += res.timings[k];
  tsum.total += ms;
  const truth = [...f.board, ...f.hero];
  const got = res.cards.map(
    (c) =>
      cardToCode(c.card) +
      '@' +
      c.confidence.toFixed(2) +
      (process.env.BOX
        ? `[${Math.round(c.box.x)},${Math.round(c.box.y)},${Math.round(c.box.width)}x${Math.round(c.box.height)} g${Math.round(c.glyphBox.height)}]`
        : ''),
  );
  const pool = [...truth];
  let hit = 0;
  for (const c of res.cards) {
    const i = pool.indexOf(cardToCode(c.card));
    if (i >= 0) {
      pool.splice(i, 1);
      hit++;
    } else {
      fp++;
      wrong[cardToCode(c.card)] = (wrong[cardToCode(c.card)] ?? 0) + 1;
    }
  }
  for (const m of pool) missed[m] = (missed[m] ?? 0) + 1;
  tp += hit;
  tn += truth.length;
  console.log(
    f.t.toFixed(1).padStart(6),
    `${hit}/${truth.length}`,
    'truth',
    truth.join(' '),
    '| got',
    got.join(' '),
    `| glyphs ${res.glyphCandidates} regions ${res.regions} ${ms.toFixed(0)}ms`,
  );
}
console.log(
  'mean ms',
  Object.fromEntries(Object.entries(tsum).map(([k, v]) => [k, +(v / gt.frames.length).toFixed(1)])),
);
console.log('missed', JSON.stringify(missed), 'wrong', JSON.stringify(wrong));
console.log(`recall ${tp}/${tn} = ${((tp / tn) * 100).toFixed(1)}%  false ${fp}`);
void readdirSync;
