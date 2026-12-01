/** Honest feature detection. Values are measured or reported by the browser, never assumed. */
export interface Capability {
  readonly id: string;
  readonly label: string;
  readonly available: boolean | null;
  readonly detail?: string;
  readonly required?: boolean;
}

const SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15,
  253, 98, 11,
]);

export async function detectCapabilities(): Promise<Capability[]> {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    gpu?: { requestAdapter: () => Promise<unknown> };
  };
  let webgpu: boolean | null = false;
  let webgpuDetail = 'navigator.gpu not exposed';
  if (nav.gpu) {
    try {
      const adapter = await nav.gpu.requestAdapter();
      webgpu = !!adapter;
      webgpuDetail = adapter
        ? 'Adapter available (not used for inference — see Diagnostics notes)'
        : 'No adapter returned';
    } catch (e) {
      webgpu = false;
      webgpuDetail = String(e);
    }
  }
  let simd: boolean;
  try {
    simd = typeof WebAssembly !== 'undefined' && WebAssembly.validate(SIMD_PROBE);
  } catch {
    simd = false;
  }
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
  const persisted = await navigator.storage?.persisted?.().catch(() => undefined);
  const vf =
    typeof HTMLVideoElement !== 'undefined' &&
    'requestVideoFrameCallback' in HTMLVideoElement.prototype;
  return [
    {
      id: 'secure',
      label: 'Secure context (HTTPS)',
      available: window.isSecureContext,
      required: true,
    },
    {
      id: 'camera',
      label: 'MediaDevices.getUserMedia',
      available: !!navigator.mediaDevices?.getUserMedia,
      required: true,
    },
    {
      id: 'worker',
      label: 'Web Workers',
      available: typeof Worker !== 'undefined',
      required: true,
    },
    { id: 'wasm', label: 'WebAssembly', available: typeof WebAssembly !== 'undefined' },
    { id: 'simd', label: 'WebAssembly SIMD', available: simd },
    {
      id: 'offscreen',
      label: 'OffscreenCanvas',
      available: typeof OffscreenCanvas !== 'undefined',
      detail: 'Fallback: main-thread canvas readback',
    },
    {
      id: 'bitmap',
      label: 'createImageBitmap',
      available: typeof createImageBitmap === 'function',
    },
    {
      id: 'rvfc',
      label: 'requestVideoFrameCallback',
      available: vf,
      detail: vf ? undefined : 'Fallback: requestAnimationFrame sampling',
    },
    { id: 'webgpu', label: 'WebGPU', available: webgpu, detail: webgpuDetail },
    { id: 'idb', label: 'IndexedDB', available: typeof indexedDB !== 'undefined', required: true },
    { id: 'cache', label: 'Cache Storage', available: typeof caches !== 'undefined' },
    { id: 'sw', label: 'Service Worker', available: 'serviceWorker' in navigator },
    {
      id: 'storage',
      label: 'Storage quota',
      available: estimate ? true : null,
      detail: estimate
        ? `${formatBytes(estimate.usage ?? 0)} used of ${formatBytes(estimate.quota ?? 0)}${persisted ? ' · persistent' : ''}`
        : 'Not reported',
    },
    {
      id: 'cores',
      label: 'Logical CPU cores',
      available: null,
      detail: String(navigator.hardwareConcurrency ?? 'unknown'),
    },
    {
      id: 'memory',
      label: 'Device memory (approx.)',
      available: null,
      detail: nav.deviceMemory ? `${nav.deviceMemory} GB` : 'Not reported by this browser',
    },
  ];
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${u[i]}`;
}
