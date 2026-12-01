/**
 * Intentional, user-initiated caching of large model assets (ONNX model + WASM runtime).
 * The service worker never precaches these; they live in a dedicated Cache Storage bucket
 * that the user can inspect and delete in Settings.
 */
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';

export const MODEL_CACHE = 'rv-models-v1';

export const MODEL_ASSETS = {
  model: '/models/card-classifier-v1.onnx',
  meta: '/models/card-classifier-v1.json',
  runtime: ortWasmUrl,
} as const;

export interface ModelMeta {
  readonly name: string;
  readonly version: string;
  readonly classes: readonly string[];
  readonly input: {
    readonly width: number;
    readonly height: number;
    readonly mean: readonly number[];
    readonly std: readonly number[];
  };
  readonly training: Record<string, unknown>;
  readonly status: 'trained-synthetic' | 'untrained';
  readonly license: string;
}

export function cacheAvailable(): boolean {
  return typeof caches !== 'undefined';
}

export async function isModelCached(): Promise<boolean> {
  if (!cacheAvailable()) return false;
  const cache = await caches.open(MODEL_CACHE);
  const hits = await Promise.all(Object.values(MODEL_ASSETS).map((u) => cache.match(u)));
  return hits.every(Boolean);
}

export async function fetchModelMeta(): Promise<ModelMeta | null> {
  try {
    if (cacheAvailable()) {
      const hit = await (await caches.open(MODEL_CACHE)).match(MODEL_ASSETS.meta);
      if (hit) return (await hit.json()) as ModelMeta;
    }
    const res = await fetch(MODEL_ASSETS.meta, { cache: 'no-cache' });
    if (!res.ok) return null;
    return (await res.json()) as ModelMeta;
  } catch {
    return null;
  }
}

/** Remote sizes via HEAD (no download). */
export async function remoteSizes(): Promise<Record<keyof typeof MODEL_ASSETS, number | null>> {
  const entries = await Promise.all(
    Object.entries(MODEL_ASSETS).map(async ([k, url]) => {
      try {
        const res = await fetch(url, { method: 'HEAD', cache: 'no-cache' });
        const len = res.headers.get('content-length');
        return [k, res.ok && len ? Number(len) : null] as const;
      } catch {
        return [k, null] as const;
      }
    }),
  );
  return Object.fromEntries(entries) as Record<keyof typeof MODEL_ASSETS, number | null>;
}

export async function downloadModelAssets(
  onProgress?: (loaded: number, total: number | null) => void,
): Promise<void> {
  if (!cacheAvailable()) throw new Error('Cache Storage is not available in this browser.');
  const cache = await caches.open(MODEL_CACHE);
  let loaded = 0;
  const sizes = await remoteSizes();
  const total = Object.values(sizes).every((s) => s !== null)
    ? Object.values(sizes).reduce<number>((a, b) => a + (b ?? 0), 0)
    : null;
  for (const url of Object.values(MODEL_ASSETS)) {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok || !res.body) throw new Error(`Download failed for ${url} (${res.status})`);
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      onProgress?.(loaded, total);
    }
    const blob = new Blob(chunks as BlobPart[], {
      type: res.headers.get('content-type') ?? 'application/octet-stream',
    });
    await cache.put(
      url,
      new Response(blob, {
        headers: { 'content-type': blob.type, 'content-length': String(blob.size) },
      }),
    );
  }
}

export async function readCachedAsset(url: string): Promise<ArrayBuffer | null> {
  if (!cacheAvailable()) return null;
  const hit = await (await caches.open(MODEL_CACHE)).match(url);
  return hit ? hit.arrayBuffer() : null;
}

export async function removeModelAssets(): Promise<void> {
  if (cacheAvailable()) await caches.delete(MODEL_CACHE);
}

export async function cachedModelBytes(): Promise<number> {
  if (!cacheAvailable()) return 0;
  const cache = await caches.open(MODEL_CACHE);
  let total = 0;
  for (const url of Object.values(MODEL_ASSETS)) {
    const hit = await cache.match(url);
    if (hit)
      total +=
        Number(hit.headers.get('content-length') ?? 0) ||
        (await hit.clone().arrayBuffer()).byteLength;
  }
  return total;
}
