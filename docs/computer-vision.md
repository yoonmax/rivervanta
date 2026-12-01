# Computer vision methodology

## Controlled scene design

The controlled display (Simulation Lab › Display mode) is an original layout rendered from
`packages/vision/src/spec`. It contains:

- **Four fiducial markers** — white square rings with dark centres at the corners. Their
  centres give four point correspondences for a homography to a canonical 1600×900 frame.
- **A 16-cell signature strip** — `10` sentinel + 10-bit session code + 4-bit checksum.
  Live analysis is enabled only when it decodes; random footage does not unlock it.
- **Original cards** — geometric stroke glyphs and suit shapes defined as data, so the
  TypeScript renderer, the template bank and the Python training renderer agree exactly.

## Pipeline

| Stage                | Method                                                                                                                       | Output                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Quality              | Luma percentiles, std-dev, variance of Laplacian, saturated-pixel fraction on a ≤320 px proxy                                | `FrameQuality` flags             |
| Screen               | Otsu on min-RGB, connected components, ring-shape test (aspect, fill ratio, dark centre vs bright ring), largest convex quad | `ScreenEstimate`                 |
| Rectify              | DLT homography, inverse bilinear warp to 0.5–0.9× canonical scale                                                            | rectified image                  |
| Detect               | Bright low-chroma components with card aspect (5:7) and fill ratio; wide regions flagged as _merged_                         | card boxes                       |
| Classify (classical) | Rank: NCC with ±3 px search vs glyph templates. Suit: NCC of the centre pip fused with white-balanced ink chromaticity       | scores + margin-based confidence |
| Classify (learned)   | CardNet CNN (0.2 M params) via ONNX Runtime Web (WASM) on 48×64 crops                                                        | softmax marginals                |
| OCR                  | Region warped from the source frame, Otsu, components, width-based splitting, NCC vs digit templates + aspect prior          | `NumericObservation`             |
| Seats                | Status-strip chromaticity; card-back evidence from saturated blue pattern pixels                                             | status, face-down cards          |
| Validate             | Duplicates, board count (0/3/4/5), slot gaps, hole-card count per variant, low confidence                                    | `ValidationIssue[]`              |
| Temporal             | Per-slot confidence-weighted vote over 7 frames, min support 3, accept 60 %, switch 70 %, stale after 2 s                    | stable `TableObservation`        |

Confidence is conservative: classification confidence × detection shape × image-quality
factor. Cards below 0.45 are reported as _unidentified_ with their top-3 alternatives.

## Classical vs learned

Both classifiers run through the same detector and are benchmarked on the same fixtures
(`docs/benchmarks/RESULTS.md`). On the controlled synthetic scenes the classical approach is
already accurate; the CNN is more robust to blur/glare but is trained only on the RiverVanta
card design. A YOLO-family detector was **not** adopted: Ultralytics models are AGPL-3.0
(incompatible with this MIT project's distribution goals) and the controlled scene does not
need a learned detector — connected components are fast, explainable and accurate there.
A permissively licensed learned detector is the main roadmap item for third-party footage.

## OCR

Two paths exist:

1. **Built-in digit OCR** for the controlled scene (stroke-glyph templates) — fast and
   deterministic.
2. **Tesseract.js** (Apache-2.0), loaded only when the user runs "OCR numbers" in the
   Analyzer. It downloads language data on first use; frames are never uploaded.

## Known failure modes

- Four-colour decks with coloured card backgrounds (no bright face) are not detected.
- Overlapping/fanned cards are reported as merged regions, not split.
- Strong glare over a marker can hide it; manual calibration is the fallback.
- Decimal points in very small stack numbers can be lost under blur.
- Rotations beyond about ±30° break marker ordering.
