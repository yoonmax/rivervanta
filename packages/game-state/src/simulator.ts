import {
  createRng,
  intToCard,
  shuffleInPlace,
  type BettingStreet,
  type HandAction,
  type SimulationPlayer,
  type SimulationState,
} from '@rivervanta/shared';
import { calculateEquity, describeHandValue, evaluateInts } from '@rivervanta/poker';

/**
 * Deterministic No-Limit Hold'em engine for the controlled Simulation Lab.
 * Chips are integers. Rules implemented: blinds (heads-up dealer posts the small blind),
 * minimum bet/raise sizes, incomplete all-in raises that do not reopen betting, side pots,
 * odd-chip allocation clockwise from the dealer, and automatic run-outs when no further
 * betting is possible.
 */

export interface EngineState extends SimulationState {
  readonly deck: readonly number[];
  readonly deckIndex: number;
  readonly startingStacks: readonly number[];
  /** Highest bet level reached by a full bet/raise this street. */
  readonly fullBetLevel: number;
  /** fullBetLevel at each seat's last voluntary action this street (−1 = not acted). */
  readonly actedLevel: readonly number[];
  readonly holeInts: readonly (readonly number[])[];
  readonly boardInts: readonly number[];
}

export interface NewHandConfig {
  readonly seed: number;
  readonly handNumber?: number;
  readonly players: readonly {
    readonly label: string;
    readonly stack: number;
    readonly isHero?: boolean;
  }[];
  readonly dealerSeat: number;
  readonly smallBlind: number;
  readonly bigBlind: number;
}

export type PlayerAction =
  | { readonly type: 'fold' }
  | { readonly type: 'check' }
  | { readonly type: 'call' }
  | { readonly type: 'bet'; readonly to: number }
  | { readonly type: 'raise'; readonly to: number };

export interface LegalActions {
  readonly seat: number;
  readonly canFold: boolean;
  readonly canCheck: boolean;
  readonly callAmount: number;
  readonly canBetOrRaise: boolean;
  readonly isBet: boolean;
  readonly minTo: number;
  readonly maxTo: number;
}

export class IllegalActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IllegalActionError';
  }
}

const STREET_ORDER: BettingStreet[] = ['preflop', 'flop', 'turn', 'river', 'showdown'];

function nextSeat(
  players: readonly SimulationPlayer[],
  from: number,
  pred: (p: SimulationPlayer) => boolean,
): number {
  const n = players.length;
  for (let k = 1; k <= n; k++) {
    const s = (from + k) % n;
    if (pred(players[s]!)) return s;
  }
  return -1;
}

const inHand = (p: SimulationPlayer): boolean => p.status === 'active' || p.status === 'all-in';
const canAct = (p: SimulationPlayer): boolean => p.status === 'active';

type MutablePlayer = { -readonly [K in keyof SimulationPlayer]: SimulationPlayer[K] };

