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

- **Vision Scanner**
  - Rear-camera capture with camera selection, permission and error states, and start/stop with track cleanup (also on backgrounding).
  - Alignment guide and live overlays with confidence.
  - Live FPS, latency, dropped-frame and tracking metrics.
  - Manual four-corner calibration.
  - Memory-bounded observation log for long sessions.
- **Controlled-scene recognition** (Web Worker):
  - Quality checks (blur, glare, exposure).
  - Fiducial screen detection, **verified by the checksummed display signature**, with three-marker completion when a finger or glare hides one corner.
  - Homography rectification, then card detection, classical or learned classification, digit OCR, seat status, validation and temporal voting.
- **Retrospective reader for third-party card designs** (new):
  - Reads coloured-face (four-colour) cards from other apps' screen recordings and from **physical camera footage of a phone**.
  - Infers board and hero positions, marked `inferred`.
  - Live analysis stays disabled for these.
- **Recording Analyzer**
  - Images and videos (drag-and-drop or file picker), play/scrub and frame stepping.
  - Overlays, alternatives and manual corrections.
  - Whole-recording analysis and hand reconstruction with an explicit missing-information list.
  - Retrospective equity and JSON export.
- **Simulation Lab** (controlled, virtual chips)
  - Exact and seeded Monte Carlo equity, with ranges (13×13 grid, notation, top-X%).
  - Pot odds and drawing probabilities.
  - **Decision comparison under a size-dependent indifference fold model**, with equity against each size's continuing range.
  - Range-width sensitivity.
  - A deterministic NLHE hand simulator.
  - A full-screen display mode for the two-device demo.
- **Hand History** (IndexedDB): timelines, provenance, export/import and deletion.
- **Diagnostics**: real measurements only, a capability table, cache status, and an in-browser benchmark over 11 capture conditions.
- **PWA**
  - Manifest, maskable and Apple icons, and a splash screen.
  - Versioned service-worker precache, including the 260 KB glyph model for offline retrospective analysis.
  - Update prompt and install guidance.

**Experimental**

- **River equilibrium solver** (CFR+). It approximates an equilibrium of a simplified river game: one bet size, call or fold, no raises, range against range with card removal. Exploitability is measured and shown, so convergence is explicit, but this is not a full-game solution.
- **Learned card classifier** (CardNet, 0.20 M parameters, ONNX Runtime Web on WASM). It is an opt-in ≈14.9 MB download.
- **GlyphNet** (48.7 k parameters), which reads third-party ranks and pips. It runs on a dependency-free TypeScript CNN engine.
- **Omaha (PLO4)**: evaluator and equity against random hands.
- **Tesseract.js OCR** in the Analyzer.

**Not yet implemented**

