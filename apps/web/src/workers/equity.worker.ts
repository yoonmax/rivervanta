/// <reference lib="webworker" />
import type { AnalysisResult } from '@rivervanta/shared';
import {
  analyseDraws,
  expectedHandStrength,
  solveRiver,
  calculateEquity,
  parseRange,
  rangeCombos,
  strongestFraction,
  topPercentRange,
  type DrawAnalysis,
  type EquityRequest,
} from '@rivervanta/poker';
import { serveRpc } from '../lib/rpc';

export interface LabRequest {
  readonly variant: 'nlhe' | 'plo4';
  readonly hero: readonly number[];
  readonly board: readonly number[];
  readonly villains: readonly { label: string; range: string; hand: readonly number[] | null }[];
  readonly trials: number;
  readonly seed: number;
  readonly mode: 'auto' | 'exact' | 'monte-carlo';
  /** Fold frequency assumed for aggression (0..1) under the fixed model. */
  readonly foldEquity: number;
  /** `indifference`: size-dependent folds f = amount/(pot+amount); `fixed`: foldEquity for all sizes. */
  readonly foldModel: 'indifference' | 'fixed';
  readonly pot: number;
  /** Aggressive sizes (total chips the hero adds) to evaluate. */
  readonly sizes: readonly number[];
}

export interface LabResponse {
  readonly equity: AnalysisResult;
  readonly equityWhenCalled: AnalysisResult | null;
  readonly draws: DrawAnalysis | null;
  readonly villainCombos: readonly number[];
  /** Per-size fold frequency and equity against the corresponding continuing range. */
  readonly perSize: readonly { amount: number; foldEquity: number; equityWhenCalled: number }[];
}

function players(req: LabRequest, continuing: number | null): EquityRequest['players'] {
  const dead = [...req.hero, ...req.board];
  return [
    { label: 'Hero', kind: 'hand' as const, cards: req.hero },
    ...req.villains.map((v) => {
      if (v.hand) return { label: v.label, kind: 'hand' as const, cards: v.hand };
      if (req.variant === 'plo4' || /^(random|any)$/i.test(v.range.trim()))
        return { label: v.label, kind: 'random' as const };
      let combos = rangeCombos(parseRange(v.range), dead);
      if (continuing !== null) combos = strongestFraction(combos, req.board, continuing);
      return { label: v.label, kind: 'range' as const, combos };
    }),
  ];
}

export interface RiverRequest {
  readonly board: readonly number[];
  readonly hero: readonly number[];
  readonly heroRange: string;
  readonly villainRange: string;
  readonly heroPosition: 'oop' | 'ip';
  readonly pot: number;
  readonly stack: number;
  readonly betFraction: number;
}

export interface RiverResponse {
  readonly heroPosition: 'oop' | 'ip';
  /** Hero's own hand: OOP → [bet, call vs check-raise-bet]; IP → [call vs bet, bet when checked to]. */
  readonly hero: {
    readonly first: number;
    readonly second: number;
    readonly ev: number;
    readonly checkdownEv: number;
  };
  readonly buckets: readonly {
    label: string;
    oopBet: number;
    ipCall: number;
    ipBet: number;
    oopCall: number;
  }[];
  readonly exploitability: number;
  readonly iterations: number;
  readonly ms: number;
  readonly combos: { readonly hero: number; readonly villain: number };
  readonly bet: number;
}

function rangeOrRandom(text: string, dead: readonly number[]) {
  const r = /^(random|any)$/i.test(text.trim()) ? parseRange('top 100%') : parseRange(text);
  return rangeCombos(r, dead);
}