export function createHand(cfg: NewHandConfig): EngineState {
  if (cfg.players.length < 2 || cfg.players.length > 6)
    throw new RangeError('2–6 players are supported');
  if (!(cfg.bigBlind > 0) || !(cfg.smallBlind > 0) || cfg.smallBlind > cfg.bigBlind)
    throw new RangeError('Invalid blinds');
  if (cfg.players.some((p) => !Number.isInteger(p.stack) || p.stack < 0))
    throw new RangeError('Stacks must be non-negative integers');
  const funded = cfg.players.filter((p) => p.stack > 0).length;
  if (funded < 2) throw new RangeError('At least two players need chips');
  const handNumber = cfg.handNumber ?? 1;
  const rng = createRng((cfg.seed * 1000003 + handNumber) >>> 0);
  const deck = shuffleInPlace([...Array(52).keys()], rng);

  const players: MutablePlayer[] = cfg.players.map((p, seat) => ({
    seat,
    label: p.label,
    isHero: p.isHero ?? false,
    stack: p.stack,
    committed: 0,
    streetCommitted: 0,
    holeCards: [],
    status: p.stack > 0 ? 'active' : 'sitting-out',
    hasActed: false,
  }));
  let dealer = cfg.dealerSeat % players.length;
  if (players[dealer]!.status !== 'active') dealer = nextSeat(players, dealer, canAct);
  const headsUp = funded === 2;
  const sbSeat = headsUp ? dealer : nextSeat(players, dealer, canAct);
  const bbSeat = nextSeat(players, sbSeat, canAct);
  const actions: HandAction[] = [];
  const post = (seat: number, amount: number, type: HandAction['type']): void => {
    const p = players[seat]!;
    const a = Math.min(amount, p.stack);
    p.stack -= a;
    p.committed += a;
    p.streetCommitted += a;
    if (p.stack === 0) p.status = 'all-in';
    actions.push({
      seat,
      street: 'preflop',
      type,
      amount: a,
      toAmount: p.streetCommitted,
      allIn: p.stack === 0,
      provenance: 'simulator',
    });
  };
  post(sbSeat, cfg.smallBlind, 'post-small-blind');
  post(bbSeat, cfg.bigBlind, 'post-big-blind');

  let di = 0;
  const holeInts: number[][] = players.map(() => []);
  for (let round = 0; round < 2; round++) {
    for (let k = 0; k < players.length; k++) {
      const seat = (sbSeat + k) % players.length;
      if (players[seat]!.status !== 'sitting-out') holeInts[seat]!.push(deck[di++]!);
    }
  }
  players.forEach((p, i) => (p.holeCards = holeInts[i]!.map(intToCard)));

  const currentBet = Math.max(...players.map((p) => p.streetCommitted));
  const first = nextSeat(players, bbSeat, canAct);
  const state: EngineState = {
    id: `sim-${cfg.seed}-${handNumber}`,
    variant: 'nlhe',
    seed: cfg.seed,
    handNumber,
    street: 'preflop',
    dealerSeat: dealer,
    smallBlind: cfg.smallBlind,
    bigBlind: cfg.bigBlind,
    players,
    board: [],
    pot: players.reduce((a, p) => a + p.committed, 0),
    currentBet,
    lastRaiseSize: cfg.bigBlind,
    toAct: first,
    actions,
    winners: [],
    isComplete: false,
    deck,
    deckIndex: di,
    startingStacks: cfg.players.map((p) => p.stack),
    fullBetLevel: cfg.bigBlind,
    actedLevel: players.map(() => -1),
    holeInts,
    boardInts: [],
  };
  return settle(state);
}

export function legalActions(state: EngineState): LegalActions | null {
  if (state.isComplete || state.toAct === null) return null;
  const p = state.players[state.toAct]!;
  const toCall = Math.max(0, state.currentBet - p.streetCommitted);
  const callAmount = Math.min(toCall, p.stack);
  const reopened = state.actedLevel[p.seat]! < state.fullBetLevel || !p.hasActed;
  const othersCanAct = state.players.some((o) => o.seat !== p.seat && canAct(o));
  const maxTo = p.streetCommitted + p.stack;
  const isBet = state.currentBet === 0;
  const minTo = isBet
    ? Math.min(state.bigBlind, maxTo)
    : Math.min(state.currentBet + state.lastRaiseSize, maxTo);
  return {
    seat: p.seat,
    canFold: toCall > 0,
    canCheck: toCall === 0,
    callAmount,
    canBetOrRaise: reopened && othersCanAct && p.stack > toCall,
    isBet,
    minTo,
    maxTo,
  };
}

function cloneMutable(state: EngineState): {
  players: MutablePlayer[];
  s: { -readonly [K in keyof EngineState]: EngineState[K] };
} {
  const players = state.players.map((p) => ({ ...p })) as MutablePlayer[];
  return {
    players,
    s: { ...state, players, actions: [...state.actions], actedLevel: [...state.actedLevel] },
  };
}

