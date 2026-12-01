import { CARD_RANKS, CARD_SUITS, parseCard, type BoundingBox } from '@rivervanta/shared';
import { cropForLearned, LEARNED_INPUT, type CardClassification, type CardClassifier, type RgbaImage } from '@rivervanta/vision';
import { MODEL_ASSETS, readCachedAsset, type ModelMeta } from '../lib/model-cache';

type Ort = typeof import('onnxruntime-web/wasm');

/**
 * Learned card classifier (small CNN trained on synthetic RiverVanta cards, see research/).
 * Runs with ONNX Runtime Web on the single-threaded WebAssembly backend.
 */
export class OnnxCardClassifier implements CardClassifier {
  readonly kind = 'onnx' as const;
  private constructor(
    private readonly ort: Ort,
    private readonly session: import('onnxruntime-web/wasm').InferenceSession,
    private readonly meta: ModelMeta,
    private readonly classIndex: { rank: number; suit: number }[],
  ) {}

  get version(): string {
    return `${this.meta.name}@${this.meta.version}`;
  }

  static async load(): Promise<OnnxCardClassifier> {
    const [model, runtime, metaBuf] = await Promise.all([
      readCachedAsset(MODEL_ASSETS.model),
      readCachedAsset(MODEL_ASSETS.runtime),
      readCachedAsset(MODEL_ASSETS.meta),
    ]);
    if (!model || !runtime || !metaBuf) throw new Error('Learned classifier is not downloaded. Download it in Settings › Models.');
    const meta = JSON.parse(new TextDecoder().decode(metaBuf)) as ModelMeta;
    const ort = await import('onnxruntime-web/wasm');
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmBinary = runtime;
    const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    const classIndex = meta.classes.map((code) => {
      const c = parseCard(code);
      return { rank: CARD_RANKS.indexOf(c.rank), suit: CARD_SUITS.indexOf(c.suit) };
    });
    return new OnnxCardClassifier(ort, session, meta, classIndex);
  }

  async classify(image: RgbaImage, boxes: readonly BoundingBox[]): Promise<CardClassification[]> {
    if (boxes.length === 0) return [];
    const { width: W, height: H } = LEARNED_INPUT;
    const { mean, std } = this.meta.input;
    const data = new Float32Array(boxes.length * 3 * H * W);
    boxes.forEach((box, n) => {
      const crop = cropForLearned(image, box);
      for (let c = 0; c < 3; c++) {
        const base = (n * 3 + c) * H * W;
        for (let i = 0; i < H * W; i++) data[base + i] = (crop.data[i * 4 + c]! / 255 - mean[c]!) / std[c]!;
      }
    });
    const input = new this.ort.Tensor('float32', data, [boxes.length, 3, H, W]);
    const out = await this.session.run({ [this.session.inputNames[0]!]: input });
    const logits = out[this.session.outputNames[0]!]!.data as Float32Array;
    const k = this.classIndex.length;
    return boxes.map((_, n) => {
      const row = logits.subarray(n * k, (n + 1) * k);
      const max = Math.max(...row);
      const exps = Array.from(row, (v) => Math.exp(v - max));
      const sum = exps.reduce((a, b) => a + b, 0);
      const probs = exps.map((e) => e / sum);
      const rankScores = new Array<number>(13).fill(0);
      const suitScores = new Array<number>(4).fill(0);
      let best = 0;
      probs.forEach((p, i) => {
        const ci = this.classIndex[i]!;
        rankScores[ci.rank]! += p;
        suitScores[ci.suit]! += p;
        if (p > probs[best]!) best = i;
      });
      const ci = this.classIndex[best]!;
      return {
        rank: CARD_RANKS[ci.rank]!,
        suit: CARD_SUITS[ci.suit]!,
        rankScores,
        suitScores,
        rankConfidence: Math.max(...rankScores),
        suitConfidence: Math.max(...suitScores),
        confidence: probs[best]!,
      };
    });
  }

  dispose(): void {
    void this.session.release();
  }
}
