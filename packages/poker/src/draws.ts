import { HAND_CATEGORIES, evaluateInts, handCategory, type HandCategory } from './evaluator';
import { PREFLOP_EQUITY, classOfCombo, type Combo } from './range';

/**
 * Exact drawing probabilities for a known Hold'em hand on a flop or turn.
 * Unknown cards (including opponents' holdings) are treated as uniformly distributed
 * over the unseen deck.
 */

export interface DrawAnalysis {
  readonly currentCategory: HandCategory;
  /** Cards that improve the hand category on the very next card. */
  readonly outs: readonly number[];
  readonly unseen: number;
  readonly nextCardImproveProbability: number;
  /** Probability distribution of the final category by the river (index = category). */
  readonly riverDistribution: readonly { category: HandCategory; probability: number }[];
  readonly riverImproveProbability: number;
  /** Outs grouped by the category they make on the next card. */
  readonly outsByCategory: readonly { category: HandCategory; cards: readonly number[] }[];
}

export function analyseDraws(
  hole: readonly number[],
  board: readonly number[],
  dead: readonly number[] = [],
): DrawAnalysis {
  if (hole.length !== 2) throw new RangeError('Draw analysis requires exactly two hole cards');
  if (board.length !== 3 && board.length !== 4) {
    throw new RangeError('Draw analysis requires a flop (3) or turn (4) board');
  }
  const known = new Set([...hole, ...board, ...dead]);
  if (known.size !== hole.length + board.length + dead.length)
    throw new RangeError('Duplicate cards');
  const unseenCards: number[] = [];
  for (let c = 0; c < 52; c++) if (!known.has(c)) unseenCards.push(c);
  const base = [...hole, ...board];
  const current = handCategory(evaluateInts(base));

  const outs: number[] = [];
  const byCat = new Map<number, number[]>();
  for (const c of unseenCards) {
    const cat = handCategory(evaluateInts([...base, c]));
    if (cat > current) {
      outs.push(c);
      byCat.set(cat, [...(byCat.get(cat) ?? []), c]);
    }
  }

  const dist = new Float64Array(HAND_CATEGORIES.length);
  let total = 0;
  if (board.length === 3) {
    const hand = [...base, 0, 0];
    for (let i = 0; i < unseenCards.length; i++)
      for (let j = i + 1; j < unseenCards.length; j++) {
        hand[5] = unseenCards[i]!;
        hand[6] = unseenCards[j]!;
        dist[handCategory(evaluateInts(hand))]!++;
        total++;
      }
  } else {
    const hand = [...base, 0];
    for (const c of unseenCards) {
      hand[6] = c;
      dist[handCategory(evaluateInts(hand))]!++;
      total++;
    }
  }
  let improve = 0;
  for (let k = current + 1; k < dist.length; k++) improve += dist[k]!;

  return {
    currentCategory: HAND_CATEGORIES[current]!,
    outs,
    unseen: unseenCards.length,
    nextCardImproveProbability: outs.length / unseenCards.length,
    riverDistribution: HAND_CATEGORIES.map((category, i) => ({
      category,
      probability: dist[i]! / total,
    })),
    riverImproveProbability: improve / total,
    outsByCategory: [...byCat.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([cat, cards]) => ({ category: HAND_CATEGORIES[cat]!, cards })),
  };
}

/**
 * Keeps the strongest `keepFraction` of a range (by weight), ranked by current made-hand
 * value on the board, or by preflop equity before the flop. Used to model a
 * "continuing range" for a stated fold frequency. This is a simplifying assumption:
 * real opponents also continue with draws and bluff-catchers.
 */
export function strongestFraction(
  combos: readonly Combo[],
  board: readonly number[],
  keepFraction: number,
): Combo[] {
  const k = Math.min(1, Math.max(0, keepFraction));
  if (k >= 1) return [...combos];
  const scored = combos.map((c) => ({
    c,
    s:
      board.length >= 3
        ? evaluateInts([c.c1, c.c2, ...board])
        : (PREFLOP_EQUITY.get(classOfCombo(c.c1, c.c2)) ?? 0),
  }));
  scored.sort((a, b) => b.s - a.s);
  const total = combos.reduce((acc, c) => acc + c.weight, 0);
  const target = total * k;
  const out: Combo[] = [];
  let acc = 0;
  for (const { c } of scored) {
    if (acc >= target - 1e-9) break;
    const take = Math.min(c.weight, target - acc);
    out.push({ ...c, weight: take });
    acc += take;
  }
  return out;
}