export function applyAction(state: EngineState, action: PlayerAction): EngineState {
  const legal = legalActions(state);
  if (!legal) throw new IllegalActionError('No action is pending');
  const { players, s } = cloneMutable(state);
  const p = players[legal.seat]!;
  const street = state.street as HandAction['street'];
  const actedLevel = s.actedLevel as number[];
  const log = (type: HandAction['type'], amount: number): void => {
    (s.actions as HandAction[]).push({
      seat: p.seat,
      street,
      type,
      amount,
      toAmount: p.streetCommitted,
      allIn: p.stack === 0,
      provenance: 'simulator',
    });
  };
  const put = (amount: number): void => {
    p.stack -= amount;
    p.committed += amount;
    p.streetCommitted += amount;
    if (p.stack === 0) p.status = 'all-in';
  };

  switch (action.type) {
    case 'fold':
      if (!legal.canFold) throw new IllegalActionError('Cannot fold when checking is free');
      p.status = 'folded';
      log('fold', 0);
      break;
    case 'check':
      if (!legal.canCheck) throw new IllegalActionError('Cannot check facing a bet');
      log('check', 0);
      break;
    case 'call':
      if (legal.callAmount <= 0) throw new IllegalActionError('Nothing to call');
      put(legal.callAmount);
      log('call', legal.callAmount);
      break;
    case 'bet':
    case 'raise': {
      if (!legal.canBetOrRaise) throw new IllegalActionError('Betting is not open to this player');
      if ((action.type === 'bet') !== legal.isBet)
        throw new IllegalActionError(legal.isBet ? 'Use bet, not raise' : 'Use raise, not bet');
      const to = Math.round(action.to);
      if (to > legal.maxTo) throw new IllegalActionError(`Maximum is ${legal.maxTo}`);
      if (to < legal.minTo && to !== legal.maxTo)
        throw new IllegalActionError(`Minimum is ${legal.minTo}`);
      const raiseSize = to - s.currentBet;
      put(to - p.streetCommitted);
      if (raiseSize >= s.lastRaiseSize) {
        s.lastRaiseSize = raiseSize;
        s.fullBetLevel = to;
      }
      s.currentBet = to;
      log(action.type, p.committed - state.players[p.seat]!.committed);
      break;
    }
  }
  p.hasActed = true;
  actedLevel[p.seat] = s.fullBetLevel;
  s.pot = players.reduce((a, q) => a + q.committed, 0);
  s.toAct = nextSeat(players, p.seat, canAct);
  return settle(s as EngineState);
}

function roundComplete(state: EngineState): boolean {
  return state.players.every(
    (p) => !canAct(p) || (p.hasActed && p.streetCommitted === state.currentBet),
  );
}

function dealStreet(state: EngineState): EngineState {
  const { players, s } = cloneMutable(state);
  const idx = STREET_ORDER.indexOf(state.street);
  const next = STREET_ORDER[idx + 1]!;
  const count = next === 'flop' ? 3 : next === 'showdown' ? 0 : 1;
  const boardInts = [...state.boardInts];
  let di = state.deckIndex;
  if (count > 0) di++; // burn card
  for (let i = 0; i < count; i++) boardInts.push(state.deck[di++]!);
  players.forEach((p) => {
    p.streetCommitted = 0;
    p.hasActed = false;
  });
  s.street = next;
  s.deckIndex = di;
  s.boardInts = boardInts;
  s.board = boardInts.map(intToCard);
  s.currentBet = 0;
  s.lastRaiseSize = state.bigBlind;
  s.fullBetLevel = 0;
  s.actedLevel = players.map(() => -1);
  s.toAct = nextSeat(players, state.dealerSeat, canAct);
  return s as EngineState;
}

/** Advances through completed rounds, run-outs and showdown. */
function settle(state: EngineState): EngineState {
  let s = state;
  for (;;) {
    const live = s.players.filter(inHand);
    if (live.length === 1) return award(s, false);
    if (!roundComplete(s)) {
      // If only one player can still act and they already match the bet, the round is over.
      const actors = s.players.filter(canAct);
      if (!(actors.length === 1 && actors[0]!.streetCommitted >= s.currentBet && live.length > 1))
        return s;
    }
    if (s.street === 'river') return award(s, true);
    s = dealStreet(s);
    if (s.street === 'showdown') return award(s, true);
    // Run out the board when at most one player can still bet.
    if (s.players.filter(canAct).length <= 1) {
      s = { ...s, toAct: null };
      while (s.street !== 'river') s = dealStreet(s);
      return award(s, true);
    }
  }
}

