import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cardToInt, parseCards } from '@rivervanta/shared';
import { calculateEquity, evaluateInts, handCategory } from '../src';

/**
 * Cross-validation against PokerKit (research/scripts/make_pokerkit_vectors.py).
 * PokerKit is the reference implementation; any disagreement fails the build.
 */
const path = new URL('./fixtures/pokerkit-vectors.json', import.meta.url);
const vectors = existsSync(path)
  ? (JSON.parse(readFileSync(path, 'utf8')) as {
      hands: { cards: string[]; category: number; strength: number }[];
      equities: {
        hero: string[];
        villain: string[];
        board: string[];
        outcomes: number;
        win: number;
        tie: number;
        equity: number;
      }[];
    })
  : null;

describe.skipIf(!vectors)('PokerKit parity', () => {
  const ints = (cs: string[]) => parseCards(cs.join(' ')).map(cardToInt);

  it('assigns the same hand category as PokerKit for every vector', () => {
    for (const h of vectors!.hands)
      expect(handCategory(evaluateInts(ints(h.cards)))).toBe(h.category);
  });

  it('orders all hands exactly like PokerKit (including ties)', () => {
    const rows = vectors!.hands.map((h) => ({ ts: evaluateInts(ints(h.cards)), pk: h.strength }));
    rows.sort((a, b) => a.ts - b.ts);
    for (let i = 1; i < rows.length; i++) {
      const prev = rows[i - 1]!;
      const cur = rows[i]!;
      if (cur.ts === prev.ts) expect(cur.pk).toBe(prev.pk);
      else expect(cur.pk).toBeGreaterThan(prev.pk);
    }
  });

  it('matches exact equities enumerated with the PokerKit evaluator', () => {
    for (const e of vectors!.equities) {
      const r = calculateEquity({
        players: [
          { label: 'hero', kind: 'hand', cards: ints(e.hero) },
          { label: 'villain', kind: 'hand', cards: ints(e.villain) },
        ],
        board: ints(e.board),
        mode: 'exact',
      });
      expect(r.trials).toBe(e.outcomes);
      expect(r.players[0]!.win).toBeCloseTo(e.win, 12);
      expect(r.players[0]!.tie).toBeCloseTo(e.tie, 12);
      expect(r.players[0]!.equity).toBeCloseTo(e.equity, 12);
    }
  });
});
