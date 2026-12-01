/// <reference lib="webworker" />
import type { ClassifierKind, Quad, RecognitionResult } from '@rivervanta/shared';
import {
  TemplateCardClassifier,
  TinyCnn,
  type TinyModelJson,
  recognizeFrame,
  runRecognitionBenchmark,
  type CardClassifier,
  type RecognitionBenchmark,
  type RgbaImage,
} from '@rivervanta/vision';
import { serveRpc } from '../lib/rpc';
import { loadOnnxClassifier } from './onnx-classifier';

export interface ProcessRequest {
  readonly bitmap?: ImageBitmap;
  readonly image?: { width: number; height: number; buffer: ArrayBuffer };
  readonly maxSide: number;
  readonly frameId: number;
  readonly timestamp: number;
  readonly mediaTime: number | null;
  readonly source: RecognitionResult['source'];
  readonly rectifiedScale: number;
  /** Normalised [0,1] calibration quad. */
  readonly calibration: Quad | null;
  /** Run the retrospective third-party reader when no controlled display is found. */
  readonly retrospective?: boolean;
  readonly wantRectified?: boolean;
}

export interface ProcessResponse {
  readonly result: RecognitionResult;
  readonly transferMs: number;
  readonly rectified: { width: number; height: number; buffer: ArrayBuffer } | null;
}

let classifier: CardClassifier = new TemplateCardClassifier();
let glyphNet: Promise<TinyCnn | null> | null = null;

/** Lazily loads the precached glyph model; failures degrade to controlled-scene-only mode. */
function getGlyphNet(): Promise<TinyCnn | null> {
  glyphNet ??= fetch('/models/glyphnet-v1.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => (j ? new TinyCnn(j as TinyModelJson) : null))
    .catch(() => null);
  return glyphNet;
}
let canvas: OffscreenCanvas | null = null;

function toImage(req: ProcessRequest): RgbaImage {
  if (req.image)
    return {
      width: req.image.width,
      height: req.image.height,
      data: new Uint8ClampedArray(req.image.buffer),
    };
  const bmp = req.bitmap!;
  const scale = Math.min(1, req.maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  if (!canvas || canvas.width !== w || canvas.height !== h) canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const id = ctx.getImageData(0, 0, w, h);
  return { width: w, height: h, data: id.data };
}

serveRpc({
  async process(req: ProcessRequest): Promise<ProcessResponse> {
    const t0 = performance.now();
    const img = toImage(req);
    const transferMs = performance.now() - t0;
    const manualQuad = req.calibration
      ? (req.calibration.map((p) => ({
          x: p.x * img.width,
          y: p.y * img.height,
        })) as unknown as Quad)
      : null;
    const res = await recognizeFrame(
      img,
      {
        frameId: req.frameId,
        timestamp: req.timestamp,
        mediaTime: req.mediaTime,
        source: req.source,
      },
      {
        classifier,
        rectifiedScale: req.rectifiedScale,
        manualQuad,
        retrospective: req.retrospective ? await getGlyphNet() : null,
      },
    );
    const { debug, ...result } = res;
    let rectified: ProcessResponse['rectified'] = null;
    if (req.wantRectified && debug.rectified) {
      const copy = new Uint8ClampedArray(debug.rectified.data);
      rectified = {
        width: debug.rectified.width,
        height: debug.rectified.height,
        buffer: copy.buffer,
      };
    }
    const response: ProcessResponse = {
      result: {
        ...result,
        timings: { ...result.timings, acquire: Math.round(transferMs * 100) / 100 },
      },
      transferMs,
      rectified,
    };
    return response;
  },
  async setClassifier(kind: ClassifierKind): Promise<{ kind: ClassifierKind; version: string }> {
    if (kind === 'onnx') {
      const next = await loadOnnxClassifier();
      classifier.dispose?.();
      classifier = next;
    } else {
      classifier.dispose?.();
      classifier = new TemplateCardClassifier();
    }
    return { kind: classifier.kind, version: classifier.version };
  },
  async benchmark(req: { framesPerCondition: number }): Promise<RecognitionBenchmark> {
    return runRecognitionBenchmark({ classifier, framesPerCondition: req.framesPerCondition });
  },
  ping(): string {
    return 'pong';
  },
});
