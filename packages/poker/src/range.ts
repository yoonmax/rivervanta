import { CARD_RANKS, cardToInt, parseCard, type CardRank } from '@rivervanta/shared';
import preflopTable from './data/preflop-equity.json';

/**
 * Hold'em starting-hand ranges.
 *
 * A *hand class* is one of the 169 strategically distinct starting hands, written
 * `AA`, `AKs` or `AKo`. A *combo* is a concrete pair of cards (1326 total).
 */

export type HandClass = string;

export interface Combo {
  /** Integer card codes, c1 > c2. */
  readonly c1: number;
  readonly c2: number;
  readonly weight: number;
}

export interface Range {
  /** Weight in [0, 1] per hand class. Classes absent from the map have weight 0. */
  readonly classes: ReadonlyMap<HandClass, number>;
  /** Specific combos added explicitly (e.g. `AsKs`). Key = `${c1}-${c2}`. */
  readonly specific: ReadonlyMap<string, number>;
}

export class RangeParseError extends Error {
  constructor(
    message: string,
    readonly token: string,
  ) {
    super(message);
    this.name = 'RangeParseError';
  }
}

const RANKS_DESC = [...CARD_RANKS].reverse();
const ri = (r: CardRank): number => CARD_RANKS.indexOf(r);

/** All 169 hand classes in grid order (row-major, A..2), suited above the diagonal. */
export function allHandClasses(): HandClass[] {
  const out: HandClass[] = [];
  for (let row = 0; row < 13; row++) {
    for (let col = 0; col < 13; col++) out.push(gridClass(row, col));
  }
  return out;
}

/** Hand class at a 13×13 grid cell (row/col 0 = Ace). */
export function gridClass(row: number, col: number): HandClass {
  const a = RANKS_DESC[row]!;
  const b = RANKS_DESC[col]!;
  if (row === col) return `${a}${b}`;
  return row < col ? `${a}${b}s` : `${b}${a}o`;
}

export function classComboCount(cls: HandClass): number {
  if (cls.length === 2) return 6;
  return cls.endsWith('s') ? 4 : 12;
}

/** Expands a hand class to its concrete combos. */
export function classCombos(cls: HandClass, weight = 1): Combo[] {
  const r1 = cls[0] as CardRank;
  const r2 = cls[1] as CardRank;
  const out: Combo[] = [];
  const push = (a: number, b: number): void => {
    out.push(a > b ? { c1: a, c2: b, weight } : { c1: b, c2: a, weight });
  };
  if (cls.length === 2) {
    for (let s1 = 0; s1 < 4; s1++)
      for (let s2 = s1 + 1; s2 < 4; s2++) push(ri(r1) * 4 + s1, ri(r1) * 4 + s2);
  } else if (cls[2] === 's') {
    for (let s = 0; s < 4; s++) push(ri(r1) * 4 + s, ri(r2) * 4 + s);
  } else {
    for (let s1 = 0; s1 < 4; s1++)
      for (let s2 = 0; s2 < 4; s2++) if (s1 !== s2) push(ri(r1) * 4 + s1, ri(r2) * 4 + s2);
  }
  return out;
}

function normaliseClass(hi: CardRank, lo: CardRank, kind: '' | 's' | 'o'): HandClass[] {
  if (hi === lo) {
    if (kind)
      throw new RangeParseError(`Pairs cannot be suited/offsuit: ${hi}${lo}${kind}`, hi + lo);
    return [`${hi}${lo}`];
  }
  const [a, b] = ri(hi) > ri(lo) ? [hi, lo] : [lo, hi];
  if (kind === '') return [`${a}${b}s`, `${a}${b}o`];
  return [`${a}${b}${kind}`];
}

const CLASS_RE = /^([2-9TJQKA])([2-9TJQKA])([so]?)$/;

