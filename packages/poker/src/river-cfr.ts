import { evaluateInts } from './evaluator';
import type { Combo } from './range';

/**
 * Experimental: CFR+ solver for a simplified, constant-sum river game.
 *
 * Game (pot P already in the middle, effective stack S, one bet size B = min(fP, S)):
 *   OOP: check | bet B
 *     after bet:   IP: fold | call                       → showdown for P + 2B
 *     after check: IP: check (showdown for P) | bet B
 *                  OOP: fold | call                      → showdown for P + 2B
 * No raises. Players hold ranges of combos; card removal between the two ranges is exact.
 *
 * The output approximates an equilibrium *of this abstraction only*. Exploitability (the
 * total gain available to best responses, as a fraction of the pot) is computed exactly for
 * the returned average strategies, so convergence is measured rather than assumed.
 */

export interface RiverGameInput {
  readonly board: readonly number[];
  readonly oop: readonly Combo[];
  readonly ip: readonly Combo[];
  readonly pot: number;
  readonly stack: number;
  /** Bet size as a fraction of the pot. */
  readonly betFraction: number;
  readonly iterations?: number;
}

export interface RiverStrategy {
  /** Per OOP combo: probability of betting at the root. */
  readonly oopBet: Float64Array;
  /** Per OOP combo: probability of calling after check → IP bet. */
  readonly oopCall: Float64Array;
  /** Per IP combo: probability of calling facing a bet. */
  readonly ipCall: Float64Array;
  /** Per IP combo: probability of betting when checked to. */
  readonly ipBet: Float64Array;
}

