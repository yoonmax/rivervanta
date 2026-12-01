<p align="center">
  <img src="assets/branding/logo.svg" width="88" alt="RiverVanta logo" />
</p>

<h1 align="center">rivervanta</h1>

<p align="center"><strong>A new dimension of poker intelligence.</strong></p>

<p align="center">
  Local-first computer vision and poker analysis, packaged as an installable web app.
</p>

<p align="center">
  <a href="https://rivervanta.vercel.app"><strong>Live demo</strong></a> ·
  <a href="docs/architecture.md">Architecture</a> ·
  <a href="docs/computer-vision.md">CV methodology</a> ·
  <a href="docs/benchmarks/RESULTS.md">Benchmarks</a>
</p>

<p align="center">
  <a href="https://github.com/yoonmax/rivervanta/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/yoonmax/rivervanta/actions/workflows/ci.yml/badge.svg" /></a>
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-567EF4" />
</p>

<p align="center">
  <img src="docs/screenshots/scanner-desktop.png" alt="Vision Scanner reading the controlled display through a camera" width="900" />
</p>

## Overview

RiverVanta is a research prototype built around a two-device idea:

- **Device A** shows a poker table: RiverVanta's own controlled simulator, or a recording.
- **Device B** runs RiverVanta and watches Device A through its rear camera. It finds the
  screen, corrects perspective, reads cards and numbers, tracks the hand over time, and
  analyses it with exact probability.

All processing happens on the device. Nothing is uploaded, and there are no accounts or
tracking. RiverVanta never touches another app's data or automates play. Live probability
output is shown **only** for the built-in controlled simulator; third-party footage is
supported for recognition research and retrospective review.

|                                                                                      |                                                                     |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| <img src="docs/screenshots/analyzer-desktop.png" alt="Recording Analyzer" />         | <img src="docs/screenshots/lab-desktop.png" alt="Simulation Lab" /> |
| **Recording Analyzer**: frame-by-frame recognition, corrections, hand reconstruction | **Simulation Lab**: exact equity, ranges, pot odds, EV comparison   |
| <img src="docs/screenshots/diagnostics-desktop.png" alt="Diagnostics" />             | <img src="docs/screenshots/display-mode.png" alt="Display mode" />  |
| **Diagnostics**: measured pipeline timings, capabilities, in-browser benchmark       | **Display mode**: the controlled scene for Device A                 |

<p align="center">
  <img src="docs/screenshots/home-mobile.png" alt="Home on mobile" width="230" />
  <img src="docs/screenshots/scanner-mobile.png" alt="Scanner on mobile" width="230" />
  <img src="docs/screenshots/lab-mobile.png" alt="Simulation Lab on mobile" width="230" />
</p>

All screenshots are real captures of the production build (Chromium; the scanner uses a
synthetic fake-camera feed).

## Features

**Fully implemented**

- **Vision Scanner**: rear-camera capture, camera selection, permission and error states,
  start/stop with track cleanup, alignment guide, live overlays with confidence, FPS,
  latency, dropped frames, tracking stability, and manual four-corner calibration.
- **Recognition pipeline** in a Web Worker: quality checks (blur, glare, exposure),
  fiducial screen detection, homography rectification, card detection, classical or learned
  classification, digit OCR, seat-status reading, validation and temporal voting.
- **Recording Analyzer**: drag-and-drop or file picker, images and videos, play/scrub,
  frame stepping, overlays, per-card alternatives and manual correction, whole-recording
  analysis, completed-hand reconstruction with an explicit missing-information list,
  retrospective equity, and JSON export.
- **Simulation Lab** (controlled, virtual chips): card and range selection (13×13 grid,
  notation, top-X%), exact enumeration or seeded Monte Carlo, multi-way equity, pot odds,
  EV comparison under stated assumptions, drawing probabilities, range-width sensitivity,
  a deterministic NLHE hand simulator with transparent heuristic opponents, and a full-screen
  display mode for the two-device demo.
- **Hand History** in IndexedDB with timelines, provenance, export/import and deletion.
- **Diagnostics**: real measurements only, plus a capability table, cache status and a
  synthetic benchmark that runs in the browser.
- **PWA**: manifest, icons (including maskable and Apple touch), splash, service worker with
  versioned precache, update prompt, offline shell, and install guidance for iOS and Android.

**Experimental**

- **Learned card classifier** (CardNet, 0.2 M parameters, ONNX Runtime Web on WASM). It is
  trained only on RiverVanta's synthetic card design and is an opt-in download (≈14.9 MB
  including the runtime).
- **Omaha (PLO4)**: evaluator and equity against random hands. No ranges or live use.
- **Tesseract.js OCR** in the Analyzer, for arbitrary numbers. It downloads language data on
  first use.

**Not yet implemented**: learned detection for third-party layouts, splitting
overlapping cards, bet-action recognition, WebGPU inference, and CFR/equilibrium modules.

## Technical architecture