function parseClassToken(token: string): { hi: CardRank; lo: CardRank; kind: '' | 's' | 'o' } {
  const m = CLASS_RE.exec(token);
  if (!m) throw new RangeParseError(`Unrecognised hand "${token}"`, token);
  let hi = m[1] as CardRank;
  let lo = m[2] as CardRank;
  if (ri(lo) > ri(hi)) [hi, lo] = [lo, hi];
  return { hi, lo, kind: m[3] as '' | 's' | 'o' };
}

/**
 * Parses range notation, e.g. `"QQ+, AKs, A5s-A2s, KQo, 76s:0.5, AsKs"`, `"random"`,
 * or `"top 15%"`. Tokens are comma or whitespace separated; `:w` sets a weight in [0, 1].
 */
export function parseRange(input: string): Range {
  const classes = new Map<HandClass, number>();
  const specific = new Map<string, number>();
  const text = input.trim();
  if (text === '') return { classes, specific };

  const topMatch = /^(?:top\s*)?(\d+(?:\.\d+)?)\s*%$/i.exec(text);
  if (topMatch) return topPercentRange(Number(topMatch[1]));
  if (/^(random|any|all)$/i.test(text)) return topPercentRange(100);

  const tokens = text
    .toUpperCase()
    .replace(/([2-9TJQKA][2-9TJQKA])([SO])/g, (_m, a: string, b: string) => a + b.toLowerCase())
    .split(/[,\s]+/)
    .filter(Boolean);

  for (const rawToken of tokens) {
    let token = rawToken;
    let weight = 1;
    const colon = token.indexOf(':');
    if (colon >= 0) {
      weight = Number(token.slice(colon + 1));
      token = token.slice(0, colon);
      if (!Number.isFinite(weight) || weight < 0 || weight > 1) {
        throw new RangeParseError(`Weight must be between 0 and 1 in "${rawToken}"`, rawToken);
      }
    }
    const set = (cls: HandClass): void => {
      classes.set(cls, Math.max(classes.get(cls) ?? 0, weight));
    };

    // Specific combo, e.g. ASKS (uppercased) → As Ks
    const specificMatch = /^([2-9TJQKA])([SHDC])([2-9TJQKA])([SHDC])$/i.exec(token);
    if (specificMatch) {
      const a = cardToInt(parseCard(`${specificMatch[1]}${specificMatch[2]!.toLowerCase()}`));
      const b = cardToInt(parseCard(`${specificMatch[3]}${specificMatch[4]!.toLowerCase()}`));
      if (a === b) throw new RangeParseError(`Duplicate card in combo "${token}"`, rawToken);
      specific.set(a > b ? `${a}-${b}` : `${b}-${a}`, weight);
      continue;
    }

    if (token.endsWith('+')) {
      const { hi, lo, kind } = parseClassToken(token.slice(0, -1));
      if (hi === lo) {
        for (let r = ri(hi); r <= 12; r++)
          normaliseClass(CARD_RANKS[r]!, CARD_RANKS[r]!, '').forEach(set);
      } else {
        for (let r = ri(lo); r < ri(hi); r++) normaliseClass(hi, CARD_RANKS[r]!, kind).forEach(set);
      }
      continue;
    }

    const dash = token.indexOf('-');
    if (dash > 0) {
      const a = parseClassToken(token.slice(0, dash));
      const b = parseClassToken(token.slice(dash + 1));
      if (a.hi === a.lo && b.hi === b.lo) {
        const [from, to] = [Math.min(ri(a.hi), ri(b.hi)), Math.max(ri(a.hi), ri(b.hi))];
        for (let r = from; r <= to; r++)
          normaliseClass(CARD_RANKS[r]!, CARD_RANKS[r]!, '').forEach(set);
      } else if (a.hi === b.hi && a.kind === b.kind && a.hi !== a.lo && b.hi !== b.lo) {
        const [from, to] = [Math.min(ri(a.lo), ri(b.lo)), Math.max(ri(a.lo), ri(b.lo))];
        for (let r = from; r <= to; r++) normaliseClass(a.hi, CARD_RANKS[r]!, a.kind).forEach(set);
      } else {
        throw new RangeParseError(`Unsupported span "${token}"`, rawToken);
      }
      continue;
    }

    const { hi, lo, kind } = parseClassToken(token);
    normaliseClass(hi, lo, kind).forEach(set);
  }
  return { classes, specific };
}

