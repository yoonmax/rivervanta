/** Compares inference backends for GlyphNet in Node (single thread): TinyCnn (TS) vs ONNX Runtime Web (WASM). */
import { readFileSync, writeFileSync } from 'node:fs';
import { TinyCnn, type TinyModelJson } from '@rivervanta/vision';
const root = new URL('../../../', import.meta.url).pathname;
const tiny = new TinyCnn(
  JSON.parse(
    readFileSync(root + 'apps/web/public/models/glyphnet-v1.json', 'utf8'),
  ) as TinyModelJson,
);
const x = new Float32Array(1024).map((_, i) => Math.sin(i * 0.37));
const time = async (fn: () => unknown | Promise<unknown>, n: number) => {
  for (let i = 0; i < 20; i++) await fn();
  const t = performance.now();
  for (let i = 0; i < n; i++) await fn();
  return (performance.now() - t) / n;
};
const tinyMs = await time(() => tiny.predict(x), 500);
const ort = await import('onnxruntime-web');
ort.env.wasm.numThreads = 1;
const t0 = performance.now();
const sess = await ort.InferenceSession.create(
  readFileSync(root + 'research/runs/glyphnet_v1/glyphnet-v1.onnx'),
  { executionProviders: ['wasm'] },
);
const loadMs = performance.now() - t0;
const one = new ort.Tensor('float32', x, [1, 1, 32, 32]);
const ortMs = await time(() => sess.run({ input: one }), 500);
const batch = new ort.Tensor(
  'float32',
  new Float32Array(1024 * 16).map((_, i) => Math.sin(i * 0.37)),
  [16, 1, 32, 32],
);
const ortBatchMs = (await time(() => sess.run({ input: batch }), 100)) / 16;
const tinyBatchMs = tinyMs;
const out = {
  tinyCnnMsPerGlyph: +tinyMs.toFixed(3),
  ortWasmMsPerGlyph: +ortMs.toFixed(3),
  ortWasmBatch16MsPerGlyph: +ortBatchMs.toFixed(3),
  ortSessionLoadMs: +loadMs.toFixed(1),
  tinyBatchMs: +tinyBatchMs.toFixed(3),
  node: process.version,
};
console.log(JSON.stringify(out));
writeFileSync(root + 'docs/benchmarks/backends.json', JSON.stringify(out, null, 1) + '\n');
