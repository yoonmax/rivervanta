import { CARD_RANKS, cardToInt, intToCard, type Card } from '@rivervanta/shared';

/**
 * Bit-mask hand evaluator for 5–7 card hands.
 *
 * A hand value is a 24-bit integer: `category << 20 | k1 << 16 | k2 << 12 | k3 << 8 | k4 << 4 | k5`
 * where `k1..k5` are rank indices (0 = deuce … 12 = ace) in significance order.
 * Larger values always beat smaller values; equal values tie. This ordering is
 * cross-validated against PokerKit using the vectors in `test/fixtures`.
 */

export const HAND_CATEGORIES = [
  'High Card',
  'One Pair',
  'Two Pair',
  'Three of a Kind',
  'Straight',
  'Flush',
  'Full House',
  'Four of a Kind',
  'Straight Flush',
] as const;

export type HandCategory = (typeof HAND_CATEGORIES)[number];

export const CATEGORY = {
  HIGH_CARD: 0,
  ONE_PAIR: 1,
  TWO_PAIR: 2,
  THREE_OF_A_KIND: 3,
  STRAIGHT: 4,
  FLUSH: 5,
  FULL_HOUSE: 6,
  FOUR_OF_A_KIND: 7,
  STRAIGHT_FLUSH: 8,
} as const;

/** STRAIGHT_HIGH[mask] = rank index of the highest straight's top card, or -1. */
const STRAIGHT_HIGH = new Int8Array(1 << 13).fill(-1);
(() => {
  for (let mask = 0; mask < 1 << 13; mask++) {
    for (let hi = 12; hi >= 4; hi--) {
      const run = 0b11111 << (hi - 4);
      if ((mask & run) === run) {
        STRAIGHT_HIGH[mask] = hi;
        break;
      }
    }
    if (STRAIGHT_HIGH[mask] === -1) {
      const wheel = (1 << 12) | 0b1111; // A-2-3-4-5
      if ((mask & wheel) === wheel) STRAIGHT_HIGH[mask] = 3;
    }
  }
})();

const POPCOUNT = new Uint8Array(1 << 13);
for (let i = 1; i < 1 << 13; i++) POPCOUNT[i] = (i & 1) + POPCOUNT[i >> 1]!;

const counts = new Uint8Array(13);
const suitMasks = new Uint16Array(4);

function topRanks(mask: number, k: number, exclude1 = -1, exclude2 = -1): number {
  let packed = 0;
  let taken = 0;
  for (let r = 12; r >= 0 && taken < k; r--) {
    if (r === exclude1 || r === exclude2) continue;
    if (mask & (1 << r)) {
      packed = (packed << 4) | r;
      taken++;
    }
  }
  // Left-align so that missing kickers (only possible for < 5 cards) compare lowest.
  return packed << (4 * (k - taken));
}

/**
 * Evaluates 5, 6 or 7 integer-coded cards (0..51). The caller is responsible for
 * passing distinct cards; use `validateCards` at trust boundaries.
 */
