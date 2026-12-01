import { readFileSync } from 'node:fs';
import { TinyCnn, type TinyModelJson } from '@rivervanta/vision';
const net = new TinyCnn(
  JSON.parse(
    readFileSync(new URL('../../apps/web/public/models/glyphnet-v1.json', import.meta.url), 'utf8'),
  ) as TinyModelJson,
);
const x = new Float32Array(1024).map((_, i) => Math.sin(i) * 0.8);
for (let i = 0; i < 50; i++) net.predict(x);
const n = 1000;
const t = performance.now();
let s = 0;
for (let i = 0; i < n; i++) s += net.predict(x)[3]!;
console.log(
  `TinyCnn GlyphNet: ${((performance.now() - t) / n).toFixed(3)} ms/inference (checksum ${s.toFixed(6)})`,
);
