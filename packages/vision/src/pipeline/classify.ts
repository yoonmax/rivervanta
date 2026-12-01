import {
  CARD_RANKS,
  CARD_SUITS,
  type BoundingBox,
  type CardRank,
  type CardSuit,
  type ClassifierKind,
} from '@rivervanta/shared';
import { cropResize } from '../image/ops';
import type { RgbaImage } from '../image/types';
import {
  RANK_ROI,
  SUIT_ROI,
  colorFeature,
  getTemplates,
  inkMap,
  normalise,
  suitColorPrototypes,
  type Template,
} from './templates';

/**
 * Stage 4 — card classification.
 * The baseline classifier is hybrid classical CV:
 *   rank  = normalised cross-correlation (NCC) of the corner index against glyph templates;
 *   suit  = NCC of the centre pip against suit templates, fused with white-balanced ink colour.
 * Every classifier returns full score vectors so downstream stages can reason about
 * ambiguity instead of receiving a bare label.
 */

export interface CardClassification {
  readonly rank: CardRank;
  readonly suit: CardSuit;
  /** Per-rank scores in CARD_RANKS order (higher is better, roughly 0..1). */
  readonly rankScores: readonly number[];
  readonly suitScores: readonly number[];
  readonly rankConfidence: number;
  readonly suitConfidence: number;
  /** Overall identity confidence in [0, 1]. */
  readonly confidence: number;
}

export interface CardClassifier {
  readonly kind: ClassifierKind;
  readonly version: string;
  classify(image: RgbaImage, boxes: readonly BoundingBox[]): Promise<CardClassification[]>;
  dispose?(): void;
}

const PAD = 3;

function roiBox(
  card: BoundingBox,
  roi: { x: number; y: number; w: number; h: number; outW: number; outH: number },
): BoundingBox {
  const sx = card.width / 100;
  const sy = card.height / 140;
  const padX = (PAD / roi.outW) * roi.w;
  const padY = (PAD / roi.outH) * roi.h;
  return {
    x: card.x + (roi.x - padX) * sx,
    y: card.y + (roi.y - padY) * sy,
    width: (roi.w + 2 * padX) * sx,
    height: (roi.h + 2 * padY) * sy,
  };
}

/** Best NCC of a template slid over a padded ink map. */
export function bestNcc(ink: Float32Array, inkW: number, tpl: Template): number {
  const { width: tw, height: th, norm } = tpl;
  const window = new Float32Array(tw * th);
  let best = -1;
  for (let oy = 0; oy + th <= ink.length / inkW; oy++) {
    for (let ox = 0; ox + tw <= inkW; ox++) {
      for (let y = 0; y < th; y++) {
        const row = (oy + y) * inkW + ox;
        for (let x = 0; x < tw; x++) window[y * tw + x] = ink[row + x]!;
      }
      const w = normalise(window);
      if (!w) continue;
      let s = 0;
      for (let i = 0; i < w.length; i++) s += w[i]! * norm[i]!;
      if (s > best) best = s;
    }
  }
  return best;
}

