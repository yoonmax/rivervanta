/**
 * Pot odds and expected-value arithmetic under explicitly stated assumptions.
 *
 * All amounts are in chips (or big blinds — the unit only has to be consistent).
 * `pot` always means the pot *before* the hero acts, including any bet the hero faces.
 */

export interface PotOdds {
  /** Equity needed for a call to break even at showdown: toCall / (pot + toCall). */
  readonly requiredEquity: number;
  /** Odds expressed as "pot : call", e.g. 3 for 3:1. */
  readonly ratio: number;
}

export function potOdds(pot: number, toCall: number): PotOdds {
  if (pot < 0 || toCall < 0) throw new RangeError('Pot and call amounts must be non-negative');
  if (toCall === 0) return { requiredEquity: 0, ratio: Number.POSITIVE_INFINITY };
  return { requiredEquity: toCall / (pot + toCall), ratio: pot / toCall };
}

/**
 * Minimum defence frequency against a bet of `bet` into `potBeforeBet`: the fraction of
 * hands a defender must continue with to stop any two cards bluffing profitably.
 */
export function minimumDefenceFrequency(potBeforeBet: number, bet: number): number {
  if (bet <= 0) return 1;
  return potBeforeBet / (potBeforeBet + bet);
}

/** Fold frequency a zero-equity bet of `bet` into `pot` needs to break even. */
export function breakevenFoldFrequency(pot: number, bet: number): number {
  if (bet <= 0) return 0;
  return bet / (pot + bet);
}

/**
 * EV of calling relative to folding, assuming the hand goes to showdown with no further
 * betting: EV = equity·(pot + toCall) − toCall.
 */
export function callEV(pot: number, toCall: number, equity: number): number {
  return equity * (pot + toCall) - toCall;
}

export interface AggressiveEVInput {
  /** Pot before the hero acts (includes any bet faced). */
  readonly pot: number;
  /** Amount the hero faces (0 when first to act). */
  readonly toCall: number;
  /** Total chips the hero adds with the bet or raise (must exceed toCall). */
  readonly amount: number;
  /** Probability the opponent folds immediately. */
  readonly foldEquity: number;
  /** Hero's equity against the opponent's continuing range. */
  readonly equityWhenCalled: number;
}

/**
 * EV of a bet or raise relative to folding, with one opponent who either folds or calls
 * (no re-raise) and showdown with no further betting:
 *   EV = f·pot + (1−f)·(e·(pot + amount + (amount − toCall)) − amount)
 */
export function aggressiveEV(input: AggressiveEVInput): number {
  const { pot, toCall, amount, foldEquity: f, equityWhenCalled: e } = input;
  if (amount <= toCall) throw new RangeError('Bet/raise amount must exceed the amount to call');
  const opponentCall = amount - toCall;
  const finalPot = pot + amount + opponentCall;
  return f * pot + (1 - f) * (e * finalPot - amount);
}

export interface DecisionOption {
  readonly id: string;
  readonly label: string;
  readonly ev: number;
  readonly detail: string;
}

export interface DecisionComparisonInput {
  readonly pot: number;
  readonly toCall: number;
  readonly heroStack: number;
  /** Equity versus the opponent's full range (used for calls). */
  readonly equity: number;
  /** Candidate bet/raise sizes as total chips added by the hero. */
  readonly sizes: readonly number[];
  readonly foldEquity: number;
  /** Equity versus the continuing range; defaults to `equity` when omitted. */
  readonly equityWhenCalled?: number;
  /**
   * Optional per-size assumptions (overrides `foldEquity`/`equityWhenCalled` for that size),
   * e.g. from the size-dependent indifference model.
   */
  readonly perSize?: readonly {
    readonly amount: number;
    readonly foldEquity: number;
    readonly equityWhenCalled: number;
  }[];
  /** Short description of how fold frequencies were chosen (shown in assumptions). */
  readonly foldModel?: string;
}

/**
 * Indifference ("minimum defence") fold frequency for an aggressive action that adds
 * `amount` chips to a pot of `pot`: the opponent folds exactly often enough to make a
 * zero-equity bluff break even, f = amount / (pot + amount).
 */
export function indifferenceFoldFrequency(pot: number, amount: number): number {
  return breakevenFoldFrequency(pot, amount);
}

export interface DecisionComparison {
  readonly options: readonly DecisionOption[];
  readonly best: DecisionOption;
  readonly assumptions: readonly string[];
}

/**
 * Compares fold / check-or-call / bet-or-raise options under a deliberately simple
 * one-street model. This is a teaching aid, not a game-theoretic solution.
 */
export function compareDecisions(input: DecisionComparisonInput): DecisionComparison {
  const { pot, toCall, heroStack, equity, foldEquity } = input;
  const eCalled = input.equityWhenCalled ?? equity;
  const options: DecisionOption[] = [];
  const effectiveCall = Math.min(toCall, heroStack);
  if (toCall > 0) {
    options.push({
      id: 'fold',
      label: 'Fold',
      ev: 0,
      detail: 'Baseline: forfeits the pot, invests nothing further.',
    });
    options.push({
      id: 'call',
      label: `Call ${round(effectiveCall)}`,
      ev: callEV(pot, effectiveCall, equity),
      detail: `Needs ${(potOdds(pot, effectiveCall).requiredEquity * 100).toFixed(1)}% equity; has ${(equity * 100).toFixed(1)}%.`,
    });
  } else {
    options.push({
      id: 'check',
      label: 'Check',
      ev: equity * pot,
      detail: 'Assumes the hand is checked down: realises raw equity in the current pot.',
    });
  }
  for (const size of input.sizes) {
    const amount = Math.min(size, heroStack);
    if (amount <= toCall) continue;
    const ps = input.perSize?.find((x) => Math.abs(x.amount - amount) < 1e-9);
    const f = ps?.foldEquity ?? foldEquity;
    const e = ps?.equityWhenCalled ?? eCalled;
    const ev = aggressiveEV({ pot, toCall, amount, foldEquity: f, equityWhenCalled: e });
    const label = toCall > 0 ? `Raise +${round(amount)}` : `Bet ${round(amount)}`;
    options.push({
      id: `aggr-${amount}`,
      label: amount >= heroStack ? `${label} (all-in)` : label,
      ev,
      detail: `Folds ${(f * 100).toFixed(0)}%, equity when called ${(e * 100).toFixed(1)}%. Break-even fold rate for a pure bluff: ${(breakevenFoldFrequency(pot, amount) * 100).toFixed(1)}%.`,
    });
  }
  // Checking EV is measured on the same "relative to giving up now" baseline as betting.
  const best = options.reduce((a, b) => (b.ev > a.ev + 1e-12 ? b : a));
  return {
    options,
    best,
    assumptions: [
      'One opponent; they either fold immediately or call — no re-raises are modelled.',
      'After the decision the hand goes to showdown with no further betting.',
      'EVs are measured relative to folding now (chips already in the pot are sunk).',
      input.foldModel ??
        'Fold equity and equity-when-called are user assumptions, not observed frequencies.',
      'Higher EV under this model does not imply a game-theoretically optimal action.',
    ],
  };
}

function round(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}
