import type { ClassifierKind, Quad, RecognitionResult } from '@rivervanta/shared';
import { WorkerClient } from './rpc';
import { useRuntimeStats } from './runtime-stats';
import { useSettings } from './settings';
import type { ProcessRequest, ProcessResponse } from '../workers/vision.worker';

/**
 * Main-thread facade for the vision worker. Guarantees at most one in-flight frame
 * (frames arriving while busy are dropped and counted) so analysis never queues up.
 */
export class VisionClient {
  private client: WorkerClient | null = null;
  private busy = false;
  private idle: Promise<void> = Promise.resolve();
  dropped = 0;
  processed = 0;

  private ensure(): WorkerClient {
    if (!this.client) {
      this.client = new WorkerClient(
        new Worker(new URL('../workers/vision.worker.ts', import.meta.url), {
          type: 'module',
          name: 'rivervanta-vision',
        }),
      );
    }
    return this.client;
  }

  get isBusy(): boolean {
    return this.busy;
  }

  /** Returns null when the frame was dropped because a previous frame is still processing. */
  async process(
    source: ImageBitmap | ImageData,
    meta: {
      frameId: number;
      timestamp: number;
      mediaTime: number | null;
      source: RecognitionResult['source'];
    },
    opts: {
      maxSide: number;
      rectifiedScale: number;
      calibration: Quad | null;
      retrospective?: boolean;
      wantRectified?: boolean;
      /** Wait for the worker instead of dropping (offline analysis of recordings). */
      wait?: boolean;
    },
  ): Promise<ProcessResponse | null> {
    if (opts.wait) while (this.busy) await this.idle;
    if (this.busy) {
      this.dropped++;
      if (source instanceof ImageBitmap) source.close();
      return null;
    }
    this.busy = true;
    let release!: () => void;
    this.idle = new Promise<void>((r) => (release = r));
    try {
      const { wait: _wait, ...rest } = opts;
      const base = { ...meta, ...rest };
      let res: ProcessResponse;
      if (source instanceof ImageBitmap) {
        const req: ProcessRequest = { ...base, bitmap: source };
        res = await this.ensure().call<ProcessResponse>('process', req, [source]);
      } else {
        const buffer = source.data.buffer.slice(0) as ArrayBuffer;
        const req: ProcessRequest = {
          ...base,
          image: { width: source.width, height: source.height, buffer },
        };
        res = await this.ensure().call<ProcessResponse>('process', req, [buffer]);
      }
      this.processed++;
      return res;
    } finally {
      this.busy = false;
      release();
    }
  }

  setClassifier(kind: ClassifierKind): Promise<{ kind: ClassifierKind; version: string }> {
    return this.ensure().call('setClassifier', kind);
  }

  benchmark(
    framesPerCondition: number,
  ): Promise<import('@rivervanta/vision').RecognitionBenchmark> {
    return this.ensure().call('benchmark', { framesPerCondition });
  }

  dispose(): void {
    this.client?.terminate();
    this.client = null;
    this.busy = false;
  }
}

let shared: VisionClient | null = null;
/**
 * Process-wide singleton so the template bank and any loaded model are reused. A persisted
 * "learned CNN" preference is re-applied on creation; if the model is no longer cached the
 * preference falls back to the classical classifier instead of failing silently.
 */
export function getVisionClient(): VisionClient {
  if (!shared) {
    shared = new VisionClient();
    if (useSettings.getState().classifier === 'onnx') {
      const client = shared;
      void client
        .setClassifier('onnx')
        .then((r) =>
          useRuntimeStats.getState().update({
            classifier: r.kind,
            modelVersion: r.version,
            backend: 'ONNX Runtime Web (WASM)',
          }),
        )
        .catch(() => useSettings.getState().set({ classifier: 'template' }));
    }
  }
  return shared;
}

/** Converts any drawable into the analysis input, preferring zero-copy ImageBitmap transfer. */
export async function grabFrame(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  maxSide: number,
): Promise<ImageBitmap | ImageData> {
  // Intrinsic size: an <img>'s width/height are its *rendered* CSS size, which would
  // silently downscale imported images to the on-screen layout size.
  const w =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width;
  const h =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const tw = Math.max(1, Math.round(w * scale));
  const th = Math.max(1, Math.round(h * scale));
  if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas !== 'undefined') {
    try {
      return await createImageBitmap(source, {
        resizeWidth: tw,
        resizeHeight: th,
        resizeQuality: 'medium',
      });
    } catch {
      /* fall through to canvas path */
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = tw;
  canvas.height = th;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, tw, th);
  return ctx.getImageData(0, 0, tw, th);
}
