import {
  createRng,
  type AnalysisResult,
  type EquityPlayerResult,
  type Rng,
} from '@rivervanta/shared';
import { evaluateInts, evaluateOmahaInts } from './evaluator';
import type { Combo } from './range';

/**
 * Equity engine: exact enumeration where tractable, seeded Monte Carlo otherwise.
 *
 * Definitions
 *  - win  : probability the player holds the single best hand at showdown;
 *  - tie  : probability the player shares the best hand with at least one other player;
 *  - equity: expected share of the pot = win + Σ P(tie with k others)/(k+1).
 * Equity is a showdown quantity. It ignores future betting and therefore does not by
 * itself determine the best action.
 */

export type EquityPlayerInput =
  | { readonly label: string; readonly kind: 'hand'; readonly cards: readonly number[] }
  | { readonly label: string; readonly kind: 'range'; readonly combos: readonly Combo[] }
  | { readonly label: string; readonly kind: 'random' };

export interface EquityRequest {
  readonly variant?: 'nlhe' | 'plo4';
  readonly players: readonly EquityPlayerInput[];
  readonly board?: readonly number[];
  readonly dead?: readonly number[];
  readonly mode?: 'auto' | 'exact' | 'monte-carlo';
  /** Monte Carlo trials (default 50 000). */
  readonly trials?: number;
  readonly seed?: number;
  /** Upper bound of hand evaluations allowed for exact enumeration in `auto` mode. */
  readonly maxExactEvaluations?: number;
}

export class EquityInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EquityInputError';
  }
}

const DEFAULT_TRIALS = 50_000;
const DEFAULT_MAX_EXACT = 3_000_000;

function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

function validate(req: EquityRequest): void {
  const variant = req.variant ?? 'nlhe';
  const holeCount = variant === 'plo4' ? 4 : 2;
  if (req.players.length < 2) throw new EquityInputError('At least two players are required');
  if (req.players.length > 10) throw new EquityInputError('At most ten players are supported');
  const board = req.board ?? [];
  if (board.length > 5 || board.length === 1 || board.length === 2) {
    throw new EquityInputError(`Board must contain 0, 3, 4 or 5 cards (received ${board.length})`);
  }
  const seen = new Set<number>();
  const add = (c: number, where: string): void => {
    if (!Number.isInteger(c) || c < 0 || c > 51)
      throw new EquityInputError(`Invalid card in ${where}`);
    if (seen.has(c)) throw new EquityInputError(`Duplicate card detected in ${where}`);
    seen.add(c);
  };
  board.forEach((c) => add(c, 'board'));
  (req.dead ?? []).forEach((c) => add(c, 'dead cards'));
  for (const p of req.players) {
    if (p.kind === 'hand') {
      if (p.cards.length !== holeCount) {
        throw new EquityInputError(`${p.label} must hold exactly ${holeCount} cards`);
      }
      p.cards.forEach((c) => add(c, p.label));
    }
    if (p.kind === 'range') {
      if (variant !== 'nlhe') throw new EquityInputError('Ranges are only supported for Hold’em');
      if (p.combos.length === 0) throw new EquityInputError(`${p.label} has an empty range`);
    }
  }
  if (variant === 'plo4' && req.players.some((p) => p.kind === 'range')) {
    throw new EquityInputError('Ranges are only supported for Hold’em');
  }
}

interface Accumulator {
  win: Float64Array;
  tie: Float64Array;
  share: Float64Array;
  shareSq: Float64Array;
  weight: number;
  samples: number;
}

function makeAcc(n: number): Accumulator {
  return {
    win: new Float64Array(n),
    tie: new Float64Array(n),
    share: new Float64Array(n),
    shareSq: new Float64Array(n),
    weight: 0,
    samples: 0,
  };
}

const scratch7 = new Int32Array(7);

function scoreShowdown(
  holes: readonly (readonly number[])[],
  board: readonly number[],
  variant: 'nlhe' | 'plo4',
  values: Int32Array,
): void {
  for (let p = 0; p < holes.length; p++) {
    const h = holes[p]!;
    if (variant === 'plo4') {
      values[p] = evaluateOmahaInts(h, board);
    } else {
      scratch7[0] = h[0]!;
      scratch7[1] = h[1]!;
      for (let i = 0; i < board.length; i++) scratch7[2 + i] = board[i]!;
      values[p] = evaluateInts(scratch7, 2 + board.length);
    }
  }
}

function accumulate(acc: Accumulator, values: Int32Array, n: number, w: number): void {
  let best = -1;
  let winners = 0;
  for (let p = 0; p < n; p++) {
    const v = values[p]!;
    if (v > best) {
      best = v;
      winners = 1;
    } else if (v === best) winners++;
  }
  for (let p = 0; p < n; p++) {
    let s = 0;
    if (values[p] === best) {
      if (winners === 1) acc.win[p]! += w;
      else acc.tie[p]! += w;
      s = 1 / winners;
    }
    acc.share[p]! += s * w;
    acc.shareSq[p]! += s * s * w;
  }
  acc.weight += w;
  acc.samples++;
}

