# Reference media inventory

The development references were inspected locally in `reference-media/` (gitignored). They are
third-party screenshots and screen recordings and are **not redistributed**: this document
describes them in words only. No player names, avatars or frames are reproduced.

The brief listed `pp1.webp`, `pp2.webp` and `pp3.webp`; the files actually supplied were
`pp1.jpeg`, `pp2.jpeg` and `pp3.jpg`. All six expected items were otherwise present. Sources are
referred to by neutral aliases below.

| Source                            | Format                                        | Content                                                                                            | Variant                       | Card style                                                          | Table theme                                      |
| --------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------- | ------------------------------------------------ |
| Screenshot A (`pp1.jpeg`)         | 1206×2622 phone screenshot                    | Hand **replay** (play/step controls), showdown                                                     | Omaha (4 hole cards)          | Four-colour, coloured card faces                                    | Blue                                             |
| Screenshot B (`pp2.jpeg`)         | 1206×2622 phone screenshot                    | Hand **replay**, multi-way showdown                                                                | No-Limit Hold'em              | Traditional white faces; non-contributing cards dimmed              | Green felt, wooden rail                          |
| Screenshot C (`pp3.jpg`)          | 221×480 store marketing image                 | Device mock-up inside promotional artwork                                                          | Hold'em (tabs also show PLO4) | Four-colour                                                         | Dark                                             |
| Recording 1 (`pokergame1.mp4`)    | 296×640, 30 fps, 3 min 33 s                   | Replays of several hands                                                                           | No-Limit Hold'em              | Four-colour, coloured faces                                         | Blue, **circular facecam** over the table centre |
| Recording 2 (vertical short)      | 1080×1920, 30 fps, 22 s                       | **Live** table with action badges, all-in, showdown                                                | PLO4                          | Traditional white faces                                             | Green felt, wooden rail                          |
| Recording 3 (long tablet session) | 1080×1554, 30 fps, 15 min 48 s                | **Live** tablet play, commentary session                                                           | No-Limit Hold'em              | Four-colour, coloured faces                                         | Dark / black                                     |
| Recording 4 (`IMG_0043.MOV`)      | 1080×1920 HEVC (rotated), 30 fps, 1 min 36 s  | **Physical camera** (iPhone) filming another phone's live table from above; 3 hands incl. showdown | No-Limit Hold'em              | Four-colour, coloured faces                                         | Blue felt, dark surround                         |
| Recording 5 (`IMG_0058.MOV`)      | 2160×3840 HEVC (rotated), 120 fps, 1 min 50 s | **Physical camera** filming another phone on a countertop; 3 hands incl. showdown                  | No-Limit Hold'em              | Four-colour in a **pastel theme**: lavender ♦, lime ♣, cream glyphs | Purple felt; warm (night-shift) display tint     |

## What is observable

- **Community cards** — clearly visible in all sources once dealt; highlighted/dimmed treatment
  in replays indicates which cards form the best hand.
- **Hero hole cards** — visible at the bottom seat in every source (2 cards in Hold'em,
  4 in Omaha); in live play they are partially overlapped/fanned.
- **Opponent hole cards** — visible only at showdown or in replays; otherwise shown as
  small face-down backs.
- **Pot** — a "Total Pot" figure and per-street pot chips are drawn near the table centre.
- **Stacks and bets** — numeric stack plates under each avatar; bet amounts beside chip icons.
- **Player status** — text badges such as _Fold_, _Call_, _Raise_, _Check_, _All In_,
  _Sitting Out_, and dimmed avatars for folded players.
- **Stakes** — blind levels (e.g. "$0.25/$0.50") and a variant label (NLH / PLO4) printed on
  the felt.
- **Hand result** — banners such as "FLUSH" / "THREE OF A KIND" and "+amount" win labels.

## What is not observable (and is never reconstructed)

- Hidden hole cards of players who folded or mucked.
- Anything behind the circular facecam in Recording 1 (it covers the table centre,
  including the variant label and parts of the pot area), or behind profile pop-overs and
  emote overlays in the long recording.
- Exact bet sequencing between frames when chips animate quickly; only the resulting
  numbers are visible.
- Whether a recording is complete (recordings start/stop mid-hand).

## Interface characteristics that matter for recognition

- **Four-colour decks with coloured card backgrounds** (Screenshot A, Recordings 1 and 3)
  break the "bright card face on dark table" assumption used by the baseline detector.
- **Overlapping / fanned hole cards** (Omaha especially) merge into one connected region.
- **Animations** (dealing, chip movement, highlight pulses) create transitional frames —
  the temporal tracker's voting window exists for this reason.
- **Very different resolutions**: from 296×640 (cards ≈ 25 px wide) to 1080p.
- **Overlays**: facecam, emotes, chat bubbles, profile cards, timers.

## How the references were used

1. To design an original controlled scene that captures the _structure_ (seats, board, pot,
   stacks, status) without copying any proprietary artwork.
2. To set realistic robustness targets (resolution range, glare, overlap, occlusion).
3. For local, offline generalisation checks of the baseline recogniser
   (see `docs/benchmarks/reference-generalization.md`). Only aggregate numbers are published.

`research/scripts/extract_reference_frames.py` extracts frames into a gitignored folder with
per-recording sequence ids so that any future labelled subset can be split by recording.

## Physical camera vs. direct screen capture

Recording 4 adds what a real second device sees. Compared with screen recordings of the same
card style (Recording 3):

- **Colour shifts.** Near-black card faces come out as a lifted, blue-tinted grey (≈ RGB 54,55,79),
  and blue faces sit close to the centre-lit felt. Thresholds tuned on screen captures fail here.
- **Geometry.** There is mild perspective and roll, the screen occupies about 60% of the frame, and the
  rank glyphs are about 19 px tall at 1600 px.
- **Occlusion and overlays.** A finger covers the action buttons and hero cards in several frames, a
  notification banner overlays the top of the table, and cards animate while being dealt.
- **Sharpness.** There is slight motion and focus blur and screen moiré on fine text; card glyphs stay legible.

Measured on manually verified labels (`research/evaluation/ground_truth`), the retrospective reader
reaches **91.7% card recall at 99.2% precision on the camera footage** and 89.6% at 100% on the
screen recording. The camera's larger on-screen cards compensate for its colour and blur
degradation. The original controlled-scene pipeline found **0%** in both, because it only knew
RiverVanta's own white-face design.

Recording 5 is the same app in a different theme, filmed with a warm display tint. Glyphs are cream
or peach rather than white (≈ RGB 255,235,155), diamonds sit on a slate-lavender face (≈ 145,140,185)
and clubs on lime (≈ 173,190,0). The reader's RGB-ratio colour rules rejected every one of these, so
it found **0** cards. With hue-sector colour classes, tinted-glyph detection and per-face
classification planes it reaches **72.8% recall at 98.3% precision**, and the other three labelled
sets keep their scores.
