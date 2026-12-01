import {
  cardToInt,
  intToCard,
  makeConfidence,
  type CardObservation,
  type NumericObservation,
  type PlayerObservation,
  type PlayerStatus,
  type RecognitionResult,
  type SlotId,
  type TableObservation,
  type ValidationIssue,
} from '@rivervanta/shared';
import { streetFromBoardCount, validateTable } from './validation';

/**
 * Stage 8 — temporal consistency.
 *
 * Single frames are noisy (motion blur, animations, partial occlusion). The tracker keeps
 * a short window of observations per semantic slot and only reports a value once it has
 * won a confidence-weighted vote with enough support. Switching away from an established
 * value requires a stronger majority (hysteresis). Values not refreshed within
 * `staleAfterMs` are reported as stale rather than silently kept.
 */

export interface TemporalOptions {
  readonly window: number;
  readonly minSupport: number;
  readonly acceptShare: number;
  readonly switchShare: number;
  readonly staleAfterMs: number;
}

export const DEFAULT_TEMPORAL: TemporalOptions = {
  window: 7,
  minSupport: 3,
  acceptShare: 0.6,
  switchShare: 0.7,
  staleAfterMs: 2000,
};

type SlotValue = number | 'empty' | 'face-down' | 'unknown';

interface SlotSample {
  readonly value: SlotValue;
  readonly score: number;
  readonly t: number;
  readonly obs: CardObservation;
}

interface SlotTrack {
  samples: SlotSample[];
  stable: SlotValue | null;
  stableShare: number;
}

function sampleValue(obs: CardObservation): SlotValue {
  if (obs.status === 'identified' && obs.card) return cardToInt(obs.card);
  if (obs.status === 'not-visible') return 'empty';
  if (obs.status === 'face-down') return 'face-down';
  return 'unknown';
}

function vote(
  samples: readonly SlotSample[],
): { value: SlotValue; share: number; support: number; meanScore: number } | null {
  const tally = new Map<SlotValue, { w: number; n: number; s: number }>();
  let total = 0;
  for (const s of samples) {
    // Unidentified samples still count toward the total so that they dilute confidence.
    const w = s.value === 'unknown' ? 0.5 : Math.max(0.05, s.score);
    total += w;
    if (s.value === 'unknown') continue;
    const e = tally.get(s.value) ?? { w: 0, n: 0, s: 0 };
    e.w += w;
    e.n += 1;
    e.s += s.score;
    tally.set(s.value, e);
  }
  let best: { value: SlotValue; share: number; support: number; meanScore: number } | null = null;
  for (const [value, e] of tally) {
    const share = e.w / total;
    if (!best || share > best.share) best = { value, share, support: e.n, meanScore: e.s / e.n };
  }
  return best;
}

