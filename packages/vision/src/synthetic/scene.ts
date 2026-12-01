import type { Card, PlayerStatus } from '@rivervanta/shared';
import {
  BOARD_CARD_SCALE,
  BOARD_SLOTS,
  CARD_SPEC,
  CODE_STRIP,
  MARKER_CENTERS,
  MARKER_INNER_RATIO,
  MARKER_SIZE,
  POT_DIGIT_HEIGHT,
  POT_REGION,
  SCENE_COLORS,
  SCENE_HEIGHT,
  SCENE_WIDTH,
  SEAT_LAYOUTS,
  STACK_DIGIT_HEIGHT,
  encodeSessionCode,
  glyphFor,
  type Polyline,
} from '../spec';

/**
 * Resolution-independent display list for the controlled RiverVanta scene and for
 * individual cards. Two backends render it: Canvas 2D (browser) and a deterministic
 * software rasteriser (tests, workers without canvas, fixture generation).
 */

export type Primitive =
  | { t: 'rect'; x: number; y: number; w: number; h: number; r: number; fill: string }
  | {
      t: 'rectStroke';
      x: number;
      y: number;
      w: number;
      h: number;
      r: number;
      color: string;
      width: number;
    }
  | { t: 'poly'; pts: readonly number[]; fill: string }
  | { t: 'circle'; cx: number; cy: number; r: number; fill: string }
  | { t: 'stroke'; pts: readonly number[]; width: number; color: string }
  /** Decorative only; ignored by the software rasteriser and never used for recognition. */
  | {
      t: 'text';
      x: number;
      y: number;
      text: string;
      size: number;
      color: string;
      align: 'left' | 'center' | 'right';
      weight: number;
      mono: boolean;
    };

export interface SceneSeat {
  readonly seat: number;
  readonly status: PlayerStatus;
  readonly stack: number | null;
  /** `hidden` = face-down backs, `none` = no cards, or two face-up cards. */
  readonly cards: 'hidden' | 'none' | readonly Card[];
  readonly isDealer: boolean;
  readonly label?: string;
}

export interface SceneState {
  readonly sessionCode: number;
  readonly board: readonly (Card | null)[];
  readonly pot: number | null;
  readonly seats: readonly SceneSeat[];
  readonly caption?: string;
  /** When false the fiducial markers and code strip are omitted (unsupported-input tests). */
  readonly markers?: boolean;
}

/* ------------------------------------------------------------------ */
/* Card primitives                                                     */
/* ------------------------------------------------------------------ */

function transformPolyline(
  line: Polyline,
  ox: number,
  oy: number,
  sx: number,
  sy: number,
): number[] {
  const out: number[] = [];
  for (const [x, y] of line) out.push(ox + x * sx, oy + y * sy);
  return out;
}

function rotate180(pts: number[], cx: number, cy: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < pts.length; i += 2) out.push(2 * cx - pts[i]!, 2 * cy - pts[i + 1]!);
  return out;
}

/** Glyph strokes inside a box (glyph grid is 10 × 16). */
export function glyphPrimitives(
  ch: string,
  x: number,
  y: number,
  w: number,
  h: number,
  strokeWidth: number,
  color: string,
): Primitive[] {
  return glyphFor(ch).map((line) => ({
    t: 'stroke' as const,
    pts: transformPolyline(line, x, y, w / 10, h / 16),
    width: strokeWidth,
    color,
  }));
}

export function suitPrimitives(
  suit: Card['suit'],
  x: number,
  y: number,
  size: number,
  color: string,
): Primitive[] {
  const shape = CARD_SPEC.suits[suit];
  const s = size / 10;
  const prims: Primitive[] = [];
  for (const [cx, cy, r] of shape.circles)
    prims.push({ t: 'circle', cx: x + cx * s, cy: y + cy * s, r: r * s, fill: color });
  for (const poly of shape.polygons)
    prims.push({ t: 'poly', pts: transformPolyline(poly, x, y, s, s), fill: color });
  return prims;
}

/** Face-up card with its top-left corner at (x, y) and the given scale (1 = 100 × 140). */
export function cardPrimitives(card: Card, x: number, y: number, scale: number): Primitive[] {
  const { card: c, layout, ink } = CARD_SPEC;
  const color = ink[card.suit];
  const prims: Primitive[] = [
    { t: 'rect', x, y, w: c.width * scale, h: c.height * scale, r: c.radius * scale, fill: c.face },
  ];
  const rb = layout.rankBox;
  const corner: Primitive[] = [
    ...glyphPrimitives(
      card.rank,
      x + rb.x * scale,
      y + rb.y * scale,
      rb.w * scale,
      rb.h * scale,
      layout.rankStroke * scale,
      color,
    ),
    ...suitPrimitives(
      card.suit,
      x + layout.smallSuitBox.x * scale,
      y + layout.smallSuitBox.y * scale,
      layout.smallSuitBox.w * scale,
      color,
    ),
  ];
  prims.push(...corner);
  const bb = layout.bigSuitBox;
  prims.push(...suitPrimitives(card.suit, x + bb.x * scale, y + bb.y * scale, bb.w * scale, color));
  if (layout.mirrorBottom) {
    const cx = x + (c.width * scale) / 2;
    const cy = y + (c.height * scale) / 2;
    for (const p of corner) {
      if (p.t === 'stroke') prims.push({ ...p, pts: rotate180([...p.pts], cx, cy) });
      else if (p.t === 'poly') prims.push({ ...p, pts: rotate180([...p.pts], cx, cy) });
      else if (p.t === 'circle') prims.push({ ...p, cx: 2 * cx - p.cx, cy: 2 * cy - p.cy });
    }
  }
  return prims;
}

