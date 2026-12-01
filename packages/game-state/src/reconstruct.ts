import {
  cardToInt,
  createId,
  makeConfidence,
  type BettingStreet,
  type CardObservation,
  type CompletedHand,
  type CompletedHandPlayer,
  type FrameObservation,
  type HandAction,
  type HandCompleteness,
  type PlayerStatus,
  type TableObservation,
  type TimelineEvent,
  type ValidationIssue,
} from '@rivervanta/shared';
import { describeHandValue, evaluateInts } from '@rivervanta/poker';
import type { EngineState } from './simulator';
import { findDuplicateObservations, streetFromBoardCount } from './validation';

/**
 * Completed-hand reconstruction from an observation timeline.
 *
 * The recogniser observes cards, pot and stack numbers, and seat status. It does not
 * observe individual betting actions, so actions are only *inferred* where the evidence is
 * unambiguous (an active seat turning folded). A hand is labelled `complete` only when the
 * hero's cards and the full board were observed; otherwise the missing pieces are listed.
 */

function cardKey(o: CardObservation): string {
  return o.card ? `${o.card.rank}${o.card.suit}` : o.status;
}

export function frameObservationFrom(result: {
  frameId: number;
  timestamp: number;
  mediaTime: number | null;
  status: FrameObservation['status'];
  table: TableObservation | null;
  issues: readonly ValidationIssue[];
}): FrameObservation {
  const cards = result.table
    ? [...result.table.board, ...result.table.players.flatMap((p) => p.holeCards)].filter(
        (c) => c.status === 'identified',
      )
    : [];
  return {
    frameId: result.frameId,
    timestamp: result.timestamp,
    mediaTime: result.mediaTime,
    status: result.status,
    table: result.table,
    issues: result.issues,
    meanConfidence: cards.length
      ? cards.reduce((a, c) => a + c.confidence.score, 0) / cards.length
      : null,
  };
}

export interface ReconstructOptions {
  readonly source: CompletedHand['source'];
  readonly minConfidence?: number;
}

export function reconstructHand(
  frames: readonly FrameObservation[],
  opts: ReconstructOptions,
): CompletedHand {
  const minConf = opts.minConfidence ?? 0.55;
  const withTable = frames.filter((f) => f.table);
  const timeline: TimelineEvent[] = [];
  const missing: string[] = [];
  const issues: ValidationIssue[] = [];

  if (withTable.length === 0) {
    return {
      id: createId('hand'),
      createdAt: new Date().toISOString(),
      source: opts.source,
      variant: 'unknown',
      stakes: null,
      board: [],
      players: [],
      heroSeat: null,
      actions: [],
      streetsObserved: [],
      finalPot: null,
      completeness: 'insufficient',
      missing: ['No frame contained a recognisable table.'],
      timeline: [],
      issues: [],
    };
  }

  // Best (highest-confidence) observation per slot across the timeline, plus change events.
  const best = new Map<string, CardObservation>();
  const lastKey = new Map<string, string>();
  const streets: BettingStreet[] = [];
  let lastPot: number | null = null;
  const statusHistory = new Map<number, PlayerStatus>();
  const actions: HandAction[] = [];
  const consider = (o: CardObservation, t: number, mt: number | null): void => {
    if (o.status === 'identified' && o.confidence.score >= minConf) {
      const prev = best.get(o.slot);
      if (!prev || o.confidence.score > prev.confidence.score) best.set(o.slot, o);
    } else if (!best.has(o.slot) && o.status === 'face-down') best.set(o.slot, o);
    const k = cardKey(o);
    if (o.status === 'identified' && lastKey.get(o.slot) !== k && o.confidence.score >= minConf) {
      timeline.push({
        t,
        mediaTime: mt,
        kind: 'card',
        label: `${o.slot} → ${k}`,
        provenance: 'observed',
      });
    }
    lastKey.set(o.slot, k);
  };

  for (const f of withTable) {
    const table = f.table!;
    const street =
      table.street.value !== 'unknown'
        ? table.street.value
        : streetFromBoardCount(table.board.filter((b) => b.status !== 'not-visible').length);
    if (street !== 'unknown' && streets[streets.length - 1] !== street) {
      if (!streets.includes(street)) {
        streets.push(street);
        timeline.push({
          t: f.timestamp,
          mediaTime: f.mediaTime,
          kind: 'street',
          label: `Street: ${street}`,
          provenance: 'inferred',
        });
      }
    }
    table.board.forEach((o) => consider(o, f.timestamp, f.mediaTime));
    for (const p of table.players) {
      p.holeCards.forEach((o) => consider(o, f.timestamp, f.mediaTime));
      const prev = statusHistory.get(p.seat);
      if (
        prev === 'active' &&
        p.status === 'folded' &&
        street !== 'unknown' &&
        street !== 'showdown'
      ) {
        actions.push({
          seat: p.seat,
          street,
          type: 'fold',
          amount: 0,
          toAmount: 0,
          allIn: false,
          provenance: 'inferred',
        });
        timeline.push({
          t: f.timestamp,
          mediaTime: f.mediaTime,
          kind: 'action',
          label: `Seat ${p.seat} folded (inferred from status change)`,
          provenance: 'inferred',
        });
      }
      if (p.status !== 'unknown') statusHistory.set(p.seat, p.status);
    }
    if (
      table.pot?.value != null &&
      table.pot.confidence.score >= 0.4 &&
      table.pot.value !== lastPot
    ) {
      lastPot = table.pot.value;
      timeline.push({
        t: f.timestamp,
        mediaTime: f.mediaTime,
        kind: 'pot',
        label: `Pot ${lastPot}`,
        provenance: 'observed',
      });
    }
  }

  const last = withTable[withTable.length - 1]!.table!;
  const board: CardObservation[] = last.board
    .map((b) => best.get(b.slot) ?? b)
    .filter((b) => b.status === 'identified');
  const heroSeat = last.heroSeat;
  const players: CompletedHandPlayer[] = last.players
    .filter((p) => p.status !== 'empty')
    .map((p) => ({
      seat: p.seat,
      isHero: p.isHero,
      holeCards: p.holeCards
        .map((h) => best.get(h.slot) ?? h)
        .filter((h) => h.status !== 'not-visible'),
      startingStack: null,
      finalStack: p.stack?.value ?? null,
      won: null,
      finalStatus: statusHistory.get(p.seat) ?? p.status,
    }));

  const dupes = findDuplicateObservations([...board, ...players.flatMap((p) => p.holeCards)]);
  issues.push(...dupes);

  const hero = players.find((p) => p.isHero);
  const heroKnown = hero
    ? hero.holeCards.filter((h) => h.status === 'identified').length === 2
    : false;
  if (!heroKnown) missing.push('Hero hole cards were not identified with sufficient confidence.');
  if (board.length < 5) missing.push(`Only ${board.length} of 5 community cards were observed.`);
  if (lastPot === null) missing.push('Pot size was not read with sufficient confidence.');
  missing.push('Individual bet sizes are not observed by the recogniser; only folds are inferred.');

  const variant = last.variant.value;
  if (variant === 'unknown')
    missing.push('Poker variant was not verified (controlled-scene signature absent).');

  // Showdown: evaluate every player whose cards are fully known (inferred result).
  const shown = players.filter(
    (p) =>
      p.finalStatus !== 'folded' &&
      p.holeCards.length === 2 &&
      p.holeCards.every((h) => h.status === 'identified'),
  );
  if (board.length === 5 && shown.length >= 2 && dupes.length === 0) {
    const boardInts = board.map((b) => cardToInt(b.card!));
    const vals = shown.map((p) => ({
      p,
      v: evaluateInts([...p.holeCards.map((h) => cardToInt(h.card!)), ...boardInts]),
    }));
    const top = Math.max(...vals.map((x) => x.v));
    const w = vals.filter((x) => x.v === top);
    timeline.push({
      t: withTable[withTable.length - 1]!.timestamp,
      mediaTime: withTable[withTable.length - 1]!.mediaTime,
      kind: 'note',
      label: `Best shown hand: seat ${w.map((x) => x.p.seat).join(' & ')} — ${describeHandValue(top)} (inferred)`,
      provenance: 'inferred',
    });
  } else if (shown.length < 2) {
    missing.push('Opponent hole cards were not revealed, so the winner cannot be determined.');
  }

  const completeness: HandCompleteness =
    heroKnown && board.length === 5 && dupes.length === 0
      ? 'complete'
      : heroKnown || board.length >= 3
        ? 'partial'
        : 'insufficient';

  return {
    id: createId('hand'),
    createdAt: new Date().toISOString(),
    source: opts.source,
    variant,
    stakes: null,
    board,
    players,
    heroSeat,
    actions,
    streetsObserved: streets,
    finalPot: lastPot,
    completeness,
    missing,
    timeline: timeline.sort((a, b) => a.t - b.t),
    issues,
  };
}