```mermaid
flowchart LR
  A[Camera / file / demo] --> B[Acquire<br/>ImageBitmap → worker]
  subgraph Worker[Vision Web Worker]
    B --> C[Quality] --> D[Screen detect<br/>+ rectify] --> E[Card detect] --> F[Classify + OCR] --> G[Validate]
  end
  G --> H[Temporal tracker] --> I[Scene interpretation]
  I --> J[Overlays · JSON]
  I --> K[Hand reconstruction] --> L[(IndexedDB)]
  I -- controlled scene only --> M[Equity worker]
```

| Package                                      | Role                                                                                                                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`packages/shared`](packages/shared)         | Card model, typed observations (`CardObservation`, `TableObservation`, `RecognitionResult`, `CompletedHand`, …), confidence, seeded RNG, zod schemas |
| [`packages/poker`](packages/poker)           | Evaluator, exact/Monte Carlo equity, ranges, odds/EV, draws                                                                                          |
| [`packages/game-state`](packages/game-state) | Validation, temporal tracker, hand reconstruction, NLHE simulator                                                                                    |
| [`packages/vision`](packages/vision)         | Design spec, renderers, image ops, pipeline stages, classifiers, benchmark                                                                           |
| [`packages/ui`](packages/ui)                 | Design tokens, brand marks, accessible primitives                                                                                                    |
| [`apps/web`](apps/web)                       | The PWA                                                                                                                                              |
| [`research`](research)                       | Synthetic data, training, evaluation, ONNX export, PokerKit validation                                                                               |

See [docs/architecture.md](docs/architecture.md) for threading, provenance and data flow.

## Computer vision methodology

The controlled display carries four fiducial markers and a 16-bit checksummed signature
strip. Markers give a homography to a canonical 1600×900 frame. Cards are found as bright,
low-chroma regions with a 5:7 aspect, and are classified either by:

- **Classical**: normalized cross-correlation against glyph templates generated at runtime
  from the shared design spec, fused with white-balanced ink colour for suits; or
- **Learned**: a small CNN trained in `research/` on synthetic crops rendered from the
  _same_ spec, with group-aware train/val/test splits.

Every observation carries provenance (`observed`, `inferred`, `simulator`,
`user-corrected`). Unknown cards stay `null`, with alternatives attached separately and never
substituted. A temporal tracker votes per slot (window 7, support ≥ 3, accept 60%, switch
70%) and flags stale data. Full details are in [docs/computer-vision.md](docs/computer-vision.md);
the reference media analysis is in
[docs/reference-media-inventory.md](docs/reference-media-inventory.md).

## Benchmark results (measured)

Synthetic fixtures, 7 capture conditions × 6 frames × 8 labelled cards, measured with
`pnpm --filter @rivervanta/vision bench 6` (Node 26, Apple M4 Pro, single thread). These are
**not** phone measurements. Full tables are in [docs/benchmarks/RESULTS.md](docs/benchmarks/RESULTS.md).

| Classifier               | Card accuracy | Misreads | Unidentified | Screen found | Pot OCR exact | Latency mean / p95 |
| ------------------------ | ------------- | -------- | ------------ | ------------ | ------------- | ------------------ |
| Classical (template NCC) | 85.4%         | **0.0%** | 14.6%        | 92.9%        | 69.0%         | 42 / 47 ms         |
| Learned CNN (ONNX, WASM) | 89.4%         | **0.0%** | 10.6%        | 92.9%        | 69.0%         | 40 / 44 ms         |

- The two weak conditions are **strong perspective**, where markers were found in 3 of 6
  frames, and pot OCR under **blur and glare** (1 of 6). The CNN is clearly better than
  templates on blur, glare and low resolution.
- In-browser run (Chromium, Diagnostics › Benchmark, learned CNN, 3 frames per condition):
  92.3% card accuracy, 0% misreads, p50/p95 40/45 ms.
- **CardNet training** (CPU, 412 s, 19,852 training crops): 99.96% top-1 on the held-out
  synthetic test split (2,496 crops). On 830 crops cut by the _TypeScript_ pipeline from a
  different renderer it reached 99.52%. ONNX parity against PyTorch: max |Δlogit| 1.5e-5, 100%
  argmax agreement. Model metadata: [card-classifier-v1.json](apps/web/public/models/card-classifier-v1.json).
- **Equity engine**: exact heads-up preflop enumeration (1,712,304 boards) in 201 ms, which is
  about 17 M hand evaluations/s.
- **Third-party footage** (local only, not distributed): the recogniser does **not**
  generalize to proprietary card designs. It identified 0 (classical) and 1 (CNN, correct)
  of 20 hand-labelled cards, with no incorrect identities. See
  [docs/benchmarks/reference-generalization.md](docs/benchmarks/reference-generalization.md).

## Installation