/** Face-down card back: original RiverVanta chevron pattern. */
export function cardBackPrimitives(x: number, y: number, scale: number): Primitive[] {
  const { card: c } = CARD_SPEC;
  const w = c.width * scale;
  const h = c.height * scale;
  const prims: Primitive[] = [
    { t: 'rect', x, y, w, h, r: c.radius * scale, fill: c.back.base },
    {
      t: 'rectStroke',
      x: x + 5 * scale,
      y: y + 5 * scale,
      w: w - 10 * scale,
      h: h - 10 * scale,
      r: 5 * scale,
      color: c.back.border,
      width: 1.6 * scale,
    },
  ];
  for (let i = 0; i < 4; i++) {
    const yy = y + (34 + i * 22) * scale;
    prims.push({
      t: 'stroke',
      pts: [x + 22 * scale, yy, x + w / 2, yy + 14 * scale, x + w - 22 * scale, yy],
      width: 2.4 * scale,
      color: c.back.line,
    });
  }
  return prims;
}

/* ------------------------------------------------------------------ */
/* Numbers                                                             */
/* ------------------------------------------------------------------ */

export function formatChips(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(2).replace(/0$/, '').replace(/\.$/, '');
}

export const DIGIT_ASPECT = 10 / 16;
export const DIGIT_GAP_RATIO = 0.32;

export function numberWidth(text: string, height: number): number {
  const w = height * DIGIT_ASPECT;
  const gap = height * DIGIT_GAP_RATIO;
  let total = 0;
  for (const ch of text) total += (ch === '.' ? w * 0.5 : w) + gap;
  return Math.max(0, total - gap);
}

/** Renders digits with the shared stroke glyphs, centred on (cx, cy). */
export function numberPrimitives(
  text: string,
  cx: number,
  cy: number,
  height: number,
  color: string,
): Primitive[] {
  const w = height * DIGIT_ASPECT;
  const gap = height * DIGIT_GAP_RATIO;
  const stroke = Math.max(1.2, height * 0.13);
  let x = cx - numberWidth(text, height) / 2;
  const y = cy - height / 2;
  const prims: Primitive[] = [];
  for (const ch of text) {
    if (ch === '.') {
      prims.push({
        t: 'circle',
        cx: x + w * 0.25,
        cy: y + height * 0.92,
        r: stroke * 0.7,
        fill: color,
      });
      x += w * 0.5 + gap;
      continue;
    }
    prims.push(...glyphPrimitives(ch, x, y, w, height, stroke, color));
    x += w + gap;
  }
  return prims;
}

/* ------------------------------------------------------------------ */
/* Full scene                                                          */
/* ------------------------------------------------------------------ */

const STATUS_COLOR: Record<PlayerStatus, string> = {
  active: SCENE_COLORS.statusActive,
  folded: SCENE_COLORS.statusFolded,
  'all-in': SCENE_COLORS.statusAllIn,
  'sitting-out': SCENE_COLORS.statusFolded,
  empty: SCENE_COLORS.statusFolded,
  unknown: SCENE_COLORS.statusFolded,
};