serveRpc({
  river(req: RiverRequest): RiverResponse {
    const heroCombo = {
      c1: Math.max(req.hero[0]!, req.hero[1]!),
      c2: Math.min(req.hero[0]!, req.hero[1]!),
      weight: 1,
    };
    let heroRange = rangeOrRandom(req.heroRange, req.board);
    if (!heroRange.some((c) => c.c1 === heroCombo.c1 && c.c2 === heroCombo.c2))
      heroRange = [...heroRange, heroCombo];
    const villain = rangeOrRandom(req.villainRange, req.board);
    if (villain.length === 0) throw new Error('Villain range is empty on this board');
    const oop = req.heroPosition === 'oop' ? heroRange : villain;
    const ip = req.heroPosition === 'oop' ? villain : heroRange;
    // Adaptive iteration budget (~3·10⁸ pair updates) keeps the worker responsive on phones.
    const iterations = Math.max(
      150,
      Math.min(2000, Math.floor(3e8 / (oop.length * ip.length * 8))),
    );
    const sol = solveRiver({
      board: req.board,
      oop,
      ip,
      pot: req.pot,
      stack: req.stack,
      betFraction: req.betFraction,
      iterations,
    });
    const idxIn = (list: readonly { c1: number; c2: number }[]) =>
      list.findIndex((c) => c.c1 === heroCombo.c1 && c.c2 === heroCombo.c2);
    const hi = idxIn(req.heroPosition === 'oop' ? sol.oop : sol.ip);
    const first = req.heroPosition === 'oop' ? sol.oopBet[hi]! : sol.ipCall[hi]!;
    const second = req.heroPosition === 'oop' ? sol.oopCall[hi]! : sol.ipBet[hi]!;
    const ev = req.heroPosition === 'oop' ? sol.oopComboEv[hi]! : sol.ipComboEv[hi]!;
    // Check-down EV for comparison: hero's showdown equity versus the villain range × pot.
    const checkdown =
      calculateEquity({
        players: [
          { label: 'Hero', kind: 'hand', cards: req.hero },
          { label: 'Villain', kind: 'range', combos: villain },
        ],
        board: req.board,
        mode: 'exact',
      }).players[0]!.equity * req.pot;
    // Strategy summary by hand-strength quintile (equity vs a random hand on this river).
    const bucketize = (list: readonly { c1: number; c2: number; weight: number }[]) => {
      const ehs = expectedHandStrength(
        list.map((c) => ({ ...c })),
        req.board,
        1,
      );
      return list.map((_, i) => Math.min(4, Math.floor(ehs[i]! * 5)));
    };
    const bo = bucketize(sol.oop);
    const bi = bucketize(sol.ip);
    const labels = ['0–20%', '20–40%', '40–60%', '60–80%', '80–100%'];
    const buckets = labels.map((label, b) => {
      const avg = (arr: Float64Array, idx: number[], list: readonly { weight: number }[]) => {
        let s = 0;
        let w = 0;
        idx.forEach((bk, i) => {
          if (bk === b) {
            s += arr[i]! * list[i]!.weight;
            w += list[i]!.weight;
          }
        });
        return w > 0 ? s / w : NaN;
      };
      return {
        label,
        oopBet: avg(sol.oopBet, bo, sol.oop),
        oopCall: avg(sol.oopCall, bo, sol.oop),
        ipCall: avg(sol.ipCall, bi, sol.ip),
        ipBet: avg(sol.ipBet, bi, sol.ip),
      };
    });
    return {
      heroPosition: req.heroPosition,
      hero: { first, second, ev, checkdownEv: checkdown },
      buckets,
      exploitability: sol.exploitability,
      iterations: sol.iterations,
      ms: sol.ms,
      combos: { hero: heroRange.length, villain: villain.length },
      bet: sol.bet,
    };
  },
  analyse(req: LabRequest): LabResponse {
    const base = {
      variant: req.variant,
      board: req.board,
      mode: req.mode,
      trials: req.trials,
      seed: req.seed,
    } as const;
    const equity = calculateEquity({ ...base, players: players(req, null) });
    const canModel = req.variant === 'nlhe' && req.villains.length === 1 && !req.villains[0]!.hand;
    const equityWhenCalled =
      canModel && req.foldEquity > 0 && req.foldEquity < 1
        ? calculateEquity({ ...base, players: players(req, 1 - req.foldEquity) })
        : null;
    const perSize: { amount: number; foldEquity: number; equityWhenCalled: number }[] = [];
    if (canModel) {
      const v = req.villains[0]!;
      const dead = [...req.hero, ...req.board];
      const all = rangeCombos(
        /^(random|any)$/i.test(v.range.trim()) ? topPercentRange(100) : parseRange(v.range),
        dead,
      );
      // Strength ranking computed once and shared by every size's continuing range.
      const scores = req.board.length >= 3 ? expectedHandStrength(all, req.board) : undefined;
      for (const amount of req.sizes) {
        const f = req.foldModel === 'fixed' ? req.foldEquity : amount / (req.pot + amount);
        const continuing = strongestFraction(all, req.board, 1 - f, scores);
        if (continuing.length === 0) continue;
        const eq = calculateEquity({
          ...base,
          players: [
            { label: 'Hero', kind: 'hand', cards: req.hero },
            { label: v.label, kind: 'range', combos: continuing },
          ],
        });
        perSize.push({ amount, foldEquity: f, equityWhenCalled: eq.players[0]!.equity });
      }
    }
    const draws =
      req.variant === 'nlhe' && (req.board.length === 3 || req.board.length === 4)
        ? analyseDraws(req.hero, req.board)
        : null;
    const villainCombos = req.villains.map((v) =>
      v.hand
        ? 1
        : req.variant === 'plo4'
          ? 0
          : rangeCombos(parseRange(v.range), [...req.hero, ...req.board]).length,
    );
    return { equity, equityWhenCalled, draws, villainCombos, perSize };
  },
  sensitivity(req: {
    hero: readonly number[];
    board: readonly number[];
    percents: readonly number[];
    seed: number;
    trials: number;
  }): { percent: number; equity: number; se: number; method: string }[] {
    return req.percents.map((percent) => {
      const combos = rangeCombos(topPercentRange(percent), [...req.hero, ...req.board]);
      const r = calculateEquity({
        players: [
          { label: 'Hero', kind: 'hand', cards: req.hero },
          { label: 'Villain', kind: 'range', combos },
        ],
        board: req.board,
        trials: req.trials,
        seed: req.seed,
        maxExactEvaluations: 600_000,
      });
      return {
        percent,
        equity: r.players[0]!.equity,
        se: r.players[0]!.standardError,
        method: r.method,
      };
    });
  },
});