/** Converts a finished simulator hand into a CompletedHand with simulator ground truth. */
export function completedHandFromSimulation(state: EngineState): CompletedHand {
  const gt = (slot: CardObservation['slot'], card: CardObservation['card']): CardObservation => ({
    slot,
    card,
    status: 'identified',
    confidence: makeConfidence(1),
    provenance: 'simulator',
  });
  const winners = new Map(state.winners.map((w) => [w.seat, w.amount]));
  const timeline: TimelineEvent[] = state.actions.map((a, i) => ({
    t: i,
    mediaTime: null,
    kind: 'action',
    label: `Seat ${a.seat} ${a.type}${a.amount ? ` ${a.amount}` : ''}${a.allIn ? ' (all-in)' : ''} · ${a.street}`,
    provenance: 'simulator',
  }));
  for (const w of state.winners) {
    timeline.push({
      t: timeline.length,
      mediaTime: null,
      kind: 'note',
      label: `Seat ${w.seat} wins ${w.amount}${w.handLabel ? ` with ${w.handLabel}` : ''}`,
      provenance: 'simulator',
    });
  }
  const streets = (['preflop', 'flop', 'turn', 'river'] as const).filter(
    (st) =>
      st === 'preflop' ||
      state.actions.some((a) => a.street === st) ||
      state.board.length >= ({ flop: 3, turn: 4, river: 5 } as const)[st],
  );
  return {
    id: createId('hand'),
    createdAt: new Date().toISOString(),
    source: 'simulation',
    variant: 'nlhe',
    stakes: { smallBlind: state.smallBlind, bigBlind: state.bigBlind },
    board: state.board.map((c, i) => gt(`board:${i}`, c)),
    players: state.players
      .filter((p) => p.status !== 'sitting-out')
      .map((p) => ({
        seat: p.seat,
        isHero: p.isHero,
        holeCards: p.holeCards.map((c, i) => gt(p.isHero ? `hero:${i}` : `seat:${p.seat}:${i}`, c)),
        startingStack: state.startingStacks[p.seat] ?? null,
        finalStack: p.stack,
        won: winners.get(p.seat) ?? 0,
        finalStatus: p.status,
      })),
    heroSeat: state.players.find((p) => p.isHero)?.seat ?? null,
    actions: state.actions,
    streetsObserved: state.street === 'showdown' ? [...streets, 'showdown'] : streets,
    finalPot: state.pot,
    completeness: 'complete',
    missing: [],
    timeline,
    issues: [],
  };
}
