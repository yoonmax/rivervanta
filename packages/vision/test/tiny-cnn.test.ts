import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TinyCnn, type TinyModelJson } from '../src/nn/tiny-cnn';

const model = JSON.parse(
  readFileSync(
    new URL('../../../apps/web/public/models/glyphnet-v1.json', import.meta.url),
    'utf8',
  ),
) as TinyModelJson;
const parity = JSON.parse(
  readFileSync(new URL('./fixtures/glyphnet-parity.json', import.meta.url), 'utf8'),
) as { inputs: string[]; probs: number[][] };

describe('TinyCnn engine parity with PyTorch (GlyphNet)', () => {
  const net = new TinyCnn(model);
  it('reproduces PyTorch softmax outputs on exported test crops', () => {
    let maxDiff = 0;
    parity.inputs.forEach((b64, i) => {
      const bytes = Buffer.from(b64, 'base64');
      const input = new Float32Array(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      );
      const out = net.predict(input);
      out.forEach((v, j) => (maxDiff = Math.max(maxDiff, Math.abs(v - parity.probs[i]![j]!))));
      expect(out.indexOf(Math.max(...out))).toBe(
        parity.probs[i]!.indexOf(Math.max(...parity.probs[i]!)),
      );
    });
    expect(maxDiff).toBeLessThan(1e-4);
  });
  it('declares 18 classes and a 1×32×32 input', () => {
    expect(net.classes).toHaveLength(18);
    expect(model.input).toMatchObject({ channels: 1, size: 32 });
  });
});
