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

export function colouredCardPrimitives(
  card: Card,
  x: number,
  y: number,
  scale: number,
): Primitive[] {
  const { card: c, layout } = CARD_SPEC;
  const w = c.width * scale;
  const h = c.height * scale;
  const rb = layout.rankBox;
  return [
    { t: 'rect', x, y, w, h, r: c.radius * scale, fill: COLOURED_FACES[card.suit] },
    ...glyphPrimitives(
      card.rank,
      x + rb.x * scale,
      y + rb.y * scale,
      rb.w * scale,
      rb.h * scale,
      layout.rankStroke * scale,
      '#F4F6FA',
    ),
    ...suitPrimitives(
      card.suit,
      x + layout.smallSuitBox.x * scale,
      y + layout.smallSuitBox.y * scale,
      layout.smallSuitBox.w * scale,
      '#F4F6FA',
    ),
    ...suitPrimitives(card.suit, x + 40 * scale, y + 62 * scale, 50 * scale, '#F4F6FA'),
  ];
}

/** A third-party-style table: blue felt, a board row and two hero cards, no markers. */
export function colouredTable(
  board: readonly Card[],
  hero: readonly Card[],
  width = 1080,
  height = 1500,
): Primitive[] {
  const s = width / 1080;
  const prims: Primitive[] = [
    { t: 'rect', x: 0, y: 0, w: width, h: height, r: 0, fill: '#0B0E14' },
    { t: 'rect', x: 60 * s, y: 120 * s, w: 960 * s, h: 1260 * s, r: 420 * s, fill: '#1E3C9A' },
  ];
  board.forEach((c, i) =>
    prims.push(...colouredCardPrimitives(c, (190 + i * 145) * s, 560 * s, 1.3 * s)),
  );
  hero.forEach((c, i) =>
    prims.push(...colouredCardPrimitives(c, (420 + i * 125) * s, 1080 * s, 1.2 * s)),
  );
  return prims;
}