export interface TemporalSnapshot {
  readonly table: TableObservation | null;
  readonly issues: readonly ValidationIssue[];
  readonly lastUpdate: number | null;
  readonly framesObserved: number;
  /** Fraction of tracked slots that currently hold a stable value. */
  readonly stability: number;
}

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export class TemporalTracker {
  private readonly opts: TemporalOptions;
  private readonly slots = new Map<SlotId, SlotTrack>();
  private readonly numerics = new Map<string, { v: number; t: number; c: number }[]>();
  private readonly statuses = new Map<number, { s: PlayerStatus; t: number }[]>();
  private frames = 0;
  private lastT: number | null = null;
  private lastTable: TableObservation | null = null;

  constructor(options: Partial<TemporalOptions> = {}) {
    this.opts = { ...DEFAULT_TEMPORAL, ...options };
  }

  reset(): void {
    this.slots.clear();
    this.numerics.clear();
    this.statuses.clear();
    this.frames = 0;
    this.lastT = null;
    this.lastTable = null;
  }

  /** Adds a frame result. Frames without a table observation still advance staleness. */
  push(result: Pick<RecognitionResult, 'table' | 'timestamp'>): TemporalSnapshot {
    const t = result.timestamp;
    if (result.table) {
      this.frames++;
      this.lastT = t;
      this.lastTable = result.table;
      const all = [...result.table.board, ...result.table.players.flatMap((p) => p.holeCards)];
      for (const obs of all) {
        const track = this.slots.get(obs.slot) ?? { samples: [], stable: null, stableShare: 0 };
        track.samples.push({ value: sampleValue(obs), score: obs.confidence.score, t, obs });
        if (track.samples.length > this.opts.window) track.samples.shift();
        const v = vote(track.samples);
        if (v && v.support >= this.opts.minSupport) {
          const needed =
            track.stable !== null && v.value !== track.stable
              ? this.opts.switchShare
              : this.opts.acceptShare;
          if (v.share >= needed) {
            track.stable = v.value;
            track.stableShare = v.share * v.meanScore;
          } else if (v.value === track.stable) {
            track.stableShare = v.share * v.meanScore;
          }
        }
        this.slots.set(obs.slot, track);
      }
      const pushNum = (key: string, n: NumericObservation | null): void => {
        if (!n || n.value === null || n.confidence.score < 0.3) return;
        const arr = this.numerics.get(key) ?? [];
        arr.push({ v: n.value, t, c: n.confidence.score });
        if (arr.length > this.opts.window) arr.shift();
        this.numerics.set(key, arr);
      };
      pushNum('pot', result.table.pot);
      for (const p of result.table.players) {
        pushNum(`stack:${p.seat}`, p.stack);
        const arr = this.statuses.get(p.seat) ?? [];
        arr.push({ s: p.status, t });
        if (arr.length > this.opts.window) arr.shift();
        this.statuses.set(p.seat, arr);
      }
    }
    return this.snapshot(t);
  }

  private stableCard(slot: SlotId, now: number): CardObservation {
    const track = this.slots.get(slot);
    const empty: CardObservation = {
      slot,
      card: null,
      status: 'unidentified',
      confidence: makeConfidence(0),
      provenance: 'unknown',
    };
    if (!track || track.stable === null) return empty;
    const latest = track.samples[track.samples.length - 1]!;
    const stale = now - latest.t > this.opts.staleAfterMs;
    const conf = makeConfidence(track.stableShare * (stale ? 0.5 : 1), {
      support: track.samples.length,
    });
    if (track.stable === 'empty')
      return { slot, card: null, status: 'not-visible', confidence: conf, provenance: 'observed' };
    if (track.stable === 'face-down')
      return { slot, card: null, status: 'face-down', confidence: conf, provenance: 'observed' };
    if (track.stable === 'unknown') return empty;
    const box = latest.obs.box;
    return {
      slot,
      card: intToCard(track.stable),
      status: 'identified',
      confidence: conf,
      provenance: 'observed',
      ...(box ? { box } : {}),
    };
  }

  private stableNumber(key: string): NumericObservation | null {
    const arr = this.numerics.get(key);
    if (!arr || arr.length < 2) return null;
    const v = median(arr.map((a) => a.v));
    const agree = arr.filter((a) => Math.abs(a.v - v) < 1e-9).length / arr.length;
    return {
      value: v,
      text: String(v),
      confidence: makeConfidence(agree * median(arr.map((a) => a.c))),
      provenance: 'observed',
    };
  }

  snapshot(now: number): TemporalSnapshot {
    const base = this.lastTable;
    if (!base)
      return { table: null, issues: [], lastUpdate: null, framesObserved: 0, stability: 0 };
    const board = base.board.map((b) => this.stableCard(b.slot, now));
    const players: PlayerObservation[] = base.players.map((p) => {
      const sts = this.statuses.get(p.seat) ?? [];
      const counts = new Map<PlayerStatus, number>();
      for (const s of sts) counts.set(s.s, (counts.get(s.s) ?? 0) + 1);
      const status = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'unknown';
      return {
        ...p,
        status,
        stack: this.stableNumber(`stack:${p.seat}`),
        holeCards: p.holeCards.map((h) => this.stableCard(h.slot, now)),
      };
    });
    const visible = board.filter(
      (b) => b.status !== 'not-visible' && b.status !== 'unidentified',
    ).length;
    const street = streetFromBoardCount(visible);
    const table: TableObservation = {
      ...base,
      board,
      players,
      pot: this.stableNumber('pot'),
      street: {
        value: street,
        provenance: street === 'unknown' ? 'unknown' : 'inferred',
        confidence: makeConfidence(street === 'unknown' ? 0 : 0.9),
      },
    };
    const issues: ValidationIssue[] = validateTable(table);
    if (this.lastT !== null && now - this.lastT > this.opts.staleAfterMs) {
      issues.push({
        code: 'stale-observation',
        severity: 'warning',
        message: `No table observation for ${Math.round((now - this.lastT) / 100) / 10}s; values may be out of date.`,
      });
    }
    const tracked = [...this.slots.values()];
    const stability = tracked.length
      ? tracked.filter((s) => s.stable !== null).length / tracked.length
      : 0;
    return { table, issues, lastUpdate: this.lastT, framesObserved: this.frames, stability };
  }
}