function margin(scores: readonly number[]): { best: number; index: number; second: number } {
  let index = 0;
  for (let i = 1; i < scores.length; i++) if (scores[i]! > scores[index]!) index = i;
  let second = -Infinity;
  for (let i = 0; i < scores.length; i++)
    if (i !== index && scores[i]! > second) second = scores[i]!;
  return { best: scores[index]!, index, second };
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/** Estimates the card face colour as the brightest decile of the card crop. */
function faceColor(card: RgbaImage): [number, number, number] {
  const d = card.data;
  const lumas: { l: number; i: number }[] = [];
  for (let i = 0; i < d.length; i += 4) lumas.push({ l: d[i]! + d[i + 1]! + d[i + 2]!, i });
  lumas.sort((a, b) => b.l - a.l);
  const top = lumas.slice(0, Math.max(1, Math.floor(lumas.length * 0.1)));
  const acc = [0, 0, 0];
  for (const { i } of top) {
    acc[0]! += d[i]!;
    acc[1]! += d[i + 1]!;
    acc[2]! += d[i + 2]!;
  }
  return [acc[0]! / top.length, acc[1]! / top.length, acc[2]! / top.length];
}

/** Mean colour of strongly inked pixels in the suit ROI. */
function inkColor(suit: RgbaImage, ink: Float32Array): [number, number, number] | null {
  const d = suit.data;
  const acc = [0, 0, 0];
  let n = 0;
  for (let j = 0; j < ink.length; j++) {
    if (ink[j]! < 0.6) continue;
    acc[0]! += d[j * 4]!;
    acc[1]! += d[j * 4 + 1]!;
    acc[2]! += d[j * 4 + 2]!;
    n++;
  }
  if (n < 6) return null;
  return [acc[0]! / n, acc[1]! / n, acc[2]! / n];
}

const COLOR_SIGMA = 0.09;

export function classifyCardTemplate(image: RgbaImage, box: BoundingBox): CardClassification {
  const { ranks, suits } = getTemplates();
  const rankImg = cropResize(
    image,
    roiBox(box, RANK_ROI),
    RANK_ROI.outW + 2 * PAD,
    RANK_ROI.outH + 2 * PAD,
  );
  const rankInk = inkMap(rankImg).data;
  const rankScores = ranks.map((t) => bestNcc(rankInk, RANK_ROI.outW + 2 * PAD, t));

  const suitImg = cropResize(
    image,
    roiBox(box, SUIT_ROI),
    SUIT_ROI.outW + 2 * PAD,
    SUIT_ROI.outH + 2 * PAD,
  );
  const suitInkImg = inkMap(suitImg);
  const shapeScores = suits.map((t) => bestNcc(suitInkImg.data, SUIT_ROI.outW + 2 * PAD, t));

  const cardImg = cropResize(image, box, 40, 56);
  const face = faceColor(cardImg);
  const ink = inkColor(suitImg, suitInkImg.data);
  const protos = suitColorPrototypes();
  const colorScores = CARD_SUITS.map((s) => {
    if (!ink) return 0.25;
    const f = colorFeature(ink, face);
    const p = protos[s];
    // Luma differences are down-weighted: exposure changes them more than chromaticity.
    const d2 =
      (f[0] - p[0]) ** 2 + (f[1] - p[1]) ** 2 + (f[2] - p[2]) ** 2 + 0.25 * (f[3] - p[3]) ** 2;
    return Math.exp(-d2 / (2 * COLOR_SIGMA * COLOR_SIGMA));
  });
  const suitScores = shapeScores.map((s, i) => 0.55 * Math.max(0, s) + 0.45 * colorScores[i]!);

  const r = margin(rankScores);
  const s = margin(suitScores);
  const rankConfidence = clamp01((r.best - 0.45) / 0.35) * clamp01((r.best - r.second) / 0.12);
  const suitConfidence = clamp01((s.best - 0.35) / 0.35) * clamp01((s.best - s.second) / 0.15);
  return {
    rank: CARD_RANKS[r.index]!,
    suit: CARD_SUITS[s.index]!,
    rankScores,
    suitScores,
    rankConfidence,
    suitConfidence,
    confidence: Math.sqrt(rankConfidence * suitConfidence),
  };
}

export class TemplateCardClassifier implements CardClassifier {
  readonly kind = 'template' as const;
  readonly version = 'template-ncc-1';
  async classify(image: RgbaImage, boxes: readonly BoundingBox[]): Promise<CardClassification[]> {
    return boxes.map((b) => classifyCardTemplate(image, b));
  }
}

/** Normalised card crop used by learned classifiers (RGB, 48 × 64). */
export const LEARNED_INPUT = { width: 48, height: 64 } as const;

export function cropForLearned(image: RgbaImage, box: BoundingBox): RgbaImage {
  return cropResize(image, box, LEARNED_INPUT.width, LEARNED_INPUT.height);
}
