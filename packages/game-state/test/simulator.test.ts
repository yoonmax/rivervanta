import { describe, expect, it } from 'vitest';
import {
  IllegalActionError,
  advanceBots,
  applyAction,
  chipsConserved,
  completedHandFromSimulation,
  createHand,
  legalActions,
} from '../src';
import { CompletedHandSchema } from '@rivervanta/shared';

const players = (stacks: number[]) =>
  stacks.map((stack, i) => ({ label: i === 0 ? 'Hero' : `Bot ${i}`, stack, isHero: i === 0 }));

describe('NLHE simulator', () => {
  it('posts blinds and deals two distinct cards to each player', () => {
    const s = createHand({
      seed: 1,
      players: players([200, 200, 200]),
      dealerSeat: 0,
      smallBlind: 1,
      bigBlind: 2,
    });
    expect(s.pot).toBe(3);
    const all = s.holeInts.flat();
    expect(all).toHaveLength(6);
    expect(new Set(all).size).toBe(6);
    // 3-handed: dealer 0, SB 1, BB 2, first to act is the dealer.
    expect(s.toAct).toBe(0);
  });

  it('heads-up: dealer posts the small blind and acts first preflop', () => {
    const s = createHand({
      seed: 2,
      players: players([100, 100]),
      dealerSeat: 1,
      smallBlind: 1,
      bigBlind: 2,
    });
    expect(s.actions[0]).toMatchObject({ seat: 1, type: 'post-small-blind' });
    expect(s.toAct).toBe(1);
  });

  it('enforces minimum raises and rejects illegal actions', () => {
    const s = createHand({
      seed: 3,
      players: players([200, 200, 200]),
      dealerSeat: 0,
      smallBlind: 1,
      bigBlind: 2,
    });
    const legal = legalActions(s)!;
    expect(legal.minTo).toBe(4);
    expect(() => applyAction(s, { type: 'check' })).toThrow(IllegalActionError);
    expect(() => applyAction(s, { type: 'raise', to: 3 })).toThrow(/Minimum/);
    const s2 = applyAction(s, { type: 'raise', to: 10 });
    expect(legalActions(s2)!.minTo).toBe(18);
  });

  it('ends the hand when everyone folds and awards the pot', () => {
    let s = createHand({
      seed: 4,
      players: players([200, 200, 200]),
      dealerSeat: 0,
      smallBlind: 1,
      bigBlind: 2,
    });
    s = applyAction(s, { type: 'fold' });
    s = applyAction(s, { type: 'fold' });
    expect(s.isComplete).toBe(true);
    expect(s.winners).toEqual([{ seat: 2, amount: 3, handLabel: null }]);
    expect(s.players[2]!.stack).toBe(201);
    expect(chipsConserved(s)).toBe(true);
  });

  it('builds side pots correctly with a short all-in', () => {
    let s = createHand({
      seed: 11,
      players: players([20, 200, 200]),
      dealerSeat: 0,
      smallBlind: 1,
      bigBlind: 2,
    });
    s = applyAction(s, { type: 'raise', to: 20 }); // seat 0 all-in 20
    s = applyAction(s, { type: 'raise', to: 60 }); // seat 1
    s = applyAction(s, { type: 'call' }); // seat 2
    // Postflop the two deep stacks check it down.
    while (!s.isComplete)
      s = applyAction(s, legalActions(s)!.canCheck ? { type: 'check' } : { type: 'call' });
    expect(chipsConserved(s)).toBe(true);
    const total = s.winners.reduce((a, w) => a + w.amount, 0);
    expect(total).toBe(20 * 3 + 40 * 2);
    // The short stack can win at most the main pot.
    const short = s.winners.find((w) => w.seat === 0);
    if (short) expect(short.amount).toBeLessThanOrEqual(60);
  });

  it('runs out the board automatically when all players are all-in', () => {
    let s = createHand({
      seed: 5,
      players: players([50, 50]),
      dealerSeat: 0,
      smallBlind: 1,
      bigBlind: 2,
    });
    s = applyAction(s, { type: 'raise', to: 50 });
    s = applyAction(s, { type: 'call' });
    expect(s.isComplete).toBe(true);
    expect(s.board).toHaveLength(5);
    expect(s.street).toBe('showdown');
    expect(chipsConserved(s)).toBe(true);
  });

  it('is deterministic for a seed and conserves chips across many bot-played hands', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const a = advanceBots(
        createHand({
          seed,
          players: players([300, 250, 400, 120, 90, 500]),
          dealerSeat: seed % 6,
          smallBlind: 1,
          bigBlind: 2,
        }),
        null,
      );
      const b = advanceBots(
        createHand({
          seed,
          players: players([300, 250, 400, 120, 90, 500]),
          dealerSeat: seed % 6,
          smallBlind: 1,
          bigBlind: 2,
        }),
        null,
      );
      expect(a.isComplete).toBe(true);
      expect(chipsConserved(a)).toBe(true);
      expect(a.players.map((p) => p.stack)).toEqual(b.players.map((p) => p.stack));
      expect(CompletedHandSchema.safeParse(completedHandFromSimulation(a)).success).toBe(true);
    }
  });
});