/** Estimates the number of evaluations exact enumeration would need (upper bound). */
export function estimateExactWork(req: EquityRequest): number {
  const board = req.board ?? [];
  const holeCount = (req.variant ?? 'nlhe') === 'plo4' ? 4 : 2;
  let known = board.length + (req.dead?.length ?? 0);
  let assignments = 1;
  for (const p of req.players) {
    if (p.kind === 'hand') known += p.cards.length;
    else if (p.kind === 'range') assignments *= p.combos.length;
    else assignments *= choose(52 - known, holeCount);
  }
  const unknownHoles = req.players.filter((p) => p.kind !== 'hand').length * holeCount;
  const boards = choose(52 - known - unknownHoles, 5 - board.length);
  return assignments * boards * req.players.length;
}

function finalise(
  acc: Accumulator,
  req: EquityRequest,
  method: 'exact' | 'monte-carlo',
  seed: number | null,
  start: number,
): AnalysisResult {
  const n = req.players.length;
  const players: EquityPlayerResult[] = req.players.map((p, i) => {
    const w = acc.weight || 1;
    const mean = acc.share[i]! / w;
    const variance = Math.max(0, acc.shareSq[i]! / w - mean * mean);
    return {
      label: p.label,
      win: acc.win[i]! / w,
      tie: acc.tie[i]! / w,
      lose: Math.max(0, 1 - acc.win[i]! / w - acc.tie[i]! / w),
      equity: mean,
      standardError: method === 'exact' ? 0 : Math.sqrt(variance / Math.max(1, acc.samples)),
    };
  });
  const assumptions = [
    'Equity is the expected share of the pot if all listed players reach showdown with no further betting.',
    'Unknown cards are dealt uniformly from the remaining deck.',
  ];
  if (req.players.some((p) => p.kind === 'range')) {
    assumptions.push(
      'Range combos are sampled in proportion to their weights after removing card conflicts.',
    );
  }
  if (method === 'monte-carlo') {
    assumptions.push(
      `Monte Carlo estimate; standard errors are reported per player (n=${acc.samples}).`,
    );
  }
  if (n > 2) assumptions.push('Multi-way: ties are split evenly among tied players.');
  return {
    kind: 'equity',
    variant: req.variant ?? 'nlhe',
    method,
    trials: acc.samples,
    seed,
    players,
    durationMs: now() - start,
    assumptions,
  };
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/** Computes equities. Throws `EquityInputError` for invalid input. */
export function calculateEquity(req: EquityRequest): AnalysisResult {
  validate(req);
  const start = now();
  const mode = req.mode ?? 'auto';
  const work = estimateExactWork(req);
  const useExact =
    mode === 'exact' || (mode === 'auto' && work <= (req.maxExactEvaluations ?? DEFAULT_MAX_EXACT));
  if (useExact) return finalise(enumerateExact(req), req, 'exact', null, start);
  const seed = req.seed ?? 0x5eed;
  return finalise(monteCarlo(req, createRng(seed)), req, 'monte-carlo', seed, start);
}

function holeCandidates(p: EquityPlayerInput, holeCount: number, used: Uint8Array): Combo[] {
  if (p.kind === 'range') return p.combos.filter((c) => !used[c.c1] && !used[c.c2]);
  if (p.kind === 'random') {
    if (holeCount !== 2)
      throw new EquityInputError('Exact enumeration of random Omaha hands is not supported');
    const out: Combo[] = [];
    for (let a = 51; a >= 0; a--) {
      if (used[a]) continue;
      for (let b = a - 1; b >= 0; b--) if (!used[b]) out.push({ c1: a, c2: b, weight: 1 });
    }
    return out;
  }
  return [];
}

function enumerateExact(req: EquityRequest): Accumulator {
  const variant = req.variant ?? 'nlhe';
  const holeCount = variant === 'plo4' ? 4 : 2;
  const n = req.players.length;
  const board = [...(req.board ?? [])];
  const acc = makeAcc(n);
  const used = new Uint8Array(52);
  board.forEach((c) => (used[c] = 1));
  (req.dead ?? []).forEach((c) => (used[c] = 1));
  const holes: number[][] = req.players.map((p) => (p.kind === 'hand' ? [...p.cards] : []));
  holes.forEach((h) => h.forEach((c) => (used[c] = 1)));
  const values = new Int32Array(n);
  const need = 5 - board.length;
  const fullBoard = new Array<number>(5);
  board.forEach((c, i) => (fullBoard[i] = c));

  const enumerateBoards = (weight: number): void => {
    const remaining: number[] = [];
    for (let c = 0; c < 52; c++) if (!used[c]) remaining.push(c);
    const m = remaining.length;
    const rec = (start: number, depth: number): void => {
      if (depth === need) {
        scoreShowdown(holes, fullBoard, variant, values);
        accumulate(acc, values, n, weight);
        return;
      }
      for (let i = start; i <= m - (need - depth); i++) {
        fullBoard[board.length + depth] = remaining[i]!;
        rec(i + 1, depth + 1);
      }
    };
    rec(0, 0);
  };

  const assign = (p: number, weight: number): void => {
    if (p === n) {
      enumerateBoards(weight);
      return;
    }
    const player = req.players[p]!;
    if (player.kind === 'hand') {
      assign(p + 1, weight);
      return;
    }
    for (const combo of holeCandidates(player, holeCount, used)) {
      used[combo.c1] = 1;
      used[combo.c2] = 1;
      holes[p] = [combo.c1, combo.c2];
      assign(p + 1, weight * combo.weight);
      used[combo.c1] = 0;
      used[combo.c2] = 0;
    }
  };
  assign(0, 1);
  if (acc.weight === 0)
    throw new EquityInputError('No valid card assignment exists for these ranges');
  return acc;
}

interface Sampler {
  readonly combos: readonly Combo[];
  readonly cumulative: Float64Array;
  readonly total: number;
}

function makeSampler(combos: readonly Combo[]): Sampler {
  const cumulative = new Float64Array(combos.length);
  let total = 0;
  combos.forEach((c, i) => {
    total += c.weight;
    cumulative[i] = total;
  });
  return { combos, cumulative, total };
}

function sampleCombo(s: Sampler, rng: Rng): Combo {
  const x = rng.next() * s.total;
  let lo = 0;
  let hi = s.cumulative.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (s.cumulative[mid]! > x) hi = mid;
    else lo = mid + 1;
  }
  return s.combos[lo]!;
}

