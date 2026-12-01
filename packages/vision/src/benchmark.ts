import type { ClassifierKind } from '@rivervanta/shared';
import type { CardClassifier } from './pipeline/classify';
import { recognizeFrame } from './pipeline/pipeline';
import { simulateCapture, type CaptureOptions } from './synthetic/augment';
import { randomScene, renderScene } from './synthetic/fixtures';

/**
 * Recognition benchmark on original synthetic fixtures. Every number is measured on the
 * machine running it; nothing is estimated. The same code runs in the browser
 * (Diagnostics › Benchmark) and in Node (`pnpm bench:vision`).
 */

export interface BenchmarkCondition {
  readonly id: string;
  readonly label: string;
  readonly capture: Omit<CaptureOptions, 'seed'> | null;
}

export const BENCHMARK_CONDITIONS: readonly BenchmarkCondition[] = [
  { id: 'direct', label: 'Direct render', capture: null },
  {
    id: 'camera',
    label: 'Camera (mild perspective, noise)',
    capture: { width: 1280, height: 720, perspective: 0.03, noise: 3, gain: 0.92, bias: 5 },
  },
  {
    id: 'angle',
    label: 'Strong perspective',
    capture: { width: 1280, height: 720, perspective: 0.06, noise: 3 },
  },
  {
    id: 'dim',
    label: 'Dim lighting',
    capture: { width: 1280, height: 720, perspective: 0.03, gain: 0.55, noise: 4 },
  },
  {
    id: 'blur',
    label: 'Motion/focus blur',
    capture: { width: 1280, height: 720, perspective: 0.03, blur: 2, noise: 2 },
  },
  {
    id: 'glare',
    label: 'Glare',
    capture: {
      width: 1280,
      height: 720,
      perspective: 0.03,
      noise: 3,
      glare: { x: 760, y: 330, radius: 220, strength: 0.55 },
    },
  },
  {
    id: 'lowres',
    label: 'Low resolution (640×360)',
    capture: { width: 640, height: 360, perspective: 0.03, noise: 3 },
  },
  // Physical-camera conditions observed in real phone-to-phone footage.
  {
    id: 'roll',
    label: 'Camera roll (12°)',
    capture: { width: 1280, height: 720, perspective: 0.02, rotation: 12, margin: 0.17, noise: 3 },
  },
  {
    id: 'shake',
    label: 'Motion blur (8 px shake)',
    capture: { width: 1280, height: 720, perspective: 0.03, motionBlur: 8, noise: 3 },
  },
  {
    id: 'finger',
    label: 'Finger over a corner marker',
    capture: {
      width: 1280,
      height: 720,
      perspective: 0.02,
      noise: 3,
      occlusions: [{ x: 1100, y: 520, w: 180, h: 200, color: [120, 84, 70] }],
    },
  },
  {
    id: 'vignette',
    label: 'Uneven lighting (vignette)',
    capture: { width: 1280, height: 720, perspective: 0.03, vignette: 0.6, noise: 4 },
  },
];

export interface ConditionMetrics {
  readonly id: string;
  readonly label: string;
  readonly frames: number;
  readonly screenDetected: number;
  readonly signatureDecoded: number;
  readonly cardsTruth: number;
  readonly cardsCorrect: number;
  readonly cardsWrong: number;
  readonly cardsUnidentified: number;
  readonly cardsMissed: number;
  readonly potCorrect: number;
  readonly potRead: number;
  readonly latencies: readonly number[];
  readonly classifyMs: readonly number[];
}

export interface RecognitionBenchmark {
  readonly classifier: ClassifierKind;
  readonly classifierVersion: string;
  readonly framesPerCondition: number;
  readonly conditions: readonly ConditionMetrics[];
  readonly totals: {
    readonly frames: number;
    readonly screenDetectionRate: number;
    readonly cardAccuracy: number;
    readonly misreadRate: number;
    readonly unidentifiedRate: number;
    readonly potAccuracy: number;
    readonly latencyMeanMs: number;
    readonly latencyP50Ms: number;
    readonly latencyP95Ms: number;
  };
}

