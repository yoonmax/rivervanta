import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { TinyCnn, readFaceCards, type TinyModelJson } from '@rivervanta/vision';
const root = new URL('../../', import.meta.url).pathname;
const net = new TinyCnn(
  JSON.parse(
    readFileSync(root + 'apps/web/public/models/glyphnet-v1.json', 'utf8'),
  ) as TinyModelJson,
);
const [which, t, x0, y0, x1, y1] = process.argv.slice(2);
const { data, info } = await sharp(`${root}research/datasets/generated/gt_frames/${which}/${t}.png`)
  .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
readFaceCards(
  {
    width: info.width,
    height: info.height,
    data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
  },
  net,
  {
    trace: (e) => {
      if (e.box.x >= +x0! && e.box.y >= +y0! && e.box.x <= +x1! && e.box.y <= +y1!)
        console.log(e.reason, JSON.stringify(e.box), JSON.stringify(e.detail));
    },
  },
);
