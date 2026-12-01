import type { BoundingBox, CardRank, CardSuit, Point } from '@rivervanta/shared';
import cardSpecJson from './card-spec.json';

/**
 * Typed access to the shared RiverVanta synthetic design specification.
 * The same JSON is consumed by `research/` so that synthetic training data and the
 * in-browser renderer draw geometrically identical cards.
 */

export type Polyline = readonly (readonly [number, number])[];

export interface SuitShape {
  readonly polygons: readonly Polyline[];
  readonly circles: readonly (readonly [number, number, number])[];
}

export interface CardSpec {
  readonly version: number;
  readonly card: {
    readonly width: number;
    readonly height: number;
    readonly radius: number;
    readonly face: string;
    readonly back: { readonly base: string; readonly line: string; readonly border: string };
  };
  readonly ink: Record<CardSuit, string>;
  readonly layout: {
    readonly rankBox: { x: number; y: number; w: number; h: number };
    readonly rankStroke: number;
    readonly smallSuitBox: { x: number; y: number; w: number; h: number };
    readonly bigSuitBox: { x: number; y: number; w: number; h: number };
    readonly mirrorBottom: boolean;
  };
  readonly glyphs: Record<string, readonly Polyline[]>;
  readonly suits: Record<CardSuit, SuitShape>;
}

export const CARD_SPEC = cardSpecJson as unknown as CardSpec;

export function glyphFor(rank: CardRank | string): readonly Polyline[] {
  const g = CARD_SPEC.glyphs[rank];
  if (!g) throw new Error(`No glyph for "${rank}"`);
  return g;
}

/* ------------------------------------------------------------------ */
/* Controlled scene layout (canonical 1600 × 900 display)              */
/* ------------------------------------------------------------------ */

export const SCENE_WIDTH = 1600;
export const SCENE_HEIGHT = 900;

export const SCENE_COLORS = {
  background: '#090C12',
  felt: '#0F1624',
  feltBorder: '#22304A',
  slot: '#1A2336',
  plate: '#151C29',
  plateBorder: '#2A3550',
  text: '#E8EEFA',
  muted: '#8D9BB1',
  accent: '#567EF4',
  statusActive: '#567EF4',
  statusFolded: '#3A4356',
  statusAllIn: '#F2BC63',
  marker: '#FFFFFF',
  markerInner: '#090C12',
  codeOn: '#F0F4FF',
  codeOff: '#090C12',
  codeFrame: '#2A3550',
} as const;

export const MARKER_SIZE = 72;
export const MARKER_MARGIN = 20;
export const MARKER_INNER_RATIO = 0.5;

/** Marker centres in canonical coordinates: TL, TR, BR, BL. */
export const MARKER_CENTERS: readonly [Point, Point, Point, Point] = [
  { x: MARKER_MARGIN + MARKER_SIZE / 2, y: MARKER_MARGIN + MARKER_SIZE / 2 },
  { x: SCENE_WIDTH - MARKER_MARGIN - MARKER_SIZE / 2, y: MARKER_MARGIN + MARKER_SIZE / 2 },
  {
    x: SCENE_WIDTH - MARKER_MARGIN - MARKER_SIZE / 2,
    y: SCENE_HEIGHT - MARKER_MARGIN - MARKER_SIZE / 2,
  },
  { x: MARKER_MARGIN + MARKER_SIZE / 2, y: SCENE_HEIGHT - MARKER_MARGIN - MARKER_SIZE / 2 },
];

export const CODE_STRIP = {
  cells: 16,
  cell: 28,
  x: SCENE_WIDTH / 2 - 8 * 28,
  y: MARKER_MARGIN + MARKER_SIZE / 2 - 14,
} as const;

/** 16-bit signature: `10` sentinel, 10-bit session code, 4-bit checksum. */
export function encodeSessionCode(code: number): number[] {
  if (!Number.isInteger(code) || code < 0 || code > 1023)
    throw new RangeError('Session code must be 0..1023');
  const bits = [1, 0];
  for (let i = 9; i >= 0; i--) bits.push((code >> i) & 1);
  const checksum = sessionChecksum(code);
  for (let i = 3; i >= 0; i--) bits.push((checksum >> i) & 1);
  return bits;
}

