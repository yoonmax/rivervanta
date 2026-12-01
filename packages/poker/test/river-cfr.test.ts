import { describe, expect, it } from 'vitest';
import { cardToInt, parseCards } from '@rivervanta/shared';
import { solveRiver, type Combo } from '../src';

const c = (s: string): Combo => {
  const [a, b] = parseCards(s).map(cardToInt) as [number, number];
  return { c1: Math.max(a, b), c2: Math.min(a, b), weight: 1 };
};

/**
 * Classic polarised river game: OOP holds the nuts or air in equal proportion, IP holds a
 * bluff-catcher that beats air and loses to the nuts. With a pot-sized bet the unique
 * equilibrium has OOP bluffing half of its air (bluff:value = 1:2) and IP calling half
 * the time (MDF = P / (P + B)). Card removal is avoided by construction.
 */
describe('CFR+ river solver (experimental)', () => {
  // Board 2c 7d 9h Js Kc — nuts: straight (QT), air: 3-4, bluff-catcher: pair of nines.
  const board = parseCards('2c 7d 9h Js Kc').map(cardToInt);
  const nuts = [c('Qd Td'), c('Qh Th'), c('Qs Ts'), c('Qc Tc')];
  const air = [c('3d 4d'), c('3h 4h'), c('3s 4s'), c('3c 4c')];
  const catcher = [c('9d 8d'), c('9s 8s'), c('9c 8c'), c('9d 8s')];

  it('converges to the textbook polarised equilibrium with low exploitability', () => {
    const sol = solveRiver({
      board,
      oop: [...nuts, ...air],
      ip: catcher,
      pot: 1,
      stack: 10,
      betFraction: 1,
      iterations: 4000,
    });
    const nutBet = nuts.map((_, i) => sol.oopBet[i]!).reduce((a, b) => a + b) / nuts.length;
    const airBet =
      air.map((_, i) => sol.oopBet[nuts.length + i]!).reduce((a, b) => a + b) / air.length;
    const callFreq = sol.ipCall.reduce((a, b) => a + b) / sol.ipCall.length;
    expect(nutBet).toBeGreaterThan(0.97);
    expect(airBet).toBeCloseTo(0.5, 1);
    expect(callFreq).toBeCloseTo(0.5, 1);
    expect(sol.exploitability).toBeLessThan(0.01);
    // OOP's equilibrium value: nuts win P + B·call, air bluffs break even → (1 + 0.5)/2 + 0 … ≈ 0.75 of the pot.
    expect(sol.oopValue).toBeCloseTo(0.75, 1);
  });

  it('is constant-sum and reports per-combo EVs', () => {
    const sol = solveRiver({
      board,
      oop: [...nuts, ...air],
      ip: catcher,
      pot: 1,
      stack: 10,
      betFraction: 0.5,
      iterations: 800,
    });
    expect(sol.oopComboEv[0]!).toBeGreaterThan(sol.oopComboEv[nuts.length]!);
    for (const ev of sol.ipComboEv) expect(ev).toBeGreaterThanOrEqual(-1e-9);
    expect(sol.bet).toBe(0.5);
  });

  it('rejects invalid inputs', () => {
    expect(() =>
      solveRiver({
        board: board.slice(0, 4),
        oop: nuts,
        ip: catcher,
        pot: 1,
        stack: 1,
        betFraction: 1,
      }),
    ).toThrow();
    expect(() =>
      solveRiver({ board, oop: [], ip: catcher, pot: 1, stack: 1, betFraction: 1 }),
    ).toThrow();
  });
});
