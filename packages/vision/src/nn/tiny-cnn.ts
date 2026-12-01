/**
 * Minimal CNN inference engine for small models exported from research/ (BatchNorm folded
 * into convolutions). Pure TypeScript with preallocated buffers: no WebAssembly runtime
 * download, deterministic, and fast enough for ~50k-parameter models on phones.
 *
 * Supported layers: conv3x3 (stride 1, pad 1) + optional ReLU, maxpool2, global average
 * pool, linear.
 */

export type TinyLayer =
  | {
      readonly type: 'conv';
      readonly in: number;
      readonly out: number;
      readonly relu: boolean;
      readonly w: Float32Array;
      readonly b: Float32Array;
    }
  | { readonly type: 'maxpool' }
  | { readonly type: 'gap' }
  | {
      readonly type: 'linear';
      readonly in: number;
      readonly out: number;
      readonly w: Float32Array;
      readonly b: Float32Array;
    };

export interface TinyModelJson {
  readonly name: string;
  readonly version: string;
  readonly classes: readonly string[];
  readonly input: {
    readonly channels: number;
    readonly size: number;
    readonly mean: number;
    readonly std: number;
  };
  readonly layers: readonly (
    | { type: 'conv'; in: number; out: number; relu: boolean; w: string; b: string }
    | { type: 'maxpool' }
    | { type: 'gap' }
    | { type: 'linear'; in: number; out: number; w: string; b: string }
  )[];
  readonly training?: Record<string, unknown>;
}

function decodeF32(b64: string): Float32Array {
  const bin =
    typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

export class TinyCnn {
  readonly layers: TinyLayer[];
  private bufA: Float32Array;
  private bufB: Float32Array;

  constructor(readonly spec: TinyModelJson) {
    this.layers = spec.layers.map((l) =>
      l.type === 'conv' || l.type === 'linear' ? { ...l, w: decodeF32(l.w), b: decodeF32(l.b) } : l,
    ) as TinyLayer[];
    let maxSize = spec.input.channels * spec.input.size * spec.input.size;
    let c = spec.input.channels;
    let s = spec.input.size;
    for (const l of this.layers) {
      if (l.type === 'conv') c = l.out;
      else if (l.type === 'maxpool') s = Math.floor(s / 2);
      else if (l.type === 'gap') s = 1;
      else c = l.out;
      maxSize = Math.max(maxSize, c * s * s);
    }
    this.bufA = new Float32Array(maxSize);
    this.bufB = new Float32Array(maxSize);
  }

  get classes(): readonly string[] {
    return this.spec.classes;
  }

  /** Runs one input (C×S×S, already normalised) and returns softmax probabilities. */
  predict(input: Float32Array): Float32Array {
    let cur = this.bufA;
    let nxt = this.bufB;
    cur.set(input);
    let c = this.spec.input.channels;
    let s = this.spec.input.size;
    for (const l of this.layers) {
      if (l.type === 'conv') {
        conv3x3(cur, nxt, c, l.out, s, l.w, l.b, l.relu);
        c = l.out;
      } else if (l.type === 'maxpool') {
        const h = Math.floor(s / 2);
        for (let ch = 0; ch < c; ch++) {
          const ib = ch * s * s;
          const ob = ch * h * h;
          for (let y = 0; y < h; y++)
            for (let x = 0; x < h; x++) {
              const i = ib + 2 * y * s + 2 * x;
              nxt[ob + y * h + x] = Math.max(cur[i]!, cur[i + 1]!, cur[i + s]!, cur[i + s + 1]!);
            }
        }
        s = h;
      } else if (l.type === 'gap') {
        const n = s * s;
        for (let ch = 0; ch < c; ch++) {
          let acc = 0;
          for (let i = 0; i < n; i++) acc += cur[ch * n + i]!;
          nxt[ch] = acc / n;
        }
        s = 1;
      } else {
        for (let o = 0; o < l.out; o++) {
          let acc = l.b[o]!;
          const row = o * l.in;
          for (let i = 0; i < l.in; i++) acc += l.w[row + i]! * cur[i]!;
          nxt[o] = acc;
        }
        c = l.out;
      }
      const t = cur;
      cur = nxt;
      nxt = t;
    }
    const out = new Float32Array(c);
    let max = -Infinity;
    for (let i = 0; i < c; i++) max = Math.max(max, cur[i]!);
    let sum = 0;
    for (let i = 0; i < c; i++) {
      out[i] = Math.exp(cur[i]! - max);
      sum += out[i]!;
    }
    for (let i = 0; i < c; i++) out[i]! /= sum;
    return out;
  }
}

let padBuf = new Float32Array(0);

/**
 * 3×3 convolution, stride 1, zero padding 1. Weights laid out [out][in][3][3].
 * Input planes are copied once into a zero-padded buffer so the inner loop is branch-free.
 */
function conv3x3(
  input: Float32Array,
  output: Float32Array,
  cin: number,
  cout: number,
  s: number,
  w: Float32Array,
  b: Float32Array,
  relu: boolean,
): void {
  const n = s * s;
  const sp = s + 2;
  const np = sp * sp;
  if (padBuf.length < cin * np) padBuf = new Float32Array(cin * np);
  const P = padBuf;
  P.fill(0, 0, cin * np);
  for (let i = 0; i < cin; i++) {
    const ib = i * n;
    const pb = i * np + sp + 1;
    for (let y = 0; y < s; y++) P.set(input.subarray(ib + y * s, ib + y * s + s), pb + y * sp);
  }
  for (let o = 0; o < cout; o++) {
    const ob = o * n;
    output.fill(b[o]!, ob, ob + n);
    for (let i = 0; i < cin; i++) {
      const pb = i * np;
      const wb = (o * cin + i) * 9;
      const w0 = w[wb]!,
        w1 = w[wb + 1]!,
        w2 = w[wb + 2]!,
        w3 = w[wb + 3]!,
        w4 = w[wb + 4]!,
        w5 = w[wb + 5]!,
        w6 = w[wb + 6]!,
        w7 = w[wb + 7]!,
        w8 = w[wb + 8]!;
      for (let y = 0; y < s; y++) {
        let r0 = pb + y * sp;
        let r1 = r0 + sp;
        let r2 = r1 + sp;
        let q = ob + y * s;
        for (let x = 0; x < s; x++, r0++, r1++, r2++, q++) {
          output[q]! +=
            w0 * P[r0]! +
            w1 * P[r0 + 1]! +
            w2 * P[r0 + 2]! +
            w3 * P[r1]! +
            w4 * P[r1 + 1]! +
            w5 * P[r1 + 2]! +
            w6 * P[r2]! +
            w7 * P[r2 + 1]! +
            w8 * P[r2 + 2]!;
        }
      }
    }
    if (relu) for (let k = ob; k < ob + n; k++) if (output[k]! < 0) output[k] = 0;
  }
}
