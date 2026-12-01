import { CARD_RANKS, CARD_SUITS, parseCard, type BoundingBox } from '@rivervanta/shared';
import type { RgbaImage } from '../image/types';
import {
  cropForLearned,
  LEARNED_INPUT,
  type CardClassification,
  type CardClassifier,
} from './classify';

/** Minimal structural view of the onnxruntime(-web) API used here (no hard dependency). */
export interface OrtLike {
  Tensor: new (type: 'float32', data: Float32Array, dims: readonly number[]) => unknown;
  InferenceSession: {
    create(model: Uint8Array, options?: Record<string, unknown>): Promise<OrtSession>;
  };
}

export interface OrtSession {
  readonly inputNames: readonly string[];
  readonly outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, { data: unknown }>>;
  release?(): Promise<void>;
}

export interface LearnedModelMeta {
  readonly name: string;
  readonly version: string;
  readonly classes: readonly string[];
  readonly input: {
    readonly width: number;
    readonly height: number;
    readonly mean: readonly number[];
    readonly std: readonly number[];
  };
}

/**
 * Learned card classifier (CardNet, trained in research/ on synthetic RiverVanta cards).
 * Rank/suit scores are softmax marginals over the 52 classes.
 */
export class OnnxCardClassifier implements CardClassifier {
  readonly kind = 'onnx' as const;
  private readonly classIndex: { rank: number; suit: number }[];

  private constructor(
    private readonly ort: OrtLike,
    private readonly session: OrtSession,
    private readonly meta: LearnedModelMeta,
  ) {
    this.classIndex = meta.classes.map((code) => {
      const c = parseCard(code);
      return { rank: CARD_RANKS.indexOf(c.rank), suit: CARD_SUITS.indexOf(c.suit) };
    });
  }

  get version(): string {
    return `${this.meta.name}@${this.meta.version}`;
  }

  static async create(
    ort: OrtLike,
    model: Uint8Array,
    meta: LearnedModelMeta,
    options: Record<string, unknown> = { executionProviders: ['wasm'] },
  ): Promise<OnnxCardClassifier> {
    if (meta.input.width !== LEARNED_INPUT.width || meta.input.height !== LEARNED_INPUT.height) {
      throw new Error(
        `Model input ${meta.input.width}×${meta.input.height} does not match pipeline crops`,
      );
    }
    return new OnnxCardClassifier(ort, await ort.InferenceSession.create(model, options), meta);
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
        for (let i = 0; i < H * W; i++)
          data[base + i] = (crop.data[i * 4 + c]! / 255 - mean[c]!) / std[c]!;
      }
    });
    const input = new this.ort.Tensor('float32', data, [boxes.length, 3, H, W]);
    const out = await this.session.run({ [this.session.inputNames[0]!]: input });
    const logits = out[this.session.outputNames[0]!]!.data as Float32Array;
    const k = this.classIndex.length;
    return boxes.map((_, n) => {
      const row = logits.subarray(n * k, (n + 1) * k);
      let max = -Infinity;
      for (const v of row) if (v > max) max = v;
      const exps = Array.from(row, (v) => Math.exp(v - max));
      const sum = exps.reduce((a, b) => a + b, 0);
      const rankScores = new Array<number>(13).fill(0);
      const suitScores = new Array<number>(4).fill(0);
      let best = 0;
      exps.forEach((e, i) => {
        const p = e / sum;
        const ci = this.classIndex[i]!;
        rankScores[ci.rank]! += p;
        suitScores[ci.suit]! += p;
        if (e > exps[best]!) best = i;
      });
      const ci = this.classIndex[best]!;
      const pBest = exps[best]! / sum;
      return {
        rank: CARD_RANKS[ci.rank]!,
        suit: CARD_SUITS[ci.suit]!,
        rankScores,
        suitScores,
        rankConfidence: Math.max(...rankScores),
        suitConfidence: Math.max(...suitScores),
        confidence: pBest,
      };
    });
  }

  dispose(): void {
    void this.session.release?.();
  }
}
