import {
  BOARD_COUNT_BY_STREET,
  HOLE_CARD_COUNT,
  cardToInt,
  cardToCode,
  type BettingStreet,
  type CardObservation,
  type PokerVariant,
  type SlotId,
  type TableObservation,
  type ValidationIssue,
} from '@rivervanta/shared';

/**
 * Observation validation. Validators never "fix" data; they report issues so that the
 * caller can lower confidence, mark information unknown, or refuse reconstruction.
 */

export const SUPPORTED_ANALYSIS_VARIANTS: readonly PokerVariant[] = ['nlhe'];
export const EXPERIMENTAL_VARIANTS: readonly PokerVariant[] = ['plo4'];

export function findDuplicateObservations(cards: readonly CardObservation[]): ValidationIssue[] {
  const bySlot = new Map<number, SlotId[]>();
  for (const obs of cards) {
    if (!obs.card || obs.status !== 'identified') continue;
    const id = cardToInt(obs.card);
    bySlot.set(id, [...(bySlot.get(id) ?? []), obs.slot]);
  }
  const issues: ValidationIssue[] = [];
  for (const [id, slots] of bySlot) {
    if (slots.length > 1) {
      const code = cardToCode({
        rank: '23456789TJQKA'[id >> 2] as never,
        suit: 'shdc'[id & 3] as never,
      });
      issues.push({
        code: 'duplicate-card',
        severity: 'error',
        message: `${code} was identified in ${slots.length} places (${slots.join(', ')}); a deck contains one.`,
        slots,
      });
    }
  }
  return issues;
}

/** Board count must be 0, 3, 4 or 5 and consistent with the street when the street is known. */
export function validateBoard(
  board: readonly CardObservation[],
  street?: BettingStreet,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const visible = board.filter((b) => b.status !== 'not-visible');
  const n = visible.length;
  if (n === 1 || n === 2 || n > 5) {
    issues.push({
      code: 'invalid-board-count',
      severity: 'error',
      message: `${n} community card${n === 1 ? '' : 's'} visible; Hold'em boards have 0, 3, 4 or 5.`,
    });
  }
  if (street && street !== 'unknown' && street !== 'showdown') {
    const expected = BOARD_COUNT_BY_STREET[street];
    if (n !== expected) {
      issues.push({
        code: 'inconsistent-observation',
        severity: 'warning',
        message: `Street "${street}" expects ${expected} board cards but ${n} are visible.`,
      });
    }
  }
  // Board slots must fill left to right.
  let gap = false;
  for (const b of board) {
    if (b.status === 'not-visible') gap = true;
    else if (gap) {
      issues.push({
        code: 'inconsistent-observation',
        severity: 'warning',
        message: 'A board slot is filled after an empty slot.',
        slots: [b.slot],
      });
      break;
    }
  }
  return issues;
}

export function validateVariant(variant: PokerVariant): ValidationIssue[] {
  if (SUPPORTED_ANALYSIS_VARIANTS.includes(variant)) return [];
  if (EXPERIMENTAL_VARIANTS.includes(variant)) {
    return [
      {
        code: 'unsupported-variant',
        severity: 'info',
        message: `${variant.toUpperCase()} analysis is experimental.`,
      },
    ];
  }
  if (variant === 'unknown') {
    return [
      {
        code: 'missing-input',
        severity: 'warning',
        message: 'Poker variant could not be determined.',
      },
    ];
  }
  return [
    {
      code: 'unsupported-variant',
      severity: 'error',
      message: `${variant.toUpperCase()} is not supported for analysis.`,
    },
  ];
}

export function validateHoleCards(
  variant: PokerVariant,
  holeCards: readonly CardObservation[],
  seat: number,
): ValidationIssue[] {
  if (variant === 'unknown' || holeCards.length === 0) return [];
  const expected = HOLE_CARD_COUNT[variant];
  if (holeCards.length !== expected) {
    return [
      {
        code: 'invalid-hole-count',
        severity: 'error',
        message: `Seat ${seat} shows ${holeCards.length} hole cards; ${variant.toUpperCase()} uses ${expected}.`,
      },
    ];
  }
  return [];
}

export function lowConfidenceIssues(
  cards: readonly CardObservation[],
  threshold = 0.55,
): ValidationIssue[] {
  const low = cards.filter((c) => c.status === 'identified' && c.confidence.score < threshold);
  if (low.length === 0) return [];
  return [
    {
      code: 'low-confidence',
      severity: 'warning',
      message: `${low.length} card identification${low.length === 1 ? ' is' : 's are'} below the confidence threshold.`,
      slots: low.map((c) => c.slot),
    },
  ];
}

export function allCardObservations(table: TableObservation): CardObservation[] {
  return [...table.board, ...table.players.flatMap((p) => p.holeCards)];
}

/** Full validation of a single-frame table observation. */
export function validateTable(table: TableObservation): ValidationIssue[] {
  const cards = allCardObservations(table);
  return [
    ...validateVariant(table.variant.value),
    ...validateBoard(
      table.board,
      table.street.provenance === 'observed' ? table.street.value : undefined,
    ),
    ...table.players.flatMap((p) =>
      validateHoleCards(
        table.variant.value,
        p.holeCards.filter((h) => h.status !== 'not-visible'),
        p.seat,
      ),
    ),
    ...findDuplicateObservations(cards),
    ...lowConfidenceIssues(cards),
  ];
}

/** Street implied by the number of visible community cards. */
export function streetFromBoardCount(n: number): BettingStreet {
  switch (n) {
    case 0:
      return 'preflop';
    case 3:
      return 'flop';
    case 4:
      return 'turn';
    case 5:
      return 'river';
    default:
      return 'unknown';
  }
}

/** Marks observations involved in a duplicate conflict as unidentified (identity unknown). */
export function demoteConflicts(
  cards: readonly CardObservation[],
  issues: readonly ValidationIssue[],
): CardObservation[] {
  const conflicted = new Set(
    issues.filter((i) => i.code === 'duplicate-card').flatMap((i) => i.slots ?? []),
  );
  return cards.map((c) =>
    conflicted.has(c.slot)
      ? {
          ...c,
          card: null,
          status: 'unidentified',
          confidence: { score: 0, level: 'rejected' },
          alternatives: c.card
            ? [{ card: c.card, score: c.confidence.score }, ...(c.alternatives ?? [])]
            : c.alternatives,
        }
      : c,
  );
}
