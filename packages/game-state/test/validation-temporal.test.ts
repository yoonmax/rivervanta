import { describe, expect, it } from 'vitest';
import {
  makeConfidence,
  parseCard,
  type CardObservation,
  type TableObservation,
} from '@rivervanta/shared';
import {
  TemporalTracker,
  findDuplicateObservations,
  reconstructHand,
  frameObservationFrom,
  validateBoard,
  validateTable,
  validateVariant,
} from '../src';

const obs = (
  slot: CardObservation['slot'],
  code: string | null,
  score = 0.9,
  status?: CardObservation['status'],
): CardObservation => ({
  slot,
  card: code ? parseCard(code) : null,
  status: status ?? (code ? 'identified' : 'not-visible'),
  confidence: makeConfidence(score),
  provenance: 'observed',
});

function table(
  board: (string | null)[],
  hero: [string | null, string | null],
  potValue: number | null = 10,
): TableObservation {
  return {
    variant: { value: 'nlhe', provenance: 'inferred', confidence: makeConfidence(0.95) },
    street: { value: 'unknown', provenance: 'unknown', confidence: makeConfidence(0) },
    board: board.map((c, i) => obs(`board:${i}`, c)),
    pot:
      potValue === null
        ? null
        : {
            value: potValue,
            text: String(potValue),
            confidence: makeConfidence(0.9),
            provenance: 'observed',
          },
    players: [
      {
        seat: 0,
        isHero: true,
        status: 'active',
        statusProvenance: 'observed',
        stack: null,
        bet: null,
        isDealer: null,
        holeCards: [obs('hero:0', hero[0]), obs('hero:1', hero[1])],
      },
    ],
    heroSeat: 0,
  };
}

describe('validation', () => {
  it('flags duplicates across slots', () => {
    const issues = findDuplicateObservations([obs('board:0', 'As'), obs('hero:0', 'As')]);
    expect(issues).toHaveLength(1);
    expect(issues[0]!.code).toBe('duplicate-card');
  });
  it('flags impossible board counts and gaps', () => {
    expect(
      validateBoard([obs('board:0', 'As'), obs('board:1', 'Kd'), obs('board:2', null)])[0]!.code,
    ).toBe('invalid-board-count');
    const gap = validateBoard([
      obs('board:0', 'As'),
      obs('board:1', null),
      obs('board:2', 'Kd'),
      obs('board:3', 'Qd'),
      obs('board:4', null),
    ]);
    expect(gap.some((i) => i.message.includes('empty slot'))).toBe(true);
  });
  it('reports variant support honestly', () => {
    expect(validateVariant('nlhe')).toEqual([]);
    expect(validateVariant('plo4')[0]!.severity).toBe('info');
    expect(validateVariant('plo5')[0]!.severity).toBe('error');
    expect(validateVariant('unknown')[0]!.code).toBe('missing-input');
  });
  it('validates a full table and flags low confidence', () => {
    const t = table(['As', 'Kd', '7c', null, null], ['Qh', 'Qs']);
    expect(validateTable(t)).toEqual([]);
    const low = table(['As', 'Kd', '7c', null, null], ['Qh', 'Qs']);
    const lowT = {
      ...low,
      board: low.board.map((b, i) => (i === 0 ? { ...b, confidence: makeConfidence(0.4) } : b)),
    };
    expect(validateTable(lowT).some((i) => i.code === 'low-confidence')).toBe(true);
  });
});

describe('temporal tracker', () => {
  it('requires support before accepting a value and resists single-frame flicker', () => {
    const tr = new TemporalTracker({ minSupport: 3 });
    tr.push({ table: table(['As', 'Kd', '7c', null, null], ['Qh', 'Qs']), timestamp: 0 });
    tr.push({ table: table(['As', 'Kd', '7c', null, null], ['Qh', 'Qs']), timestamp: 100 });
    expect(tr.snapshot(100).table!.board[0]!.status).toBe('unidentified');
    tr.push({ table: table(['As', 'Kd', '7c', null, null], ['Qh', 'Qs']), timestamp: 200 });
    expect(tr.snapshot(200).table!.board[0]!.card).toEqual(parseCard('As'));
    // One misread frame does not flip the stable value.
    const snap = tr.push({
      table: table(['Ad', 'Kd', '7c', null, null], ['Qh', 'Qs']),
      timestamp: 300,
    });
    expect(snap.table!.board[0]!.card).toEqual(parseCard('As'));
    expect(snap.table!.street.value).toBe('flop');
  });
  it('reports stale observations', () => {
    const tr = new TemporalTracker({ staleAfterMs: 500 });
    for (let t = 0; t < 400; t += 100)
      tr.push({ table: table(['As', 'Kd', '7c', null, null], ['Qh', 'Qs']), timestamp: t });
    const snap = tr.push({ table: null, timestamp: 2000 });
    expect(snap.issues.some((i) => i.code === 'stale-observation')).toBe(true);
  });
});

describe('hand reconstruction', () => {
  const frame = (id: number, board: (string | null)[], hero: [string | null, string | null]) =>
    frameObservationFrom({
      frameId: id,
      timestamp: id * 100,
      mediaTime: id * 0.1,
      status: 'ok',
      table: table(board, hero, 10 + id),
      issues: [],
    });

  it('marks a hand complete only when hero cards and the full board were observed', () => {
    const frames = [
      frame(1, [null, null, null, null, null], ['Qh', 'Qs']),
      frame(2, ['As', 'Kd', '7c', null, null], ['Qh', 'Qs']),
      frame(3, ['As', 'Kd', '7c', '2d', null], ['Qh', 'Qs']),
      frame(4, ['As', 'Kd', '7c', '2d', '9h'], ['Qh', 'Qs']),
    ];
    const hand = reconstructHand(frames, { source: 'recording' });
    expect(hand.completeness).toBe('complete');
    expect(hand.streetsObserved).toEqual(['preflop', 'flop', 'turn', 'river']);
    expect(hand.missing.some((m) => m.includes('bet sizes'))).toBe(true);
  });
  it('never claims completeness with missing evidence', () => {
    const hand = reconstructHand([frame(1, ['As', 'Kd', '7c', null, null], [null, null])], {
      source: 'recording',
    });
    expect(hand.completeness).toBe('partial');
    expect(hand.missing.some((m) => m.includes('Hero hole cards'))).toBe(true);
    expect(reconstructHand([], { source: 'recording' }).completeness).toBe('insufficient');
  });
});