export function evaluateInts(cards: ArrayLike<number>, length = cards.length): number {
  counts.fill(0);
  suitMasks.fill(0);
  let rankMask = 0;
  for (let i = 0; i < length; i++) {
    const c = cards[i]!;
    const r = c >> 2;
    counts[r]!++;
    suitMasks[c & 3]! |= 1 << r;
    rankMask |= 1 << r;
  }

  // With at most 7 cards a flush excludes quads and full houses, so it can return early.
  for (let s = 0; s < 4; s++) {
    const sm = suitMasks[s]!;
    if (POPCOUNT[sm]! >= 5) {
      const sf = STRAIGHT_HIGH[sm]!;
      if (sf >= 0) return (CATEGORY.STRAIGHT_FLUSH << 20) | (sf << 16);
      return (CATEGORY.FLUSH << 20) | topRanks(sm, 5);
    }
  }

  let quad = -1;
  let trip1 = -1;
  let trip2 = -1;
  let pair1 = -1;
  let pair2 = -1;
  for (let r = 12; r >= 0; r--) {
    const n = counts[r]!;
    if (n === 4) quad = r;
    else if (n === 3) {
      if (trip1 < 0) trip1 = r;
      else if (trip2 < 0) trip2 = r;
    } else if (n === 2) {
      if (pair1 < 0) pair1 = r;
      else if (pair2 < 0) pair2 = r;
    }
  }

  if (quad >= 0) {
    return (CATEGORY.FOUR_OF_A_KIND << 20) | (quad << 16) | (topRanks(rankMask, 1, quad) << 12);
  }
  if (trip1 >= 0 && (trip2 >= 0 || pair1 >= 0)) {
    const pairRank = Math.max(trip2, pair1);
    return (CATEGORY.FULL_HOUSE << 20) | (trip1 << 16) | (pairRank << 12);
  }
  const straight = STRAIGHT_HIGH[rankMask]!;
  if (straight >= 0) return (CATEGORY.STRAIGHT << 20) | (straight << 16);
  if (trip1 >= 0) {
    return (CATEGORY.THREE_OF_A_KIND << 20) | (trip1 << 16) | (topRanks(rankMask, 2, trip1) << 8);
  }
  if (pair1 >= 0 && pair2 >= 0) {
    return (
      (CATEGORY.TWO_PAIR << 20) |
      (pair1 << 16) |
      (pair2 << 12) |
      (topRanks(rankMask, 1, pair1, pair2) << 8)
    );
  }
  if (pair1 >= 0) {
    return (CATEGORY.ONE_PAIR << 20) | (pair1 << 16) | (topRanks(rankMask, 3, pair1) << 4);
  }
  return (CATEGORY.HIGH_CARD << 20) | topRanks(rankMask, 5);
}

export function handCategory(value: number): number {
  return value >> 20;
}

export function categoryName(value: number): HandCategory {
  return HAND_CATEGORIES[value >> 20]!;
}

const PLURAL: Record<string, string> = { '6': 'Sixes' };
function rankWord(index: number, plural = false): string {
  const names = [
    'Deuce',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Jack',
    'Queen',
    'King',
    'Ace',
  ];
  const word = names[index] ?? '?';
  if (!plural) return word;
  return PLURAL[CARD_RANKS[index] ?? ''] ?? `${word}s`;
}

/** Human-readable label such as "Two Pair, Aces and Kings". */
export function describeHandValue(value: number): string {
  const cat = value >> 20;
  const k1 = (value >> 16) & 0xf;
  const k2 = (value >> 12) & 0xf;
  switch (cat) {
    case CATEGORY.STRAIGHT_FLUSH:
      return k1 === 12 ? 'Royal Flush' : `Straight Flush, ${rankWord(k1)} high`;
    case CATEGORY.FOUR_OF_A_KIND:
      return `Four of a Kind, ${rankWord(k1, true)}`;
    case CATEGORY.FULL_HOUSE:
      return `Full House, ${rankWord(k1, true)} full of ${rankWord(k2, true)}`;
    case CATEGORY.FLUSH:
      return `Flush, ${rankWord(k1)} high`;
    case CATEGORY.STRAIGHT:
      return `Straight, ${rankWord(k1)} high`;
    case CATEGORY.THREE_OF_A_KIND:
      return `Three of a Kind, ${rankWord(k1, true)}`;
    case CATEGORY.TWO_PAIR:
      return `Two Pair, ${rankWord(k1, true)} and ${rankWord(k2, true)}`;
    case CATEGORY.ONE_PAIR:
      return `Pair of ${rankWord(k1, true)}`;
    default:
      return `High Card, ${rankWord(k1)}`;
  }
}

export interface HandEvaluation {
  readonly value: number;
  readonly category: HandCategory;
  readonly label: string;
  /** The best five cards in descending significance where determinable. */
  readonly bestFive: readonly Card[];
}