export interface RiverSolution extends RiverStrategy {
  readonly oop: readonly Combo[];
  readonly ip: readonly Combo[];
  readonly bet: number;
  readonly iterations: number;
  /** Expected chips OOP collects from the pot (constant-sum: IP gets pot − value). */
  readonly oopValue: number;
  /** Per-combo expected value (chips from the pot) under the average strategies. */
  readonly oopComboEv: Float64Array;
  readonly ipComboEv: Float64Array;
  /** (BR_OOP + BR_IP − pot) / 2 as a fraction of the pot; 0 at an exact equilibrium. */
  readonly exploitability: number;
  readonly ms: number;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function compatible(a: Combo, b: Combo): boolean {
  return a.c1 !== b.c1 && a.c1 !== b.c2 && a.c2 !== b.c1 && a.c2 !== b.c2;
}

interface Matrices {
  readonly no: number;
  readonly ni: number;
  /** w_i * w_j for compatible pairs, else 0 (row-major OOP × IP). */
  readonly W: Float64Array;
  /** OOP share of the pot at showdown: 1, 0.5 or 0. */
  readonly S: Float64Array;
}

function build(input: RiverGameInput): Matrices {
  const board = input.board;
  const valO = input.oop.map((c) => evaluateInts([c.c1, c.c2, ...board]));
  const valI = input.ip.map((c) => evaluateInts([c.c1, c.c2, ...board]));
  const no = input.oop.length;
  const ni = input.ip.length;
  const W = new Float64Array(no * ni);
  const S = new Float64Array(no * ni);
  for (let i = 0; i < no; i++)
    for (let j = 0; j < ni; j++) {
      const k = i * ni + j;
      if (!compatible(input.oop[i]!, input.ip[j]!)) continue;
      W[k] = input.oop[i]!.weight * input.ip[j]!.weight;
      S[k] = valO[i]! > valI[j]! ? 1 : valO[i]! === valI[j]! ? 0.5 : 0;
    }
  return { no, ni, W, S };
}

function rm(pos: number, neg: number): number {
  const p = Math.max(0, pos);
  const n = Math.max(0, neg);
  return p + n > 0 ? p / (p + n) : 0.5;
}

/** Counterfactual action values for every infoset given current strategies. */
function values(m: Matrices, P: number, B: number, s: RiverStrategy) {
  const { no, ni, W, S } = m;
  const pot2 = P + 2 * B;
  const oBet = new Float64Array(no);
  const oChk = new Float64Array(no);
  const oChkCall = new Float64Array(no);
  const oChkFold = new Float64Array(no);
  const oCall = new Float64Array(no);
  const oFold = new Float64Array(no);
  const iCall = new Float64Array(ni);
  const iFold = new Float64Array(ni);
  const iBet = new Float64Array(ni);
  const iChk = new Float64Array(ni);
  for (let i = 0; i < no; i++) {
    const sb = s.oopBet[i]!;
    const sc = s.oopCall[i]!;
    for (let j = 0; j < ni; j++) {
      const k = i * ni + j;
      const w = W[k]!;
      if (w === 0) continue;
      const sh = S[k]!;
      const oShow = pot2 * sh - B; // OOP chips when a bet is called
      const iShow = pot2 * (1 - sh) - B;
      const ic = s.ipCall[j]!;
      const ib = s.ipBet[j]!;
      // OOP root.
      oBet[i]! += w * (ic * oShow + (1 - ic) * P);
      oChk[i]! += w * (ib * (sc * oShow) + (1 - ib) * P * sh);
      oChkCall[i]! += w * (ib * oShow + (1 - ib) * P * sh);
      oChkFold[i]! += w * (1 - ib) * P * sh;
      // OOP facing check-bet (reached with IP's bet probability).
      oCall[i]! += w * ib * oShow;
      // oFold contributes 0.
      // IP facing a bet (reached with OOP's bet probability).
      iCall[j]! += w * sb * iShow;
      iFold[j]! += 0;
      // IP after a check.
      iBet[j]! += w * (1 - sb) * (sc * iShow + (1 - sc) * P);
      iChk[j]! += w * (1 - sb) * P * (1 - sh);
    }
  }
  return { oBet, oChk, oChkCall, oChkFold, oCall, oFold, iCall, iFold, iBet, iChk };
}

export function solveRiver(input: RiverGameInput): RiverSolution {
  const t0 = now();
  if (input.board.length !== 5) throw new RangeError('River solver needs a five-card board');
  if (input.oop.length === 0 || input.ip.length === 0)
    throw new RangeError('Both ranges must be non-empty');
  const P = input.pot;
  const B = Math.min(input.betFraction * P, input.stack);
  if (!(P > 0) || !(B > 0)) throw new RangeError('Pot and bet must be positive');
  const iterations = input.iterations ?? 1500;
  const m = build(input);
  const { no, ni } = m;
  const cur: RiverStrategy = {
    oopBet: new Float64Array(no).fill(0.5),
    oopCall: new Float64Array(no).fill(0.5),
    ipCall: new Float64Array(ni).fill(0.5),
    ipBet: new Float64Array(ni).fill(0.5),
  };
  // Regret accumulators (CFR+: floored at zero) and linear-weighted average strategies.
  const R = {
    oB: new Float64Array(no),
    oC: new Float64Array(no),
    oCa: new Float64Array(no),
    oF: new Float64Array(no),
    iCa: new Float64Array(ni),
    iF: new Float64Array(ni),
    iB: new Float64Array(ni),
    iC: new Float64Array(ni),
  };
  const avg = {
    oopBet: new Float64Array(no),
    oopCall: new Float64Array(no),
    ipCall: new Float64Array(ni),
    ipBet: new Float64Array(ni),
  };
  const norm = {
    oopBet: new Float64Array(no),
    oopCall: new Float64Array(no),
    ipCall: new Float64Array(ni),
    ipBet: new Float64Array(ni),
  };
  // Reach weights for averaging (own reach to the infoset).
  for (let t = 1; t <= iterations; t++) {
    const v = values(m, P, B, cur);
    for (let i = 0; i < no; i++) {
      const sb = cur.oopBet[i]!;
      const ev = sb * v.oBet[i]! + (1 - sb) * v.oChk[i]!;
      R.oB[i] = Math.max(0, R.oB[i]! + v.oBet[i]! - ev);
      R.oC[i] = Math.max(0, R.oC[i]! + v.oChk[i]! - ev);
      const sc = cur.oopCall[i]!;
      const ev2 = sc * v.oCall[i]!; // fold value 0
      R.oCa[i] = Math.max(0, R.oCa[i]! + v.oCall[i]! - ev2);
      R.oF[i] = Math.max(0, R.oF[i]! - ev2);
      avg.oopBet[i]! += t * sb;
      norm.oopBet[i]! += t;
      avg.oopCall[i]! += t * (1 - sb) * sc;
      norm.oopCall[i]! += t * (1 - sb);
    }
    for (let j = 0; j < ni; j++) {
      const sc = cur.ipCall[j]!;
      const ev = sc * v.iCall[j]!;
      R.iCa[j] = Math.max(0, R.iCa[j]! + v.iCall[j]! - ev);
      R.iF[j] = Math.max(0, R.iF[j]! - ev);
      const sb = cur.ipBet[j]!;
      const ev2 = sb * v.iBet[j]! + (1 - sb) * v.iChk[j]!;
      R.iB[j] = Math.max(0, R.iB[j]! + v.iBet[j]! - ev2);
      R.iC[j] = Math.max(0, R.iC[j]! + v.iChk[j]! - ev2);
      avg.ipCall[j]! += t * sc;
      norm.ipCall[j]! += t;
      avg.ipBet[j]! += t * sb;
      norm.ipBet[j]! += t;
    }
    for (let i = 0; i < no; i++) {
      cur.oopBet[i] = rm(R.oB[i]!, R.oC[i]!);
      cur.oopCall[i] = rm(R.oCa[i]!, R.oF[i]!);
    }
    for (let j = 0; j < ni; j++) {
      cur.ipCall[j] = rm(R.iCa[j]!, R.iF[j]!);
      cur.ipBet[j] = rm(R.iB[j]!, R.iC[j]!);
    }
  }
  const strat: RiverStrategy = {
    oopBet: avg.oopBet.map((x, i) => x / norm.oopBet[i]!),
    oopCall: avg.oopCall.map((x, i) => (norm.oopCall[i]! > 0 ? x / norm.oopCall[i]! : 0.5)),
    ipCall: avg.ipCall.map((x, j) => x / norm.ipCall[j]!),
    ipBet: avg.ipBet.map((x, j) => x / norm.ipBet[j]!),
  };
  const v = values(m, P, B, strat);
  const oopComboEv = new Float64Array(no);
  const ipComboEv = new Float64Array(ni);
  // Per-combo EVs normalised by the combo's compatible opponent mass.
  const massO = new Float64Array(no);
  const massI = new Float64Array(ni);
  for (let i = 0; i < no; i++)
    for (let j = 0; j < ni; j++) {
      massO[i]! += m.W[i * ni + j]!;
      massI[j]! += m.W[i * ni + j]!;
    }
  let total = 0;
  let mass = 0;
  let brO = 0;
  let brI = 0;
  for (let i = 0; i < no; i++) {
    const sb = strat.oopBet[i]!;
    const sc = strat.oopCall[i]!;
    const chkVal = v.oChk[i]!; // uses sc inside
    const ev = sb * v.oBet[i]! + (1 - sb) * chkVal;
    oopComboEv[i] = massO[i]! > 0 ? ev / massO[i]! : 0;
    total += ev;
    mass += massO[i]!;
    // Best response for OOP: best root action, with the best continuation after check-bet.
    brO += Math.max(v.oBet[i]!, v.oChkCall[i]!, v.oChkFold[i]!);
    void sc;
  }
  for (let j = 0; j < ni; j++) {
    const sc = strat.ipCall[j]!;
    const sb = strat.ipBet[j]!;
    const ev = sc * v.iCall[j]! + sb * v.iBet[j]! + (1 - sb) * v.iChk[j]!;
    ipComboEv[j] = massI[j]! > 0 ? ev / massI[j]! : 0;
    // IP's two infosets are reached through different OOP actions, so the best response
    // optimises each independently (folding is worth 0).
    brI += Math.max(v.iCall[j]!, 0) + Math.max(v.iBet[j]!, v.iChk[j]!);
  }
  const oopValue = mass > 0 ? total / mass : 0;
  const exploitability = mass > 0 ? (brO / mass + brI / mass - P) / 2 / P : 0;
  return {
    ...strat,
    oop: input.oop,
    ip: input.ip,
    bet: B,
    iterations,
    oopValue,
    oopComboEv,
    ipComboEv,
    exploitability,
    ms: now() - t0,
  };
}
