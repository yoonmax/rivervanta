import type { CardObservation, FrameObservation, TableObservation } from '@rivervanta/shared';

/**
 * Memory-bounded observation log for long camera sessions. Observations are stripped of
 * per-frame geometry (boxes, alternatives) and only appended when the table's semantic state
 * changes, so memory grows with hand activity rather than with session length.
 */
function strip(o: CardObservation): CardObservation {
  return {
    slot: o.slot,
    card: o.card,
    status: o.status,
    confidence: { score: o.confidence.score, level: o.confidence.level },
    provenance: o.provenance,
  };
}

export function compactTable(t: TableObservation): TableObservation {
  return {
    ...t,
    board: t.board.map(strip),
    players: t.players.map((p) => ({
      ...p,
      holeCards: p.holeCards.map(strip),
      stack: p.stack ? { ...p.stack, box: undefined } : null,
    })),
    pot: t.pot ? { ...t.pot, box: undefined } : null,
  };
}

export function stateKey(t: TableObservation | null): string {
  if (!t) return 'none';
  const c = (o: CardObservation): string =>
    o.card ? `${o.card.rank}${o.card.suit}` : o.status[0]!;
  return [
    t.board.map(c).join(''),
    t.players
      .map((p) => `${p.status[0]}${p.holeCards.map(c).join('')}${p.stack?.value ?? ''}`)
      .join('|'),
    t.pot?.value ?? '',
  ].join('/');
}

export class ObservationLog {
  private readonly frames: FrameObservation[] = [];
  private lastKey = '';
  constructor(private readonly max = 600) {}

  /** Returns true when the frame was stored (state changed). */
  push(f: FrameObservation): boolean {
    const key = stateKey(f.table);
    if (key === this.lastKey) return false;
    this.lastKey = key;
    this.frames.push({
      ...f,
      table: f.table ? compactTable(f.table) : null,
      issues: f.issues.filter((i) => i.severity !== 'info'),
    });
    if (this.frames.length > this.max) this.frames.splice(0, this.frames.length - this.max);
    return true;
  }

  get size(): number {
    return this.frames.length;
  }

  toArray(): FrameObservation[] {
    return [...this.frames];
  }

  clear(): void {
    this.frames.length = 0;
    this.lastKey = '';
  }
}
