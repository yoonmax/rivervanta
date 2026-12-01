# Reference media inventory

The development references were inspected locally in `reference-media/` (gitignored). They are
third-party screenshots and screen recordings and are **not redistributed**: this document
describes them in words only. No player names, avatars or frames are reproduced.

The brief listed `pp1.webp`, `pp2.webp` and `pp3.webp`; the files actually supplied were
`pp1.jpeg`, `pp2.jpeg` and `pp3.jpg`. All six expected items were otherwise present. Sources are
referred to by neutral aliases below.

| File                              | Format                         | Content                                             | Variant                       | Card style                                             | Table theme                                      |
| --------------------------------- | ------------------------------ | --------------------------------------------------- | ----------------------------- | ------------------------------------------------------ | ------------------------------------------------ |
| `pp1.jpeg`                        | 1206×2622 phone screenshot     | Hand **replay** (play/step controls), showdown      | Omaha (4 hole cards)          | Four-colour, coloured card faces                       | Blue                                             |
| `pp2.jpeg`                        | 1206×2622 phone screenshot     | Hand **replay**, multi-way showdown                 | No-Limit Hold'em              | Traditional white faces; non-contributing cards dimmed | Green felt, wooden rail                          |
| `pp3.jpg`                         | 221×480 store marketing image  | Device mock-up inside promotional artwork           | Hold'em (tabs also show PLO4) | Four-colour                                            | Dark                                             |
| `pokergame1.mp4`                  | 296×640, 30 fps, 3 min 33 s    | Replays of several hands                            | No-Limit Hold'em              | Four-colour, coloured faces                            | Blue, **circular facecam** over the table centre |
| `200-pot-…ytshorts….mp4`          | 1080×1920, 30 fps, 22 s        | **Live** table with action badges, all-in, showdown | PLO4                          | Traditional white faces                                | Green felt, wooden rail                          |
| Recording 3 (long tablet session) | 1080×1554, 30 fps, 15 min 48 s | **Live** tablet play, commentary session            | No-Limit Hold'em              | Four-colour, coloured faces                            | Dark / black                                     |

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