/** Evaluates `Card` objects (5–7 cards) and returns the best five-card hand. */
export function evaluateHand(cards: readonly Card[]): HandEvaluation {
  if (cards.length < 5 || cards.length > 7) {
    throw new RangeError(`evaluateHand expects 5–7 cards, received ${cards.length}`);
  }
  const ints = cards.map(cardToInt);
  if (new Set(ints).size !== ints.length) throw new RangeError('Duplicate cards in hand');
  const value = evaluateInts(ints);
  return {
    value,
    category: categoryName(value),
    label: describeHandValue(value),
    bestFive: bestFiveInts(ints).map(intToCard),
  };
}

/** Returns the five cards that produce the best hand value. */
export function bestFiveInts(cards: readonly number[]): number[] {
  if (cards.length === 5) return [...cards];
  const n = cards.length;
  let best = -1;
  let bestCombo: number[] = [];
  const combo = [0, 0, 0, 0, 0];
  for (let a = 0; a < n - 4; a++)
    for (let b = a + 1; b < n - 3; b++)
      for (let c = b + 1; c < n - 2; c++)
        for (let d = c + 1; d < n - 1; d++)
          for (let e = d + 1; e < n; e++) {
            combo[0] = cards[a]!;
            combo[1] = cards[b]!;
            combo[2] = cards[c]!;
            combo[3] = cards[d]!;
            combo[4] = cards[e]!;
            const v = evaluateInts(combo, 5);
            if (v > best) {
              best = v;
              bestCombo = [...combo];
            }
          }
  return bestCombo.sort((x, y) => (y >> 2) - (x >> 2));
}

/**
 * Omaha evaluation: exactly two hole cards and exactly three board cards.
 * Works for 4- or 5-card Omaha and a 3–5 card board (best over all legal combinations).
 */
export function evaluateOmahaInts(hole: readonly number[], board: readonly number[]): number {
  if (board.length < 3)
    throw new RangeError('Omaha evaluation requires at least three board cards');
  const five = [0, 0, 0, 0, 0];
  let best = -1;
  for (let h1 = 0; h1 < hole.length - 1; h1++)
    for (let h2 = h1 + 1; h2 < hole.length; h2++)
      for (let b1 = 0; b1 < board.length - 2; b1++)
        for (let b2 = b1 + 1; b2 < board.length - 1; b2++)
          for (let b3 = b2 + 1; b3 < board.length; b3++) {
            five[0] = hole[h1]!;
            five[1] = hole[h2]!;
            five[2] = board[b1]!;
            five[3] = board[b2]!;
            five[4] = board[b3]!;
            const v = evaluateInts(five, 5);
            if (v > best) best = v;
          }
  return best;
}

export function evaluateOmaha(hole: readonly Card[], board: readonly Card[]): HandEvaluation {
  const h = hole.map(cardToInt);
  const b = board.map(cardToInt);
  const all = [...h, ...b];
  if (new Set(all).size !== all.length) throw new RangeError('Duplicate cards in hand');
  const value = evaluateOmahaInts(h, b);
  // Recover the best five for display.
  let bestFive: number[] = [];
  for (let h1 = 0; h1 < h.length - 1 && bestFive.length === 0; h1++)
    for (let h2 = h1 + 1; h2 < h.length && bestFive.length === 0; h2++)
      for (let b1 = 0; b1 < b.length - 2 && bestFive.length === 0; b1++)
        for (let b2 = b1 + 1; b2 < b.length - 1 && bestFive.length === 0; b2++)
          for (let b3 = b2 + 1; b3 < b.length && bestFive.length === 0; b3++) {
            const five = [h[h1]!, h[h2]!, b[b1]!, b[b2]!, b[b3]!];
            if (evaluateInts(five, 5) === value) bestFive = five;
          }
  return {
    value,
    category: categoryName(value),
    label: describeHandValue(value),
    bestFive: bestFive.sort((x, y) => (y >> 2) - (x >> 2)).map(intToCard),
  };
}
