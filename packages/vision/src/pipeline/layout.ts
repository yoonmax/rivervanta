import type { FaceCard } from './faces';

/**
 * Infers table roles for cards read from a third-party layout. These are *inferences*
 * (provenance `inferred`), used for retrospective review only:
 *  - board: the best horizontal row of community cards, grouped by rank-glyph alignment
 *    (robust to card boxes truncated by lighting) with slot indices from the measured
 *    card pitch, so a missed card leaves an explicit gap instead of shifting the others;
 *  - hero: the lowest pair of adjacent cards below the board (or in the lower half when no
 *    board is visible).
 */
export interface InferredLayout {
  /** Board slots 0–4; `null` marks a slot inside the row where no card was read. */
  readonly board: readonly (FaceCard | null)[];
  readonly hero: readonly FaceCard[];
  readonly others: readonly FaceCard[];
}

const gcy = (c: FaceCard): number => c.glyphBox.y + c.glyphBox.height / 2;
const gh = (c: FaceCard): number => c.glyphBox.height;
const cy = (c: FaceCard): number => c.box.y + c.box.height / 2;
const cx = (c: FaceCard): number => c.box.x + c.box.width / 2;

export function inferLayout(
  cards: readonly FaceCard[],
  frame: { width: number; height: number },
): InferredLayout {
  if (cards.length === 0) return { board: [], hero: [], others: [] };
  let best: { row: FaceCard[]; slots: (FaceCard | null)[] } | null = null;
  let bestScore = -Infinity;
  for (const anchor of cards) {
    const h = gh(anchor);
    const row = cards
      .filter(
        (c) => Math.abs(gcy(c) - gcy(anchor)) < h * 0.6 && gh(c) / h > 0.75 && gh(c) / h < 1.33,
      )
      .sort((a, b) => a.glyphBox.x - b.glyphBox.x);
    if (row.length < 2) continue;
    // Pitch = smallest neighbour spacing (cards in a board row are evenly spaced).
    const gaps = row
      .slice(1)
      .map((c, i) => c.glyphBox.x - row[i]!.glyphBox.x)
      .filter((g) => g > h * 1.5);
    if (gaps.length === 0) continue;
    const pitch = Math.min(...gaps);
    if (pitch > h * 7) continue;
    // Contiguous run around the anchor allowing at most one missing card between neighbours.
    const idx = row.indexOf(anchor);
    let lo = idx;
    let hi = idx;
    while (lo > 0 && (row[lo]!.glyphBox.x - row[lo - 1]!.glyphBox.x) / pitch < 2.4) lo--;
    while (hi < row.length - 1 && (row[hi + 1]!.glyphBox.x - row[hi]!.glyphBox.x) / pitch < 2.4)
      hi++;
    const run = row.slice(lo, hi + 1);
    const x0 = run[0]!.glyphBox.x;
    const span = Math.round((run[run.length - 1]!.glyphBox.x - x0) / pitch) + 1;
    if (run.length < 3 || span > 5) continue;
    const slots: (FaceCard | null)[] = Array.from({ length: span }, () => null);
    for (const c of run) slots[Math.round((c.glyphBox.x - x0) / pitch)] = c;
    const centrality = 1 - Math.abs(gcy(anchor) - frame.height / 2) / frame.height;
    const score = run.length + centrality;
    if (score > bestScore) {
      bestScore = score;
      best = { row: run, slots };
    }
  }
  const boardCards = best?.row ?? [];
  const rest = cards.filter((c) => !boardCards.includes(c));
  const boardBottom = boardCards.length
    ? Math.max(...boardCards.map((b) => b.box.y + b.box.height))
    : frame.height * 0.5;
  const below = rest.filter((c) => cy(c) > boardBottom).sort((a, b) => cy(b) - cy(a));
  let hero: FaceCard[] = [];
  for (const c of below) {
    const partner = below.find(
      (o) =>
        o !== c &&
        Math.abs(cy(o) - cy(c)) < c.box.height * 0.6 &&
        Math.abs(cx(o) - cx(c)) < c.box.width * 2.2,
    );
    if (partner) {
      hero = [c, partner].sort((a, b) => a.box.x - b.box.x);
      break;
    }
  }
  const others = rest.filter((c) => !hero.includes(c));
  return { board: best?.slots ?? [], hero, others };
}
