import { describe, expect, it } from 'vitest';
import { cardToInt, parseCards } from '@rivervanta/shared';
import {
  PREFLOP_ORDER,
  aggressiveEV,
  analyseDraws,
  callEV,
  compareDecisions,
  indifferenceFoldFrequency,
  formatRange,
  minimumDefenceFrequency,
  parseRange,
  potOdds,
  rangeComboCount,
  rangeCombos,
  strongestFraction,
  expectedHandStrength,
  topPercentRange,
} from '../src';

const ints = (s: string): number[] => parseCards(s).map(cardToInt);

describe('range parsing', () => {
  it('counts combos for standard notation', () => {
    expect(rangeComboCount(parseRange('AA'))).toBe(6);
    expect(rangeComboCount(parseRange('AKs'))).toBe(4);
    expect(rangeComboCount(parseRange('AKo'))).toBe(12);
    expect(rangeComboCount(parseRange('AK'))).toBe(16);
    expect(rangeComboCount(parseRange('QQ+'))).toBe(18);
    expect(rangeComboCount(parseRange('22-44'))).toBe(18);
    expect(rangeComboCount(parseRange('A2s-A5s'))).toBe(16);
    expect(rangeComboCount(parseRange('ATs+'))).toBe(16);
    expect(rangeComboCount(parseRange('KTo+'))).toBe(36);
    expect(rangeComboCount(parseRange('AsKs, AA'))).toBe(7);
    expect(rangeComboCount(parseRange('random'))).toBe(1326);
  });
  it('supports weights and round-trips', () => {
    const r = parseRange('AKs:0.5, QQ');
    expect(rangeComboCount(r)).toBe(2 + 6);
    expect(formatRange(r)).toContain('AKs:0.5');
  });
  it('removes dead-card combos', () => {
    expect(rangeCombos(parseRange('AA'), ints('As')).length).toBe(3);
  });
  it('rejects garbage', () => {
    expect(() => parseRange('AKx')).toThrow();
    expect(() => parseRange('AsAs')).toThrow();
    expect(() => parseRange('AKs:2')).toThrow();
  });
  it('top percent ranges are monotonic and start with AA', () => {
    expect(PREFLOP_ORDER[0]!.cls).toBe('AA');
    const small = rangeComboCount(topPercentRange(5));
    const big = rangeComboCount(topPercentRange(30));
    expect(small).toBeGreaterThanOrEqual(0.05 * 1326);
    expect(big).toBeGreaterThan(small);
  });
});

describe('pot odds and EV', () => {
  it('computes required equity', () => {
    expect(potOdds(100, 50).requiredEquity).toBeCloseTo(1 / 3, 10);
    expect(potOdds(100, 0).requiredEquity).toBe(0);
    expect(minimumDefenceFrequency(100, 100)).toBeCloseTo(0.5, 10);
  });
  it('call EV is zero exactly at the required equity', () => {
    const { requiredEquity } = potOdds(150, 50);
    expect(callEV(150, 50, requiredEquity)).toBeCloseTo(0, 10);
  });
  it('a pure bluff breaks even at the break-even fold frequency', () => {
    expect(
      aggressiveEV({ pot: 100, toCall: 0, amount: 50, foldEquity: 50 / 150, equityWhenCalled: 0 }),
    ).toBeCloseTo(0, 10);
  });
  it('decision comparison reports assumptions and a best option', () => {
    const cmp = compareDecisions({
      pot: 100,
      toCall: 50,
      heroStack: 500,
      equity: 0.4,
      sizes: [150],
      foldEquity: 0.3,
    });
    expect(cmp.options.map((o) => o.id)).toEqual(['fold', 'call', 'aggr-150']);
    expect(cmp.options[1]!.ev).toBeCloseTo(0.4 * 150 - 50, 10);
    expect(cmp.assumptions.length).toBeGreaterThan(2);
  });
});

