/// <reference lib="webworker" />
import type { AnalysisResult } from '@rivervanta/shared';
import {
  analyseDraws,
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
  /** Fold frequency assumed for aggression (0..1); 0 disables continuing-range modelling. */
  readonly foldEquity: number;
}

export interface LabResponse {
  readonly equity: AnalysisResult;
  readonly equityWhenCalled: AnalysisResult | null;
  readonly draws: DrawAnalysis | null;
  readonly villainCombos: readonly number[];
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

serveRpc({
  analyse(req: LabRequest): LabResponse {
    const base = {
      variant: req.variant,
      board: req.board,
      mode: req.mode,
      trials: req.trials,
      seed: req.seed,
    } as const;
    const equity = calculateEquity({ ...base, players: players(req, null) });
    const canModel =
      req.variant === 'nlhe' &&
      req.villains.length === 1 &&
      !req.villains[0]!.hand &&
      req.foldEquity > 0 &&
      req.foldEquity < 1;
    const equityWhenCalled = canModel
      ? calculateEquity({ ...base, players: players(req, 1 - req.foldEquity) })
      : null;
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
    return { equity, equityWhenCalled, draws, villainCombos };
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
