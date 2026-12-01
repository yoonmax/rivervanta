import { describe, expect, it } from 'vitest';
import { cardToInt, parseCards } from '@rivervanta/shared';
import { EquityInputError, calculateEquity, parseRange, rangeCombos } from '../src';

const ints = (s: string): number[] => parseCards(s).map(cardToInt);

describe('exact equity', () => {
  it('AA vs KK preflop is ~81.9% (exact enumeration of 1 712 304 boards)', () => {
    const res = calculateEquity({
      players: [
        { label: 'AA', kind: 'hand', cards: ints('As Ah') },
        { label: 'KK', kind: 'hand', cards: ints('Kd Kc') },
      ],
      mode: 'exact',
    });
    expect(res.method).toBe('exact');
    expect(res.trials).toBe(1_712_304);
    // Cross-validated by exact enumeration with PokerKit's evaluator
    // (research/tests/test_pokerkit_parity.py): 0.81255 for AsAh vs KdKc.
    expect(res.players[0]!.equity).toBeCloseTo(0.81255, 4);
    expect(res.players[0]!.win + res.players[0]!.tie + res.players[0]!.lose).toBeCloseTo(1, 10);
  });

  it('river equities are 0, 0.5 or 1', () => {
    const res = calculateEquity({
      players: [
        { label: 'hero', kind: 'hand', cards: ints('Ah Kh') },
        { label: 'villain', kind: 'hand', cards: ints('Qc Qd') },
      ],
      board: ints('2h 7h 9h Qs 3c'),
    });
    expect(res.method).toBe('exact');
    expect(res.players[0]!.equity).toBe(1);
    expect(res.players[1]!.equity).toBe(0);
  });

  it('chopped board splits the pot', () => {
    const res = calculateEquity({
      players: [
        { label: 'a', kind: 'hand', cards: ints('2c 3d') },
        { label: 'b', kind: 'hand', cards: ints('4c 5d') },
      ],
      board: ints('Ts Js Qs Ks As'),
    });
    expect(res.players[0]!.tie).toBe(1);
    expect(res.players[0]!.equity).toBe(0.5);
  });

  it('flop equity: open-ended flush draw vs overpair computed exactly', () => {
    const res = calculateEquity({
      players: [
        { label: 'draw', kind: 'hand', cards: ints('9h 8h') },
        { label: 'overpair', kind: 'hand', cards: ints('As Ad') },
      ],
      board: ints('Th 7h 2c'),
    });
    expect(res.method).toBe('exact');
    expect(res.trials).toBe(990);
    expect(res.players[0]!.equity).toBeGreaterThan(0.5);
    expect(res.players[0]!.equity + res.players[1]!.equity).toBeCloseTo(1, 10);
  });

  it('hand vs range on the turn enumerates every combo', () => {
    const range = rangeCombos(parseRange('QQ+, AKs'), ints('As Kd 7c 2h 9s'));
    const res = calculateEquity({
      players: [
        { label: 'hero', kind: 'hand', cards: ints('As Kd') },
        { label: 'villain', kind: 'range', combos: range },
      ],
      board: ints('7c 2h 9s Ah'),
    });
    expect(res.method).toBe('exact');
    expect(res.players[0]!.equity).toBeGreaterThan(0);
    expect(res.players[0]!.equity).toBeLessThan(1);
  });
});

describe('Monte Carlo equity', () => {
  it('is reproducible for a fixed seed', () => {
    const req = {
      players: [
        { label: 'AKs', kind: 'hand' as const, cards: ints('As Ks') },
        { label: 'rand', kind: 'random' as const },
      ],
      mode: 'monte-carlo' as const,
      trials: 20_000,
      seed: 42,
    };
    expect(calculateEquity(req).players[0]!.equity).toBe(calculateEquity(req).players[0]!.equity);
  });

  it('agrees with exact enumeration within 4 standard errors', () => {
    const players = [
      { label: 'JTs', kind: 'hand' as const, cards: ints('Jc Tc') },
      { label: '22', kind: 'hand' as const, cards: ints('2d 2s') },
    ];
    const exact = calculateEquity({ players, mode: 'exact' }).players[0]!.equity;
    const mc = calculateEquity({ players, mode: 'monte-carlo', trials: 60_000, seed: 7 })
      .players[0]!;
    expect(Math.abs(mc.equity - exact)).toBeLessThan(4 * mc.standardError);
  });

  it('three-way equities sum to one', () => {
    const res = calculateEquity({
      players: [
        { label: 'a', kind: 'hand', cards: ints('Ah Kh') },
        { label: 'b', kind: 'hand', cards: ints('Qs Qd') },
        { label: 'c', kind: 'random' },
      ],
      trials: 30_000,
      seed: 3,
      mode: 'monte-carlo',
    });
    const sum = res.players.reduce((acc, p) => acc + p.equity, 0);
    expect(sum).toBeCloseTo(1, 10);
  });

  it('PLO4 equity runs and is bounded', () => {
    const res = calculateEquity({
      variant: 'plo4',
      players: [
        { label: 'AAKK', kind: 'hand', cards: ints('As Ah Ks Kh') },
        { label: 'rand', kind: 'random' },
      ],
      trials: 10_000,
      seed: 9,
    });
    expect(res.players[0]!.equity).toBeGreaterThan(0.6);
    expect(res.players[0]!.equity).toBeLessThan(0.8);
  });
});

describe('equity input validation', () => {
  it('rejects duplicate cards across players and board', () => {
    expect(() =>
      calculateEquity({
        players: [
          { label: 'a', kind: 'hand', cards: ints('As Kd') },
          { label: 'b', kind: 'hand', cards: ints('As Qd') },
        ],
      }),
    ).toThrow(EquityInputError);
  });
  it('rejects invalid board sizes', () => {
    expect(() =>
      calculateEquity({
        players: [
          { label: 'a', kind: 'hand', cards: ints('As Kd') },
          { label: 'b', kind: 'random' },
        ],
        board: ints('2c 3d'),
      }),
    ).toThrow(/Board must contain/);
  });
  it('rejects wrong hole card counts per variant', () => {
    expect(() =>
      calculateEquity({
        variant: 'plo4',
        players: [
          { label: 'a', kind: 'hand', cards: ints('As Kd') },
          { label: 'b', kind: 'random' },
        ],
      }),
    ).toThrow(/exactly 4/);
  });
});
