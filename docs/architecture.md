# Architecture

```mermaid
flowchart LR
  subgraph DeviceA[Device A — display]
    SIM[Simulation Lab · Display mode<br/>seeded NLHE engine] --> SCN[Controlled scene<br/>markers + signature strip]
  end
  subgraph DeviceB[Device B — RiverVanta PWA]
    CAM[MediaDevices camera<br/>rVFC / rAF sampling] --> ACQ
    FILE[Image / video import] --> ACQ
    DEMO[Synthetic demo frames] --> ACQ
    ACQ[1 Frame acquisition<br/>ImageBitmap transfer] --> W
    subgraph W[Vision Web Worker]
      PRE[2 Preprocess<br/>quality: blur · glare · exposure] --> SCR[3 Screen detection<br/>fiducials → homography → rectify]
      SCR --> DET[4 Card detection<br/>connected components]
      DET --> CLS[5 Classification + OCR<br/>template NCC or ONNX CNN · digit OCR]
      CLS --> VAL[6 Validation<br/>duplicates · counts · variant]
    end
    W --> TMP[7 Temporal tracker<br/>voting · hysteresis · staleness]
    TMP --> INT[Scene interpretation<br/>TableObservation · provenance]
    INT --> UI[8 Visualisation & export<br/>overlays · JSON · history]
    INT --> REC[Hand reconstruction<br/>CompletedHand]
    INT -->|controlled scene only| EQ[Equity worker<br/>exact / Monte Carlo]
    REC --> DB[(IndexedDB · Dexie)]
  end
  SCN -. camera .-> CAM
```

## Packages

| Package                  | Responsibility                                                              | Depends on                |
| ------------------------ | --------------------------------------------------------------------------- | ------------------------- |
| `@rivervanta/shared`     | Card model, observation/analysis types, confidence, seeded RNG, zod schemas | zod                       |
| `@rivervanta/poker`      | Evaluator (5–7 cards, Omaha 2+3), equity (exact/MC), ranges, odds/EV, draws | shared                    |
| `@rivervanta/game-state` | Validation, temporal tracking, hand reconstruction, NLHE simulator          | shared, poker             |
| `@rivervanta/vision`     | Design spec, renderers, image ops, pipeline stages, classifiers, benchmark  | shared, game-state        |
| `@rivervanta/ui`         | Design tokens, brand marks, accessible primitives                           | shared, Radix, Motion     |
| `apps/web`               | PWA: screens, workers, persistence, camera, service worker                  | all of the above          |
| `research/`              | Synthetic data, training, evaluation, ONNX export, PokerKit validation      | PyTorch, OpenCV, PokerKit |

Every stage has a typed input/output (`RecognitionResult`, `CardObservation`,
`TableObservation`, `FrameObservation`, `CompletedHand`, …) so it can be replaced on its own —
for example swapping the template classifier for the ONNX model only changes stage 5.

## Threading

- **Main thread**: React rendering, camera element, overlay drawing. Never runs CV.
- **Vision worker**: all pixel work. At most one frame is in flight; frames that arrive while
  it is busy are dropped and counted (`dropped` in Diagnostics) rather than queued.
- **Equity worker**: exact enumeration and Monte Carlo, so the Lab stays responsive.

## Provenance

Every observation carries `observed`, `inferred`, `simulator`, `user-corrected` or `unknown`.
Unknown identities are `null`, never a best guess; alternatives are attached separately.
