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

- Third-party coloured-face decks are read by the retrospective reader (see below); white-face
  third-party decks and third-party pot/stack numbers are not yet read.
- Same-colour fanned cards are split only when both rank glyphs are visible.
- If two markers are hidden the display cannot be verified; manual calibration is the fallback.
- Decimal points in very small stack numbers can be lost under blur.
- Rotations beyond about ±30° break marker ordering.

## Retrospective reader (third-party designs)

| Stage       | Method                                                                                                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Glyphs      | Neutral white components (threshold from the 99.5th min-RGB percentile); tinted (cream/peach) components from a luma threshold where no white glyph overlaps; size-gated        |
| Face colour | Median of an interior-side ring (right/below the glyph) → hue sector: red ♥, blue/lavender ♦, green/lime ♣, near-black ♠; other saturated hues defer to the pip                 |
| Face extent | Bounded region growing (L1 tolerance 70, glyph pixels passable); if it leaks into similar felt, local scanlines stop at the card border                                         |
| Validation  | A suit pip inside the face must agree with the face colour; single-rank regions must be card-shaped (fanned pairs need two rank glyphs)                                         |
| Rank        | GlyphNet (13 ranks + 4 pips + other) on a 32×32 crop of min-RGB (saturated faces) or luma (pale faces); "10" handled as the only two-glyph rank; one reading per card per frame |
| Layout      | Board = row aligned by rank glyphs with pitch-based slots (gaps explicit); hero = lowest adjacent pair below the board; everything `inferred`                                   |

Every threshold above was tuned on the labelled camera and screen-recording frames and then checked
on a held-out set (86.0% recall, 100% precision). A second colour theme of the same app (Recording 5:
lavender diamonds, lime clubs, cream glyphs, warm display tint) read 0% with the original RGB-ratio rules;
hue sectors, tinted glyphs and per-face classification planes bring it to 72.8% recall at 98.3% precision
without changing the other sets' results.