function monteCarlo(req: EquityRequest, rng: Rng): Accumulator {
  const variant = req.variant ?? 'nlhe';
  const holeCount = variant === 'plo4' ? 4 : 2;
  const n = req.players.length;
  const trials = Math.max(1, Math.floor(req.trials ?? DEFAULT_TRIALS));
  const board = req.board ?? [];
  const acc = makeAcc(n);
  const baseUsed = new Uint8Array(52);
  board.forEach((c) => (baseUsed[c] = 1));
  (req.dead ?? []).forEach((c) => (baseUsed[c] = 1));
  req.players.forEach((p) => p.kind === 'hand' && p.cards.forEach((c) => (baseUsed[c] = 1)));

  const samplers = req.players.map((p) =>
    p.kind === 'range'
      ? makeSampler(p.combos.filter((c) => !baseUsed[c.c1] && !baseUsed[c.c2]))
      : null,
  );
  samplers.forEach((s, i) => {
    if (s && s.combos.length === 0) {
      throw new EquityInputError(
        `${req.players[i]!.label}'s range is empty after removing known cards`,
      );
    }
  });

  const used = new Uint8Array(52);
  const holes: number[][] = req.players.map(() => new Array<number>(holeCount));
  const fullBoard = new Array<number>(5);
  const values = new Int32Array(n);
  let attempts = 0;
  const maxAttempts = trials * 200;

  const drawCard = (): number => {
    for (;;) {
      const c = rng.int(52);
      if (!used[c]) {
        used[c] = 1;
        return c;
      }
    }
  };

  let done = 0;
  outer: while (done < trials) {
    if (++attempts > maxAttempts) {
      throw new EquityInputError(
        'Ranges conflict too often to sample; check for overlapping combos',
      );
    }
    used.set(baseUsed);
    for (let p = 0; p < n; p++) {
      const player = req.players[p]!;
      if (player.kind === 'hand') {
        for (let i = 0; i < holeCount; i++) holes[p]![i] = player.cards[i]!;
      } else if (player.kind === 'range') {
        const combo = sampleCombo(samplers[p]!, rng);
        if (used[combo.c1] || used[combo.c2]) continue outer; // rejection keeps sampling unbiased
        used[combo.c1] = 1;
        used[combo.c2] = 1;
        holes[p]![0] = combo.c1;
        holes[p]![1] = combo.c2;
      }
    }
    for (let p = 0; p < n; p++) {
      if (req.players[p]!.kind === 'random')
        for (let i = 0; i < holeCount; i++) holes[p]![i] = drawCard();
    }
    for (let i = 0; i < board.length; i++) fullBoard[i] = board[i]!;
    for (let i = board.length; i < 5; i++) fullBoard[i] = drawCard();
    scoreShowdown(holes, fullBoard, variant, values);
    accumulate(acc, values, n, 1);
    done++;
  }
  return acc;
}