- Reading pot and stack numbers from third-party layouts.
- White-face third-party decks (the classical white-face path still uses RiverVanta's own glyph design).
- Splitting overlapping cards when they are the same colour and their rank glyphs overlap.
- Bet-action recognition.
- WebGPU inference.
- Multi-street or multi-size solving.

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

**Controlled scene.** The display carries four fiducial markers and a 16-bit checksummed signature strip.

- Marker candidates are scored by ring shape and local contrast.
- Every geometric hypothesis is ranked: either four observed markers, or three plus a parallelogram-completed corner.
- The first hypothesis whose signature decodes through its homography is accepted, using 16 point samples with no image warp.

Cards are then found as bright, low-chroma 5:7 regions in the rectified frame. They are classified by:

- **template NCC**, which is allocation-free (window statistics come from summed-area tables); or
- **CardNet**, trained on the same original design.

**Third-party designs** (retrospective mode):

1. Find light glyph components: neutral white glyphs first, then tinted ones (cream or peach, as themes and night-shift displays render them) where no white glyph exists.
2. Sample the face colour from the card interior and map it by **hue sector**, not tuned RGB ratios, so other shades of the four-colour convention (slate-lavender diamonds, lime clubs) work.
3. Region-grow the face, with a local scanline fallback when a face is too close to the felt colour or has a lighting gradient.
4. Accept a card only if the face contains a **pip whose shape agrees with the face colour**. A saturated face outside the four sectors needs one confident pip to set the suit.
5. Read the rank with GlyphNet, on the min-RGB plane for saturated faces and on luma for pale ones. A "10" is handled structurally as the only two-glyph rank. A card is reported at most once per frame.
6. Group board rows by rank-glyph alignment, assigning slots by measured pitch, so a missed card leaves an explicit gap instead of shifting the rest.

GlyphNet was trained on synthetic glyphs rendered from 20 OFL/Apache font families. It runs on a small TypeScript CNN engine verified against PyTorch (max |Δp| < 1e-4).

Throughout, unknown cards stay `null`, and every observation carries provenance. Details are in [docs/computer-vision.md](docs/computer-vision.md) and [docs/reference-media-inventory.md](docs/reference-media-inventory.md).

## Benchmark results (measured)

All numbers below were measured in this repository. "Before" is the previously published version.

### Real footage against manually verified ground truth

The labels were read by eye from full-resolution frames. Only the labels are committed, in
[research/evaluation/ground_truth](research/evaluation/ground_truth); the media are private. Thresholds were tuned on
the first two sets; the held-out set was labelled afterwards and evaluated untouched. The fourth set
(`IMG_0058`) is a different colour theme of the same app; it was used to generalise the colour logic, so it is
not a held-out measurement.
Reproduce with `pnpm --filter @rivervanta/vision exec tsx scripts/eval-ground-truth.ts --label after`.

| Source                                                       | Frames / cards | Card recall (before → after) | Precision                  | Exact board | Exact hero |
| ------------------------------------------------------------ | -------------- | ---------------------------- | -------------------------- | ----------- | ---------- |
| Physical camera filming a phone (`IMG_0043`)                 | 31 / 132       | 91.7% → **92.4%**            | **99.2%** (1 wrong of 123) | 14 / 20     | 24 / 25    |
| Physical camera, **pastel theme**, warm display (`IMG_0058`) | 22 / 81        | **0% → 72.8%**               | **98.3%** (1 wrong of 60)  | 4 / 10      | 6 / 21     |
| Screen recording, same card style                            | 17 / 67        | 89.6% → 89.6%                | **100%**                   | 9 / 12      | 8 / 12     |
| Screen recording, **held-out** frames                        | 16 / 57        | 86.0% → 86.0%                | **100%**                   | 6 / 8       | 8 / 14     |

"Before" is the reader before the theme-independent colour logic (the first published version read 0% on all four).
At the Scanner's own frame sizes the `IMG_0058` recall is 76.5% at both 1280 px (Balanced, 109 ms/frame on an M4) and
960 px (Battery saver, 61 ms). The weak spots there are tilted lavender hero cards with peach glyphs and cards under the
bet slider. Retraining GlyphNet with tinted-ink and pale-face renders was tried and reverted: it gained one card on
`IMG_0058` and lost one on the held-out set.

Two caveats apply to these numbers:

- Pot and stack figures are not yet read from third-party layouts.
- The held-out frames come from different moments of the same session, and some hands overlap with the tuning set.

### Controlled synthetic scenes

There are 11 capture conditions: the original 7, plus camera roll, 8 px shake, a finger over a marker, and vignette. Each has 6 frames with 8 labelled cards (`pnpm --filter @rivervanta/vision bench 6`).

| Classifier               | Screen found (before → after) | Card accuracy (before → after) | Misreads        | Mean / p95 latency  |
| ------------------------ | ----------------------------- | ------------------------------ | --------------- | ------------------- |
| Classical (template NCC) | 92.9% → **100%**              | 85.4% → **88.4%**              | 0.0%            | 42 → **27** / 32 ms |
| Learned CNN (ONNX, WASM) | 92.9% → **100%**              | 89.4% → **94.0%**              | 0.2% (1 of 550) | 40 → 39 / 43 ms     |

The "after" figures include the 4 harder new conditions. On the original 7 conditions alone the classical classifier reaches 92.3% and the CNN 96.3%. Still weak: 8 px motion blur (22/50 classical, 37/50 CNN), glare, and pot OCR under blur. Full tables are in [docs/benchmarks/RESULTS.md](docs/benchmarks/RESULTS.md).

### Performance

| Measurement                                                   | Result                                                                                                                                                   |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Template classification per card                              | 2.39 → **0.66 ms** (identical outputs)                                                                                                                   |
| Retrospective reader per camera frame (1600 px, M4)           | 105 → **63 ms**                                                                                                                                          |
| GlyphNet per glyph: TypeScript engine vs ONNX Runtime WASM    | 1.45 ms vs 0.26 ms (ORT needs a 14.9 MB runtime plus 111 ms session load); the TypeScript engine is kept as the default so offline use needs no download |
| Scanner soak, 10 min, fake camera, 4× CPU throttle (Chromium) | post-GC heap 4.59 → 5.23 MB and flat (previously grew ≈ 1.7 MB/min); 5 analyses/s, ≈ 24 ms latency, **0 dropped frames**                                 |
| Cold start, 4× CPU throttle, 150 ms RTT, 9 Mbps               | first paint 604 ms, interactive 1.02 s, 215 KB transferred                                                                                               |
| Exact heads-up preflop enumeration                            | 1,712,304 boards in 197 ms (≈ 17 M evaluations/s)                                                                                                        |

These are laptop measurements, and CDP CPU throttling may not slow Web Workers. They are not iPhone measurements.

### Poker engine validation

- **PokerKit** parity on 3,000 seven-card hands (category and full ordering) and on exact equities, to 1e-12.
- The **CFR+ solver** reproduces the textbook polarised river equilibrium. OOP bluffs half its air, IP calls half, OOP's value is 0.75 of the pot, and exploitability is under 1% of the pot.
- The indifference fold model is tested so that a pure bluff breaks even at every size.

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

Current results: **133 Vitest**, **35 Playwright** (1 mobile-only check skipped on desktop) and **13 pytest** tests, all passing. Coverage includes:

- PokerKit parity.
- CFR equilibrium and indifference-model arithmetic.
- TinyCnn–PyTorch parity.
- Controlled-scene CV under 11 conditions.
- An original synthetic coloured-face table for the retrospective reader.
- Image, video and third-party imports.
- Camera permission denial and fake-camera recognition.
- Offline service-worker reload and the precache contents.
- Persistence.

Measurement scripts:

- `apps/web/scripts/perf-soak.ts` (memory and throughput)
- `perf-startup.ts`
- `packages/vision/scripts/bench-backends.ts`
- `eval-ground-truth.ts`

Browser emulation does **not** establish real-device camera quality or iPhone inference speed.

## Known limitations

- **Not yet measured on a physical iPhone.** Camera quality, Safari worker performance, thermal behaviour and battery impact all need real-device testing.
- Third-party reading is limited to coloured-face (four-colour) designs. It still misses some cards, mostly near-black faces under glare and blue faces close to the felt colour, and does not read pots or stacks.
- Board and hero positions on third-party footage are inferred heuristically. Showdown screens with many face-up cards can confuse them.
- Controlled-scene recognition degrades with strong motion blur and glare. Pot OCR is the weakest stage.
- Betting actions are not recognized; only folds are inferred from status changes.
- The EV comparison is a one-street model. The river solver is a simplified abstraction (one size, no raises). Neither is a full GTO solution.

## Responsible use

RiverVanta is for computer-vision research and poker education. It processes media locally,
requests only the camera, never interacts with poker platforms or real-money accounts, never
automates play, and restricts live analysis to its own controlled simulator. See
[docs/responsible-use.md](docs/responsible-use.md). Reference recordings belong in the
gitignored `reference-media/` folder and must not be redistributed.

## Roadmap

1. Real-device benchmarks on iPhone and Android: latency, thermal, memory over long sessions.
2. Use ONNX Runtime for GlyphNet when the runtime is already cached (5.6× faster per glyph in Node).
3. Third-party pot and stack reading (GlyphNet digits plus layout priors), and white-face deck support.
4. More labelled camera footage, recorded across several sessions, for a stronger held-out evaluation.
5. Multi-size and multi-street solving; Omaha ranges.
6. A WebGPU and WASM comparison for larger models.

## License

[MIT](LICENSE). Third-party components keep their own licenses:

- React, Vite, Tailwind CSS, Radix UI, Motion, Zustand, Zod and ONNX Runtime Web: MIT.
- Dexie and Tesseract.js: Apache-2.0.
- Lucide: ISC.
- Geist fonts: SIL OFL 1.1. The logo wordmark is outlined from Geist.
- PokerKit: MIT. PyTorch: BSD-3-Clause. OpenCV: Apache-2.0. Albumentations 2.0.8: MIT.

The card design, logo, synthetic data and model weights are original to this project.