Requirements: Node ≥ 22 and pnpm 12. Python 3.12–3.13 with [uv](https://docs.astral.sh/uv/)
is needed only for research.

```bash
git clone https://github.com/yoonmax/rivervanta.git
```

```bash
cd rivervanta && pnpm install
```

```bash
pnpm dev
```

Open <http://localhost:5173>. Camera access needs `localhost` or HTTPS. Production build:

```bash
pnpm build && pnpm preview
```

### Install on iPhone

1. Open the [live demo](https://rivervanta.vercel.app) in **Safari**.
2. Tap **Share**, then **Add to Home Screen**.
3. Launch RiverVanta from the Home Screen, then allow camera access when you start the scanner.

On Android, Chrome offers **Install app**. On desktop Chrome and Edge, use the install icon in
the address bar. After the first visit, the app shell, Simulation Lab, history and demo work
offline.

### Try the two-device demo

1. On a laptop, open **Simulation Lab › Two-device demo › Open Display mode**.
2. On a phone, open **Vision Scanner** and frame all four corner markers.
3. Once the signature is verified, live equity appears on the phone.

No second device? **Recording Analyzer › Load synthetic demo** runs the same pipeline on a
synthetic camera capture.

## Python research setup

```bash
cd research && uv sync --extra train
```

| Step                                    | Command (from `research/`)                                                     |
| --------------------------------------- | ------------------------------------------------------------------------------ |
| Generate synthetic crops                | `uv run python scripts/generate_dataset.py --groups 120 --variants 4 --seed 1` |
| Validate (balance, leakage, duplicates) | `uv run python scripts/validate_dataset.py`                                    |
| Train CardNet                           | `uv run python training/train.py --epochs 10`                                  |
| Export TS-pipeline crops (repo root)    | `pnpm --filter @rivervanta/vision export:crops 16`                             |
| Evaluate                                | `uv run python evaluation/evaluate.py`                                         |
| Export ONNX + parity, publish to web    | `uv run python export/export_onnx.py --publish`                                |
| ONNX latency                            | `uv run python evaluation/benchmark_onnx.py`                                   |
| PokerKit vectors                        | `uv run python scripts/make_pokerkit_vectors.py --with-preflop`                |
| Extract authorized local frames         | `uv run python scripts/extract_reference_frames.py`                            |

YOLO-family detectors were not adopted because the Ultralytics implementations are
AGPL-3.0, and the controlled scene does not need a learned detector. Albumentations is pinned
to the MIT-licensed 2.0.8 release.

## Testing

```bash
pnpm test
```

```bash
pnpm test:e2e
```

```bash
pnpm lint && pnpm typecheck && pnpm format:check
```

```bash
cd research && uv run pytest
```

Current results: **113** Vitest tests (unit, CV and integration), **32** Playwright tests
across the desktop and mobile projects, and **10** pytest tests all pass. One mobile-only
touch-target check is skipped in the desktop project.

Coverage includes:

- PokerKit parity on 3,000 seven-card hands (category and full ordering) and exact equities
  to 1e-12.
- Synthetic recognition under lighting, perspective, blur, noise and occlusion.
- Persistence in fake IndexedDB.
- Image and video import.
- Camera permission denial.
- Fake-camera recognition.
- Manifest checks, offline service-worker reload, and no precached models.

Browser emulation does **not** establish real-device camera quality or iPhone inference
performance. Those have not been measured yet.

## Known limitations

- Recognition targets the controlled RiverVanta display. On third-party footage it detects
  some bright-faced cards and declines to identify them, so no positions are inferred.
- Four-colour decks with coloured card faces, and overlapping or fanned cards, are not handled.
- Markers can be lost at steep angles (beyond about ±30° rotation, or strong keystone) or under
  heavy glare. Manual calibration is the fallback.
- Small numbers can lose their decimal point under blur.
- Betting actions are not recognized; only folds are inferred from status changes.
- EV comparisons use a one-street, fold-or-call model. They are a teaching aid, not GTO.
- Not yet measured on physical iPhones or Android phones.

## Responsible use

RiverVanta is for computer-vision research and poker education. It processes media locally,
requests only the camera, never interacts with poker platforms or real-money accounts, never
automates play, and restricts live analysis to its own controlled simulator. See
[docs/responsible-use.md](docs/responsible-use.md). Reference recordings belong in the
gitignored `reference-media/` folder and must not be redistributed.

## Roadmap

1. Real-device benchmarks on iPhone and Android (latency, thermal, memory over long sessions).
2. Permissively licensed learned detector for third-party layouts, trained with sequence-split
   labelled data.
3. Splitting overlapping cards, and four-colour/coloured-face support.
4. Bet-action and chip-movement recognition for fuller reconstructions.
5. WebGPU vs WASM comparison for larger models.
6. Omaha ranges and a validated PLO simulator.
7. Experimental CFR module for small abstracted games.

## License

[MIT](LICENSE). Third-party components keep their own licenses:

- React, Vite, Tailwind CSS, Radix UI, Motion, Zustand, Zod and ONNX Runtime Web: MIT.
- Dexie and Tesseract.js: Apache-2.0.
- Lucide: ISC.
- Geist fonts: SIL OFL 1.1. The logo wordmark is outlined from Geist.
- PokerKit: MIT. PyTorch: BSD-3-Clause. OpenCV: Apache-2.0. Albumentations 2.0.8: MIT.

The card design, logo, synthetic data and model weights are original to this project.
