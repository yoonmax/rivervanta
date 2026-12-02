import type { Card } from '@rivervanta/shared';
import { CARD_SPEC } from '../spec';
import { glyphPrimitives, suitPrimitives, type Primitive } from './scene';

/**
 * Original synthetic *coloured-face* card design (four-colour convention: white glyphs on
 * spade-black, heart-red, diamond-blue and club-green faces). Used to test the
 * retrospective third-party reader in CI without any third-party imagery.
 */
export const COLOURED_FACES: Record<Card['suit'], string> = {
  s: '#1C1F26',
  h: '#D9383E',
  d: '#3A78E8',
  c: '#2FA24A',
};

export interface ColouredTheme {
  readonly faces: Record<Card['suit'], string>;
  readonly ink: string;
  readonly felt: string;
}

/** Classic: saturated faces, white ink, blue felt. */
export const CLASSIC_THEME: ColouredTheme = {
  faces: COLOURED_FACES,
  ink: '#F4F6FA',
  felt: '#1E3C9A',
};

/**
 * Pastel: the same convention in other shades — slate-lavender diamonds, lime clubs — with
 * cream ink on purple felt. Exercises the theme-independent face and glyph tests.
 */
export const PASTEL_THEME: ColouredTheme = {
  faces: { s: '#22191E', h: '#EE1A14', d: '#918CB9', c: '#ADBE00' },
  ink: '#FFEBA0',
  felt: '#3A3470',
};

export function colouredCardPrimitives(
  card: Card,
  x: number,
  y: number,
  scale: number,
  theme: ColouredTheme = CLASSIC_THEME,
): Primitive[] {
  const { card: c, layout } = CARD_SPEC;
  const ink = theme.ink;
  const w = c.width * scale;
  const h = c.height * scale;
  const rb = layout.rankBox;
  return [
    { t: 'rect', x, y, w, h, r: c.radius * scale, fill: theme.faces[card.suit] },
    ...glyphPrimitives(
      card.rank,
      x + rb.x * scale,
      y + rb.y * scale,
      rb.w * scale,
      rb.h * scale,
      layout.rankStroke * scale,
      ink,
    ),
    ...suitPrimitives(
      card.suit,
      x + layout.smallSuitBox.x * scale,
      y + layout.smallSuitBox.y * scale,
      layout.smallSuitBox.w * scale,
      ink,
    ),
    ...suitPrimitives(card.suit, x + 40 * scale, y + 62 * scale, 50 * scale, ink),
  ];
}

/** A third-party-style table: blue felt, a board row and two hero cards, no markers. */
export function colouredTable(
  board: readonly Card[],
  hero: readonly Card[],
  width = 1080,
  height = 1500,
  theme: ColouredTheme = CLASSIC_THEME,
): Primitive[] {
  const s = width / 1080;
  const prims: Primitive[] = [
    { t: 'rect', x: 0, y: 0, w: width, h: height, r: 0, fill: '#0B0E14' },
    { t: 'rect', x: 60 * s, y: 120 * s, w: 960 * s, h: 1260 * s, r: 420 * s, fill: theme.felt },
  ];
  board.forEach((c, i) =>
    prims.push(...colouredCardPrimitives(c, (190 + i * 145) * s, 560 * s, 1.3 * s, theme)),
  );
  hero.forEach((c, i) =>
    prims.push(...colouredCardPrimitives(c, (420 + i * 125) * s, 1080 * s, 1.2 * s, theme)),
  );
  return prims;
}
