/**
 * Canonical card primitives shared by every RiverVanta package.
 *
 * A card has two equivalent representations:
 *  - `Card` objects (`{ rank: 'A', suit: 's' }`) for readable APIs and serialisation;
 *  - integer codes `0..51` (`rankIndex * 4 + suitIndex`) for hot loops in the evaluator.
 */

export const CARD_RANKS = [
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  'T',
  'J',
  'Q',
  'K',
  'A',
] as const;
export const CARD_SUITS = ['s', 'h', 'd', 'c'] as const;

export type CardRank = (typeof CARD_RANKS)[number];
export type CardSuit = (typeof CARD_SUITS)[number];

export interface Card {
  readonly rank: CardRank;
  readonly suit: CardSuit;
}

/** Two-character card code such as `As`, `Td`, `2c`. */
export type CardCode = `${CardRank}${CardSuit}`;

export const SUIT_NAMES: Record<CardSuit, string> = {
  s: 'spades',
  h: 'hearts',
  d: 'diamonds',
  c: 'clubs',
};

export const SUIT_SYMBOLS: Record<CardSuit, string> = {
  s: '♠',
  h: '♥',
  d: '♦',
  c: '♣',
};

export const RANK_NAMES: Record<CardRank, string> = {
  '2': 'two',
  '3': 'three',
  '4': 'four',
  '5': 'five',
  '6': 'six',
  '7': 'seven',
  '8': 'eight',
  '9': 'nine',
  T: 'ten',
  J: 'jack',
  Q: 'queen',
  K: 'king',
  A: 'ace',
};

export class CardParseError extends Error {
  constructor(
    message: string,
    readonly input: string,
  ) {
    super(message);
    this.name = 'CardParseError';
  }
}

export function isCardRank(value: string): value is CardRank {
  return (CARD_RANKS as readonly string[]).includes(value);
}

export function isCardSuit(value: string): value is CardSuit {
  return (CARD_SUITS as readonly string[]).includes(value);
}

export function rankIndex(rank: CardRank): number {
  return CARD_RANKS.indexOf(rank);
}

export function suitIndex(suit: CardSuit): number {
  return CARD_SUITS.indexOf(suit);
}

export function cardToCode(card: Card): CardCode {
  return `${card.rank}${card.suit}`;
}

export function cardToInt(card: Card): number {
  return rankIndex(card.rank) * 4 + suitIndex(card.suit);
}

export function intToCard(code: number): Card {
  if (!Number.isInteger(code) || code < 0 || code > 51) {
    throw new CardParseError(`Card integer out of range: ${code}`, String(code));
  }
  return { rank: CARD_RANKS[code >> 2]!, suit: CARD_SUITS[code & 3]! };
}

export function intToCode(code: number): CardCode {
  return cardToCode(intToCard(code));
}

/**
 * Parses a single card. Accepts `As`, `aS`, `10h`, `Th`, and suit symbols (`A♠`).
 */
export function parseCard(input: string): Card {
  const raw = input.trim();
  if (raw.length < 2 || raw.length > 3) {
    throw new CardParseError(`Invalid card "${input}"`, input);
  }
  let rankPart = raw.slice(0, -1).toUpperCase();
  let suitPart = raw.slice(-1);
  if (rankPart === '10') rankPart = 'T';
  const symbolToSuit: Record<string, CardSuit> = { '♠': 's', '♥': 'h', '♦': 'd', '♣': 'c' };
  suitPart = symbolToSuit[suitPart] ?? suitPart.toLowerCase();
  if (!isCardRank(rankPart)) throw new CardParseError(`Invalid rank in "${input}"`, input);
  if (!isCardSuit(suitPart)) throw new CardParseError(`Invalid suit in "${input}"`, input);
  return { rank: rankPart, suit: suitPart };
}

/**
 * Parses a sequence of cards, e.g. `"AsKd"`, `"As Kd 7c"`, `"As,Kd"`.
 * Duplicates are rejected.
 */
export function parseCards(input: string): Card[] {
  const compact = input.replace(/[\s,]+/g, '');
  const cards: Card[] = [];
  let i = 0;
  while (i < compact.length) {
    const take = compact.startsWith('10', i) ? 3 : 2;
    cards.push(parseCard(compact.slice(i, i + take)));
    i += take;
  }
  const dupes = findDuplicateCards(cards);
  if (dupes.length > 0) {
    throw new CardParseError(`Duplicate card(s): ${dupes.map(cardToCode).join(', ')}`, input);
  }
  return cards;
}

export function cardsEqual(a: Card, b: Card): boolean {
  return a.rank === b.rank && a.suit === b.suit;
}

export function findDuplicateCards(cards: readonly Card[]): Card[] {
  const seen = new Set<number>();
  const dupes: Card[] = [];
  for (const card of cards) {
    const id = cardToInt(card);
    if (seen.has(id)) dupes.push(card);
    seen.add(id);
  }
  return dupes;
}

export function fullDeck(): Card[] {
  const deck: Card[] = [];
  for (let i = 0; i < 52; i++) deck.push(intToCard(i));
  return deck;
}

export function formatCard(card: Card, style: 'code' | 'symbol' = 'code'): string {
  if (style === 'symbol')
    return `${card.rank === 'T' ? '10' : card.rank}${SUIT_SYMBOLS[card.suit]}`;
  return cardToCode(card);
}

export function formatCards(cards: readonly Card[], style: 'code' | 'symbol' = 'code'): string {
  return cards.map((c) => formatCard(c, style)).join(' ');
}

export function describeCard(card: Card): string {
  return `${RANK_NAMES[card.rank]} of ${SUIT_NAMES[card.suit]}`;
}