export function buildScene(state: SceneState): Primitive[] {
  const P: Primitive[] = [
    { t: 'rect', x: 0, y: 0, w: SCENE_WIDTH, h: SCENE_HEIGHT, r: 0, fill: SCENE_COLORS.background },
    { t: 'rect', x: 150, y: 110, w: 1300, h: 690, r: 330, fill: SCENE_COLORS.felt },
    {
      t: 'rectStroke',
      x: 150,
      y: 110,
      w: 1300,
      h: 690,
      r: 330,
      color: SCENE_COLORS.feltBorder,
      width: 3,
    },
    {
      t: 'text',
      x: 800,
      y: 330,
      text: 'RIVERVANTA · CONTROLLED SIMULATION',
      size: 15,
      color: '#3B4A68',
      align: 'center',
      weight: 600,
      mono: true,
    },
  ];

  if (state.markers !== false) {
    for (const c of MARKER_CENTERS) {
      const s = MARKER_SIZE;
      const inner = s * MARKER_INNER_RATIO;
      P.push({
        t: 'rect',
        x: c.x - s / 2,
        y: c.y - s / 2,
        w: s,
        h: s,
        r: 0,
        fill: SCENE_COLORS.marker,
      });
      P.push({
        t: 'rect',
        x: c.x - inner / 2,
        y: c.y - inner / 2,
        w: inner,
        h: inner,
        r: 0,
        fill: SCENE_COLORS.markerInner,
      });
    }
    const bits = encodeSessionCode(state.sessionCode);
    const { x, y, cell } = CODE_STRIP;
    P.push({
      t: 'rectStroke',
      x: x - 4,
      y: y - 4,
      w: cell * 16 + 8,
      h: cell + 8,
      r: 3,
      color: SCENE_COLORS.codeFrame,
      width: 2,
    });
    bits.forEach((b, i) => {
      if (b)
        P.push({
          t: 'rect',
          x: x + i * cell + 2,
          y: y + 2,
          w: cell - 4,
          h: cell - 4,
          r: 0,
          fill: SCENE_COLORS.codeOn,
        });
    });
  }

  BOARD_SLOTS.forEach((slot, i) => {
    const card = state.board[i] ?? null;
    if (card) P.push(...cardPrimitives(card, slot.x, slot.y, BOARD_CARD_SCALE));
    else
      P.push({
        t: 'rectStroke',
        x: slot.x,
        y: slot.y,
        w: slot.width,
        h: slot.height,
        r: 7,
        color: SCENE_COLORS.slot,
        width: 2,
      });
  });

  if (state.pot !== null) {
    P.push({
      t: 'text',
      x: 800,
      y: POT_REGION.y - 6,
      text: 'POT',
      size: 13,
      color: SCENE_COLORS.muted,
      align: 'center',
      weight: 600,
      mono: true,
    });
    P.push(
      ...numberPrimitives(
        formatChips(state.pot),
        800,
        POT_REGION.y + POT_REGION.height / 2,
        POT_DIGIT_HEIGHT,
        SCENE_COLORS.text,
      ),
    );
  }

  for (const s of state.seats) {
    const layout = SEAT_LAYOUTS[s.seat];
    if (!layout || s.status === 'empty') continue;
    const { plate } = layout;
    P.push({
      t: 'rect',
      x: plate.x,
      y: plate.y,
      w: plate.width,
      h: plate.height,
      r: 10,
      fill: SCENE_COLORS.plate,
    });
    P.push({
      t: 'rectStroke',
      x: plate.x,
      y: plate.y,
      w: plate.width,
      h: plate.height,
      r: 10,
      color: SCENE_COLORS.plateBorder,
      width: 2,
    });
    const strip = layout.statusStrip;
    P.push({
      t: 'rect',
      x: strip.x,
      y: strip.y,
      w: strip.width,
      h: strip.height,
      r: 3,
      fill: STATUS_COLOR[s.status],
    });
    P.push({
      t: 'text',
      x: plate.x + 24,
      y: plate.y + 18,
      text:
        (s.label ?? (s.seat === 0 ? 'HERO' : `SEAT ${s.seat}`)) +
        (s.status === 'folded' ? ' · FOLD' : s.status === 'all-in' ? ' · ALL-IN' : ''),
      size: 12,
      color: SCENE_COLORS.muted,
      align: 'left',
      weight: 600,
      mono: true,
    });
    if (s.stack !== null) {
      const r = layout.stackRegion;
      P.push(
        ...numberPrimitives(
          formatChips(s.stack),
          r.x + r.width / 2,
          r.y + r.height / 2,
          STACK_DIGIT_HEIGHT,
          SCENE_COLORS.text,
        ),
      );
    }
    if (s.isDealer) {
      P.push({ t: 'circle', cx: layout.dealer.x, cy: layout.dealer.y, r: 13, fill: '#F0F4FF' });
      P.push({
        t: 'text',
        x: layout.dealer.x,
        y: layout.dealer.y + 5,
        text: 'D',
        size: 14,
        color: '#090C12',
        align: 'center',
        weight: 700,
        mono: false,
      });
    }
    if (s.cards === 'hidden') {
      for (const box of layout.cards) P.push(...cardBackPrimitives(box.x, box.y, layout.cardScale));
    } else if (s.cards !== 'none') {
      s.cards.forEach((card, i) => {
        const box = layout.cards[i];
        if (box) P.push(...cardPrimitives(card, box.x, box.y, layout.cardScale));
      });
    }
  }

  if (state.caption) {
    P.push({
      t: 'text',
      x: 800,
      y: 872,
      text: state.caption,
      size: 16,
      color: SCENE_COLORS.muted,
      align: 'center',
      weight: 500,
      mono: false,
    });
  }
  return P;
}
