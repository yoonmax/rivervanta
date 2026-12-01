import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { statSync } from 'node:fs';
import { createRequire } from 'node:module';
import pkg from './package.json' with { type: 'json' };

const ortWasmBytes = statSync(
  createRequire(import.meta.url).resolve('onnxruntime-web/ort-wasm-simd-threaded.wasm'),
).size;

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    __ORT_WASM_BYTES__: JSON.stringify(ortWasmBytes),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: [
        'favicon.svg',
        'favicon-32.png',
        'apple-touch-icon.png',
        'logo.svg',
        'og-image.png',
      ],
      manifest: {
        id: '/',
        name: 'RiverVanta',
        short_name: 'RiverVanta',
        description: 'Local-first computer vision and poker analysis research platform.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        display_override: ['standalone', 'minimal-ui'],
        orientation: 'any',
        background_color: '#090C12',
        theme_color: '#090C12',
        categories: ['education', 'utilities'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        shortcuts: [
          {
            name: 'Vision Scanner',
            url: '/scanner',
            icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
          },
          {
            name: 'Simulation Lab',
            url: '/lab',
            icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }],
          },
        ],
      },
      workbox: {
        // The 260 KB glyph model is precached (needed offline for retrospective analysis);
        // the larger ONNX model and WebAssembly runtime stay opt-in downloads.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}', 'models/glyphnet-*.json'],
        globIgnores: ['**/*.wasm', 'models/*.onnx', 'models/card-classifier-*.json'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        clientsClaim: false,
        skipWaiting: false,
      },
    }),
  ],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  server: { port: 5173 },
  preview: { port: 4173 },
});