describe('draw analysis', () => {
  it('counts 9 flush outs for a flush draw on a dry flop', () => {
    const d = analyseDraws(ints('Ah Kh'), ints('7h 2h 9c'));
    const flushOuts = d.outsByCategory.find((g) => g.category === 'Flush');
    expect(flushOuts?.cards.length).toBe(9);
    // Category-improving cards: 9 flush cards + 6 overcards pairing (A, K)
    // + 8 board-pairing cards that are not hearts (7, 2, 9) = 23.
    expect(d.outs.length).toBe(23);
    expect(d.unseen).toBe(47);
    const sum = d.riverDistribution.reduce((acc, x) => acc + x.probability, 0);
    expect(sum).toBeCloseTo(1, 10);
  });
  it('flush by river with 9 outs from the flop is 34.97%', () => {
    const d = analyseDraws(ints('Ah Kh'), ints('7h 2h 9c'));
    const p = d.riverDistribution.find((x) => x.category === 'Flush')!.probability;
    // 1 − C(38,2)/C(47,2) = 0.3497; straight flush is impossible here
    expect(p).toBeCloseTo(1 - (38 * 37) / (47 * 46), 4);
  });
});

describe('continuing range model', () => {
  it('keeps the strongest fraction by weight', () => {
    const combos = rangeCombos(parseRange('AA, KK, 72o'), ints('Kd 8s 3c'));
    const kept = strongestFraction(combos, ints('Kd 8s 3c'), 0.25);
    const w = kept.reduce((a, c) => a + c.weight, 0);
    const total = combos.reduce((a, c) => a + c.weight, 0);
    expect(w).toBeCloseTo(total * 0.25, 6);
    // Sets of kings rank first.
    expect(kept[0]!.c1 >> 2).toBe(11);
  });
});

describe('expected hand strength', () => {
  it('ranks a strong draw above a weak made hand on the flop', () => {
    const board = ints('Ah 7h 2c');
    const [flushDraw, bottomPair] = expectedHandStrength(
      [
        { c1: ints('Kh')[0]!, c2: ints('Qh')[0]!, weight: 1 },
        { c1: ints('3d')[0]!, c2: ints('2d')[0]!, weight: 1 },
      ],
      board,
      600,
    );
    expect(flushDraw!).toBeGreaterThan(bottomPair!);
  });
  it('is exact-ish on the river (nuts ≈ 1)', () => {
    const [nuts] = expectedHandStrength(
      [{ c1: ints('Ks')[0]!, c2: ints('Qs')[0]!, weight: 1 }],
      ints('As Js Ts 2d 3c'),
      300,
    );
    expect(nuts!).toBeCloseTo(1, 5);
  });
});

describe('size-dependent decision model', () => {
  it('indifference folds make a pure bluff break even at every size', () => {
    for (const amount of [25, 50, 100, 300]) {
      const f = indifferenceFoldFrequency(100, amount);
      expect(
        aggressiveEV({ pot: 100, toCall: 0, amount, foldEquity: f, equityWhenCalled: 0 }),
      ).toBeCloseTo(0, 10);
    }
  });
  it('per-size assumptions override the global fold equity', () => {
    const cmp = compareDecisions({
      pot: 100,
      toCall: 0,
      heroStack: 500,
      equity: 0.6,
      sizes: [50, 500],
      foldEquity: 0.35,
      perSize: [
        { amount: 50, foldEquity: 1 / 3, equityWhenCalled: 0.55 },
        { amount: 500, foldEquity: 5 / 6, equityWhenCalled: 0.2 },
      ],
    });
    const small = cmp.options.find((o) => o.id === 'aggr-50')!;
    const shove = cmp.options.find((o) => o.id === 'aggr-500')!;
    expect(small.ev).toBeCloseTo((1 / 3) * 100 + (2 / 3) * (0.55 * 200 - 50), 9);
    expect(shove.ev).toBeCloseTo((5 / 6) * 100 + (1 / 6) * (0.2 * 1100 - 500), 9);
  });
});
