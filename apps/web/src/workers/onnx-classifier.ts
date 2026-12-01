import { OnnxCardClassifier, type LearnedModelMeta, type OrtLike } from '@rivervanta/vision';
import { MODEL_ASSETS, readCachedAsset } from '../lib/model-cache';

/** Loads the learned classifier from the user-initiated model cache (never from the network here). */
export async function loadOnnxClassifier(): Promise<OnnxCardClassifier> {
  const [model, runtime, metaBuf] = await Promise.all([
    readCachedAsset(MODEL_ASSETS.model),
    readCachedAsset(MODEL_ASSETS.runtime),
    readCachedAsset(MODEL_ASSETS.meta),
  ]);
  if (!model || !runtime || !metaBuf)
    throw new Error('Learned classifier is not downloaded. Download it in Settings › Models.');
  const meta = JSON.parse(new TextDecoder().decode(metaBuf)) as LearnedModelMeta;
  const ort = await import('onnxruntime-web/wasm');
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmBinary = runtime;
  return OnnxCardClassifier.create(ort as unknown as OrtLike, new Uint8Array(model), meta, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
}
