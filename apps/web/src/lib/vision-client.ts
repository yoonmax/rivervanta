import type { ClassifierKind, Quad, RecognitionResult } from '@rivervanta/shared';
import { WorkerClient } from './rpc';
import type { ProcessRequest, ProcessResponse } from '../workers/vision.worker';

/**
 * Main-thread facade for the vision worker. Guarantees at most one in-flight frame
 * (frames arriving while busy are dropped and counted) so analysis never queues up.
 */
export class VisionClient {
  private client: WorkerClient | null = null;
  private busy = false;
  dropped = 0;
  processed = 0;

  private ensure(): WorkerClient {
    if (!this.client) {
      this.client = new WorkerClient(new Worker(new URL('../workers/vision.worker.ts', import.meta.url), { type: 'module', name: 'rivervanta-vision' }));
    }
    return this.client;
  }

  get isBusy(): boolean {
    return this.busy;
  }

  /** Returns null when the frame was dropped because a previous frame is still processing. */
  async process(
    source: ImageBitmap | ImageData,
    meta: { frameId: number; timestamp: number; mediaTime: number | null; source: RecognitionResult['source'] },
    opts: { maxSide: number; rectifiedScale: number; calibration: Quad | null; wantRectified?: boolean },
  ): Promise<ProcessResponse | null> {
    if (this.busy) {
      this.dropped++;
      if (source instanceof ImageBitmap) source.close();
      return null;
    }
    this.busy = true;
    try {
      const base = { ...meta, ...opts };
      let res: ProcessResponse;
      if (source instanceof ImageBitmap) {
        const req: ProcessRequest = { ...base, bitmap: source };
        res = await this.ensure().call<ProcessResponse>('process', req, [source]);
      } else {
        const buffer = source.data.buffer.slice(0) as ArrayBuffer;
        const req: ProcessRequest = { ...base, image: { width: source.width, height: source.height, buffer } };
        res = await this.ensure().call<ProcessResponse>('process', req, [buffer]);
      }
      this.processed++;
      return res;
    } finally {
      this.busy = false;
    }
  }

  setClassifier(kind: ClassifierKind): Promise<{ kind: ClassifierKind; version: string }> {
    return this.ensure().call('setClassifier', kind);
  }

  benchmark(framesPerCondition: number): Promise<import('@rivervanta/vision').RecognitionBenchmark> {
    return this.ensure().call('benchmark', { framesPerCondition });
  }

  dispose(): void {
    this.client?.terminate();
    this.client = null;
    this.busy = false;
  }
}

let shared: VisionClient | null = null;
/** Process-wide singleton so the template bank and any loaded model are reused. */
export function getVisionClient(): VisionClient {
  shared ??= new VisionClient();
  return shared;
}

/** Converts any drawable into the analysis input, preferring zero-copy ImageBitmap transfer. */
export async function grabFrame(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  maxSide: number,
): Promise<ImageBitmap | ImageData> {
  const w = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const h = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const tw = Math.max(1, Math.round(w * scale));
  const th = Math.max(1, Math.round(h * scale));
  if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas !== 'undefined') {
    try {
      return await createImageBitmap(source, { resizeWidth: tw, resizeHeight: th, resizeQuality: 'medium' });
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