export function sessionChecksum(code: number): number {
  return ((code ^ (code >> 4) ^ (code >> 8)) & 0xf) ^ 0b1010;
}

export function decodeSessionBits(bits: readonly number[]): number | null {
  if (bits.length !== 16 || bits[0] !== 1 || bits[1] !== 0) return null;
  let code = 0;
  for (let i = 2; i < 12; i++) code = (code << 1) | (bits[i]! ? 1 : 0);
  let checksum = 0;
  for (let i = 12; i < 16; i++) checksum = (checksum << 1) | (bits[i]! ? 1 : 0);
  return checksum === sessionChecksum(code) ? code : null;
}

export const BOARD_CARD_SCALE = 0.92;
export const HERO_CARD_SCALE = 0.92;
export const VILLAIN_CARD_SCALE = 0.6;

export function cardBox(cx: number, cy: number, scale: number): BoundingBox {
  const w = CARD_SPEC.card.width * scale;
  const h = CARD_SPEC.card.height * scale;
  return { x: cx - w / 2, y: cy - h / 2, width: w, height: h };
}

export const BOARD_SLOTS: readonly BoundingBox[] = [0, 1, 2, 3, 4].map((i) =>
  cardBox(800 + (i - 2) * 106, 430, BOARD_CARD_SCALE),
);

export const POT_REGION: BoundingBox = { x: 640, y: 512, width: 320, height: 44 };
export const POT_DIGIT_HEIGHT = 26;

export interface SeatLayout {
  readonly seat: number;
  readonly plate: BoundingBox;
  readonly cards: readonly BoundingBox[];
  readonly cardScale: number;
  readonly stackRegion: BoundingBox;
  readonly statusStrip: BoundingBox;
  readonly dealer: Point;
}

function plateAt(cx: number, cy: number): BoundingBox {
  return { x: cx - 100, y: cy - 32, width: 200, height: 64 };
}

function seat(
  seatNo: number,
  cx: number,
  cy: number,
  cardCenters: readonly Point[],
  cardScale: number,
  dealer: Point,
): SeatLayout {
  const plate = plateAt(cx, cy);
  return {
    seat: seatNo,
    plate,
    cards: cardCenters.map((p) => cardBox(p.x, p.y, cardScale)),
    cardScale,
    stackRegion: { x: plate.x + 24, y: plate.y + 26, width: plate.width - 36, height: 30 },
    statusStrip: { x: plate.x + 6, y: plate.y + 8, width: 8, height: plate.height - 16 },
    dealer,
  };
}

/** Seat 0 is the hero (face-up hole cards); seats 1–5 are opponents. */
export const SEAT_LAYOUTS: readonly SeatLayout[] = [
  seat(
    0,
    800,
    750,
    [
      { x: 746, y: 640 },
      { x: 854, y: 640 },
    ],
    HERO_CARD_SCALE,
    { x: 930, y: 728 },
  ),
  seat(
    1,
    290,
    640,
    [
      { x: 430, y: 640 },
      { x: 496, y: 640 },
    ],
    VILLAIN_CARD_SCALE,
    { x: 290, y: 588 },
  ),
  seat(
    2,
    290,
    250,
    [
      { x: 430, y: 250 },
      { x: 496, y: 250 },
    ],
    VILLAIN_CARD_SCALE,
    { x: 290, y: 302 },
  ),
  seat(
    3,
    800,
    160,
    [
      { x: 767, y: 250 },
      { x: 833, y: 250 },
    ],
    VILLAIN_CARD_SCALE,
    { x: 930, y: 160 },
  ),
  seat(
    4,
    1310,
    250,
    [
      { x: 1104, y: 250 },
      { x: 1170, y: 250 },
    ],
    VILLAIN_CARD_SCALE,
    { x: 1310, y: 302 },
  ),
  seat(
    5,
    1310,
    640,
    [
      { x: 1104, y: 640 },
      { x: 1170, y: 640 },
    ],
    VILLAIN_CARD_SCALE,
    { x: 1310, y: 588 },
  ),
];

export const STACK_DIGIT_HEIGHT = 22;

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