export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[idx]!;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export async function runRecognitionBenchmark(opts: {
  readonly classifier?: CardClassifier;
  readonly framesPerCondition?: number;
  readonly conditions?: readonly BenchmarkCondition[];
  readonly baseSeed?: number;
  readonly onProgress?: (done: number, total: number) => void;
}): Promise<RecognitionBenchmark> {
  const n = opts.framesPerCondition ?? 4;
  const conditions = opts.conditions ?? BENCHMARK_CONDITIONS;
  const total = n * conditions.length;
  let done = 0;
  const results: ConditionMetrics[] = [];
  for (const cond of conditions) {
    const m = {
      id: cond.id,
      label: cond.label,
      frames: 0,
      screenDetected: 0,
      signatureDecoded: 0,
      cardsTruth: 0,
      cardsCorrect: 0,
      cardsWrong: 0,
      cardsUnidentified: 0,
      cardsMissed: 0,
      potCorrect: 0,
      potRead: 0,
      latencies: [] as number[],
      classifyMs: [] as number[],
    };
    for (let i = 0; i < n; i++) {
      const seed = (opts.baseSeed ?? 9000) + i * 13 + cond.id.length * 101;
      const { scene, truth } = randomScene(seed, [5, 4, 3, 5][i % 4]);
      const display = renderScene(scene);
      const frame = cond.capture ? simulateCapture(display, { ...cond.capture, seed }) : display;
      const t0 = now();
      const res = await recognizeFrame(
        frame,
        { frameId: i, timestamp: 0, source: 'synthetic' },
        opts.classifier ? { classifier: opts.classifier } : {},
      );
      m.latencies.push(now() - t0);
      if (res.timings.classify !== undefined) m.classifyMs.push(res.timings.classify);
      m.frames++;
      if (res.screen.status === 'detected') m.screenDetected++;
      if (res.screen.controlledScene) m.signatureDecoded++;
      for (const [slot, card] of truth) {
        m.cardsTruth++;
        const o = res.cards.find((c) => c.slot === slot);
        if (!o) m.cardsMissed++;
        else if (!o.card) m.cardsUnidentified++;
        else if (o.card.rank === card.rank && o.card.suit === card.suit) m.cardsCorrect++;
        else m.cardsWrong++;
      }
      if (res.table?.pot?.value != null) {
        m.potRead++;
        if (Math.abs(res.table.pot.value - (scene.pot ?? NaN)) < 1e-9) m.potCorrect++;
      }
      opts.onProgress?.(++done, total);
    }
    results.push(m);
  }
  const all = results.flatMap((r) => r.latencies);
  const sum = (k: keyof ConditionMetrics): number =>
    results.reduce((a, r) => a + (r[k] as number), 0);
  const truthN = sum('cardsTruth');
  return {
    classifier: opts.classifier?.kind ?? 'template',
    classifierVersion: opts.classifier?.version ?? 'template-ncc-1',
    framesPerCondition: n,
    conditions: results,
    totals: {
      frames: sum('frames'),
      screenDetectionRate: sum('screenDetected') / Math.max(1, sum('frames')),
      cardAccuracy: sum('cardsCorrect') / Math.max(1, truthN),
      misreadRate: sum('cardsWrong') / Math.max(1, truthN),
      unidentifiedRate: (sum('cardsUnidentified') + sum('cardsMissed')) / Math.max(1, truthN),
      potAccuracy: sum('potCorrect') / Math.max(1, sum('frames')),
      latencyMeanMs: all.reduce((a, b) => a + b, 0) / Math.max(1, all.length),
      latencyP50Ms: percentile(all, 50),
      latencyP95Ms: percentile(all, 95),
    },
  };
}