export interface PreflopEntry {
  readonly cls: HandClass;
  /** All-in equity against one uniformly random hand (Monte Carlo estimate, see data file). */
  readonly equity: number;
}

/** Hand classes ordered by all-in equity versus one random hand (strongest first). */
export const PREFLOP_ORDER: readonly PreflopEntry[] = (
  preflopTable.hands as { cls: string; equity: number }[]
)
  .slice()
  .sort((a, b) => b.equity - a.equity);

export const PREFLOP_EQUITY: ReadonlyMap<HandClass, number> = new Map(
  PREFLOP_ORDER.map((e) => [e.cls, e.equity]),
);

/**
 * The strongest `percent`% of starting hands by combo count, ordered by equity
 * versus a random hand. This is a heuristic ordering, not a solver-derived range.
 */
export function topPercentRange(percent: number): Range {
  const classes = new Map<HandClass, number>();
  const target = (Math.min(100, Math.max(0, percent)) / 100) * 1326;
  let total = 0;
  for (const { cls } of PREFLOP_ORDER) {
    if (total >= target - 1e-9) break;
    classes.set(cls, 1);
    total += classComboCount(cls);
  }
  return { classes, specific: new Map() };
}

/** Expands a range into weighted combos, removing combos that collide with `dead` cards. */
export function rangeCombos(range: Range, dead: Iterable<number> = []): Combo[] {
  const deadSet = new Set(dead);
  const byKey = new Map<string, Combo>();
  for (const [cls, w] of range.classes) {
    if (w <= 0) continue;
    for (const combo of classCombos(cls, w)) byKey.set(`${combo.c1}-${combo.c2}`, combo);
  }
  for (const [key, w] of range.specific) {
    const [a, b] = key.split('-').map(Number) as [number, number];
    byKey.set(key, { c1: a, c2: b, weight: Math.max(w, byKey.get(key)?.weight ?? 0) });
  }
  return [...byKey.values()].filter(
    (c) => c.weight > 0 && !deadSet.has(c.c1) && !deadSet.has(c.c2),
  );
}

export function rangeComboCount(range: Range): number {
  return rangeCombos(range).reduce((acc, c) => acc + c.weight, 0);
}

/** Fraction of all 1326 combos covered by the range (weighted). */
export function rangePercent(range: Range): number {
  return rangeComboCount(range) / 1326;
}

/** Serialises a range back to compact notation (class list, specific combos appended). */
export function formatRange(range: Range): string {
  const parts: string[] = [];
  for (const { cls } of PREFLOP_ORDER) {
    const w = range.classes.get(cls);
    if (w && w > 0) parts.push(w < 1 ? `${cls}:${Math.round(w * 100) / 100}` : cls);
  }
  for (const [key, w] of range.specific) {
    const [a, b] = key.split('-').map(Number) as [number, number];
    const code = (n: number): string => `${CARD_RANKS[n >> 2]}${'shdc'[n & 3]}`;
    parts.push(w < 1 ? `${code(a)}${code(b)}:${w}` : `${code(a)}${code(b)}`);
  }
  return parts.join(', ');
}

export function classOfCombo(c1: number, c2: number): HandClass {
  const [hi, lo] = c1 >> 2 >= c2 >> 2 ? [c1, c2] : [c2, c1];
  const a = CARD_RANKS[hi >> 2]!;
  const b = CARD_RANKS[lo >> 2]!;
  if (a === b) return `${a}${b}`;
  return `${a}${b}${(hi & 3) === (lo & 3) ? 's' : 'o'}`;
}