function award(state: EngineState, showdown: boolean): EngineState {
  const { players, s } = cloneMutable(state);
  const winners = new Map<number, { amount: number; label: string | null }>();
  const live = players.filter(inHand);
  if (!showdown || live.length === 1) {
    const w = live[0]!;
    w.stack += s.pot;
    winners.set(w.seat, { amount: s.pot, label: null });
  } else {
    const values = new Map(
      live.map((p) => [p.seat, evaluateInts([...state.holeInts[p.seat]!, ...state.boardInts])]),
    );
    const levels = [...new Set(live.map((p) => p.committed))].sort((a, b) => a - b);
    let prev = 0;
    for (const level of levels) {
      const amount = players.reduce(
        (a, p) => a + Math.max(0, Math.min(p.committed, level) - prev),
        0,
      );
      const eligible = live.filter((p) => p.committed >= level);
      const best = Math.max(...eligible.map((p) => values.get(p.seat)!));
      const tied = eligible.filter((p) => values.get(p.seat) === best);
      // Odd chips go to the first tied player clockwise from the dealer.
      tied.sort(
        (a, b) =>
          ((a.seat - state.dealerSeat + players.length - 1) % players.length) -
          ((b.seat - state.dealerSeat + players.length - 1) % players.length),
      );
      const share = Math.floor(amount / tied.length);
      let remainder = amount - share * tied.length;
      for (const t of tied) {
        const add = share + (remainder > 0 ? 1 : 0);
        if (remainder > 0) remainder--;
        t.stack += add;
        const prevW = winners.get(t.seat);
        winners.set(t.seat, {
          amount: (prevW?.amount ?? 0) + add,
          label: describeHandValue(values.get(t.seat)!),
        });
      }
      prev = level;
    }
  }
  s.winners = [...winners.entries()].map(([seat, w]) => ({
    seat,
    amount: w.amount,
    handLabel: w.label,
  }));
  s.isComplete = true;
  s.toAct = null;
  if (showdown) s.street = 'showdown';
  return s as EngineState;
}

/* ------------------------------------------------------------------ */
/* Heuristic opponents (clearly not a strategy)                         */
/* ------------------------------------------------------------------ */

export interface HeuristicDecision {
  readonly action: PlayerAction;
  readonly equity: number;
  readonly reason: string;
}

/**
 * A transparent rule-based opponent used to drive simulated betting. It estimates equity
 * against random hands and compares it with pot odds. It is intentionally simple and
 * exploitable, and must never be presented as optimal or GTO play.
 */
export function heuristicDecision(state: EngineState, seed = 0): HeuristicDecision {
  const legal = legalActions(state);
  if (!legal) throw new IllegalActionError('No action is pending');
  const me = state.players[legal.seat]!;
  const opponents = state.players.filter((p) => p.seat !== me.seat && inHand(p)).length;
  const eq = calculateEquity({
    players: [
      { label: 'me', kind: 'hand', cards: state.holeInts[me.seat]! },
      ...Array.from({ length: Math.max(1, opponents) }, (_, i) => ({
        label: `opp${i}`,
        kind: 'random' as const,
      })),
    ],
    board: state.boardInts,
    mode: 'monte-carlo',
    trials: 400,
    seed: (state.seed * 31 + state.actions.length * 7 + seed) >>> 0,
  }).players[0]!.equity;
  const rng = createRng((state.seed + state.actions.length * 977 + seed) >>> 0);
  const pot = state.pot;
  const required = legal.callAmount > 0 ? legal.callAmount / (pot + legal.callAmount) : 0;
  const strongShare = 1 / (opponents + 1) + 0.25;
  const sizeTo = (fraction: number): number => {
    const target = legal.isBet
      ? Math.round(pot * fraction)
      : Math.round(state.currentBet + (pot + legal.callAmount) * fraction);
    return Math.min(legal.maxTo, Math.max(legal.minTo, target));
  };
  if (legal.canCheck) {
    if (legal.canBetOrRaise && (eq > strongShare || rng.next() < 0.08)) {
      return {
        action: legal.isBet
          ? { type: 'bet', to: sizeTo(0.66) }
          : { type: 'raise', to: sizeTo(0.66) },
        equity: eq,
        reason: eq > strongShare ? 'value bet' : 'occasional bluff',
      };
    }
    return { action: { type: 'check' }, equity: eq, reason: 'check' };
  }
  if (legal.canBetOrRaise && eq > strongShare + 0.15) {
    return { action: { type: 'raise', to: sizeTo(0.8) }, equity: eq, reason: 'strong hand raise' };
  }
  if (eq >= required + 0.03 || rng.next() < 0.04)
    return { action: { type: 'call' }, equity: eq, reason: 'pot odds call' };
  return { action: { type: 'fold' }, equity: eq, reason: 'insufficient equity' };
}

/** Plays automated seats until the hero must act or the hand ends. */
export function advanceBots(state: EngineState, heroSeat: number | null): EngineState {
  let s = state;
  let guard = 0;
  while (!s.isComplete && s.toAct !== null && s.toAct !== heroSeat && guard++ < 200) {
    s = applyAction(s, heuristicDecision(s).action);
  }
  return s;
}

export function chipsConserved(state: EngineState): boolean {
  const start = state.startingStacks.reduce((a, b) => a + b, 0);
  const now = state.players.reduce((a, p) => a + p.stack, 0) + (state.isComplete ? 0 : state.pot);
  return start === now;
}
