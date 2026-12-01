import { describe, expect, it } from 'vitest';
import {
  CardParseError,
  CompletedHandSchema,
  cardToInt,
  createRng,
  findDuplicateCards,
  formatCards,
  fullDeck,
  intToCard,
  makeConfidence,
  parseCard,
  parseCards,
  shuffleInPlace,
} from '../src';

describe('card parsing', () => {
  it('parses common spellings', () => {
    expect(parseCard('As')).toEqual({ rank: 'A', suit: 's' });
    expect(parseCard('10h')).toEqual({ rank: 'T', suit: 'h' });
    expect(parseCard('tD')).toEqual({ rank: 'T', suit: 'd' });
    expect(parseCard('Q♣')).toEqual({ rank: 'Q', suit: 'c' });
  });
  it('parses sequences with and without separators', () => {
    expect(parseCards('AsKd 7c').map((c) => c.rank)).toEqual(['A', 'K', '7']);
    expect(parseCards('10h,9h')).toHaveLength(2);
  });
  it('rejects invalid ranks, suits and duplicates', () => {
    expect(() => parseCard('1s')).toThrow(CardParseError);
    expect(() => parseCard('Ax')).toThrow(CardParseError);
    expect(() => parseCard('')).toThrow(CardParseError);
    expect(() => parseCards('As As')).toThrow(/Duplicate/);
  });
  it('round-trips integer codes for the full deck', () => {
    const deck = fullDeck();
    expect(deck).toHaveLength(52);
    deck.forEach((c, i) => {
      expect(cardToInt(c)).toBe(i);
      expect(intToCard(i)).toEqual(c);
    });
    expect(() => intToCard(52)).toThrow();
  });
  it('finds duplicates', () => {
    expect(findDuplicateCards([parseCard('As'), parseCard('Kd'), parseCard('As')])).toHaveLength(1);
  });
  it('formats with symbols', () => {
    expect(formatCards(parseCards('Th As'), 'symbol')).toBe('10♥ A♠');
  });
});

describe('seeded rng', () => {
  it('is deterministic per seed and differs across seeds', () => {
    const a = createRng(1);
    const b = createRng(1);
    const c = createRng(2);
    const sa = Array.from({ length: 5 }, () => a.next());
    expect(Array.from({ length: 5 }, () => b.next())).toEqual(sa);
    expect(Array.from({ length: 5 }, () => c.next())).not.toEqual(sa);
  });
  it('produces roughly uniform integers', () => {
    const rng = createRng(123);
    const counts = new Array<number>(10).fill(0);
    for (let i = 0; i < 100_000; i++) counts[rng.int(10)]!++;
    for (const n of counts) expect(Math.abs(n - 10_000)).toBeLessThan(500);
  });
  it('shuffles reproducibly', () => {
    const d1 = shuffleInPlace([...Array(52).keys()], createRng(9));
    const d2 = shuffleInPlace([...Array(52).keys()], createRng(9));
    expect(d1).toEqual(d2);
    expect(new Set(d1).size).toBe(52);
  });
});

describe('confidence', () => {
  it('maps scores to levels and clamps', () => {
    expect(makeConfidence(0.95).level).toBe('high');
    expect(makeConfidence(0.6).level).toBe('medium');
    expect(makeConfidence(0.35).level).toBe('low');
    expect(makeConfidence(0.1).level).toBe('rejected');
    expect(makeConfidence(7).score).toBe(1);
    expect(makeConfidence(Number.NaN).level).toBe('rejected');
  });
});

describe('schemas', () => {
  it('rejects malformed completed hands', () => {
    expect(CompletedHandSchema.safeParse({ id: '' }).success).toBe(false);
  });
});
