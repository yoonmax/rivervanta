import { CARD_RANKS, CARD_SUITS, type CardSuit } from '@rivervanta/shared';
import { CARD_SPEC, hexToRgb } from '../spec';
import { cropResize, minChannel } from '../image/ops';
import type { GrayImage, RgbaImage } from '../image/types';
import { rasterize } from '../synthetic/raster';
import { glyphPrimitives, suitPrimitives, DIGIT_ASPECT } from '../synthetic/scene';

/**
 * Template bank generated from the shared design spec at runtime — no binary assets.
 * Templates are "ink maps": 0 = face, 1 = full ink.
 */

/** Region of interest on the card (card units 100 × 140) and template resolution. */
export const RANK_ROI = { x: 5, y: 5, w: 24, h: 34.8, outW: 24, outH: 36 } as const;
export const SUIT_ROI = { x: 35, y: 45, w: 50, h: 50, outW: 30, outH: 30 } as const;
export const DIGIT_TEMPLATE = { w: 20, h: 32 } as const;

export interface Template {
  readonly label: string;
  readonly width: number;
  readonly height: number;
  /** Zero-mean, unit-norm values for fast NCC. */
  readonly norm: Float32Array;
}

export function inkMap(img: RgbaImage): GrayImage {
  const m = minChannel(img);
  const d = m.data;
  let max = 0;
  let min = 255;
  for (let i = 0; i < d.length; i++) {
    if (d[i]! > max) max = d[i]!;
    if (d[i]! < min) min = d[i]!;
  }
  const range = Math.max(1, max - min);
  for (let i = 0; i < d.length; i++) d[i] = (max - d[i]!) / range;
  return m;
}

export function normalise(values: Float32Array): Float32Array | null {
  let mean = 0;
  for (let i = 0; i < values.length; i++) mean += values[i]!;
  mean /= values.length;
  let ss = 0;
  const out = new Float32Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const v = values[i]! - mean;
    out[i] = v;
    ss += v * v;
  }
  if (ss < 1e-6) return null;
  const k = 1 / Math.sqrt(ss);
  for (let i = 0; i < out.length; i++) out[i]! *= k;
  return out;
}

function makeTemplate(label: string, ink: GrayImage): Template {
  const norm = normalise(ink.data);
  if (!norm) throw new Error(`Degenerate template ${label}`);
  return { label, width: ink.width, height: ink.height, norm };
}

const FACE = CARD_SPEC.card.face;

function renderRoi(
  prims: ReturnType<typeof glyphPrimitives>,
  roi: { x: number; y: number; w: number; h: number; outW: number; outH: number },
): RgbaImage {
  const scale = roi.outW / roi.w;
  const bg = {
    t: 'rect' as const,
    x: roi.x - 50,
    y: roi.y - 50,
    w: roi.w + 100,
    h: roi.h + 100,
    r: 0,
    fill: FACE,
  };
  return rasterize([bg, ...prims], roi.outW, roi.outH, scale, roi.x, roi.y);
}

let cache: { ranks: Template[]; suits: Template[]; digits: Template[] } | null = null;

/** Lazily builds and caches all templates (≈ 25 ms). */
export function getTemplates(): { ranks: Template[]; suits: Template[]; digits: Template[] } {
  if (cache) return cache;
  const { layout } = CARD_SPEC;
  const rb = layout.rankBox;
  const ranks = CARD_RANKS.map((rank) =>
    makeTemplate(
      rank,
      inkMap(
        renderRoi(
          glyphPrimitives(rank, rb.x, rb.y, rb.w, rb.h, layout.rankStroke, '#000000'),
          RANK_ROI,
        ),
      ),
    ),
  );
  const bb = layout.bigSuitBox;
  const suits = CARD_SUITS.map((suit) =>
    makeTemplate(
      suit,
      inkMap(renderRoi(suitPrimitives(suit, bb.x, bb.y, bb.w, '#000000'), SUIT_ROI)),
    ),
  );
  const digits = '0123456789'.split('').map((ch) => makeTemplate(ch, inkMap(renderDigit(ch))));
  cache = { ranks, suits, digits };
  return cache;
}

/** Aspect ratio (w / h) of each digit's ink bounding box, used as extra OCR evidence. */
export const DIGIT_ASPECTS = new Map<string, number>();

/**
 * Renders a digit so that its *ink* bounding box fills the template, matching how
 * detected glyph components are cropped and resized.
 */
function renderDigit(ch: string): RgbaImage {
  const H = 96;
  const W = H * DIGIT_ASPECT;
  const stroke = H * 0.13;
  const pad = stroke / 2 + 2;
  const prims = glyphPrimitives(ch, pad, pad, W, H, stroke, '#000000');
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of prims) {
    if (p.t !== 'stroke') continue;
    for (let i = 0; i < p.pts.length; i += 2) {
      x0 = Math.min(x0, p.pts[i]!);
      x1 = Math.max(x1, p.pts[i]!);
      y0 = Math.min(y0, p.pts[i + 1]!);
      y1 = Math.max(y1, p.pts[i + 1]!);
    }
  }
  const half = stroke / 2;
  const box = { x: x0 - half, y: y0 - half, width: x1 - x0 + stroke, height: y1 - y0 + stroke };
  DIGIT_ASPECTS.set(ch, box.width / box.height);
  const full = rasterize(
    [{ t: 'rect', x: 0, y: 0, w: W + 2 * pad, h: H + 2 * pad, r: 0, fill: '#FFFFFF' }, ...prims],
    Math.ceil(W + 2 * pad),
    Math.ceil(H + 2 * pad),
  );
  return cropResize(full, box, DIGIT_TEMPLATE.w, DIGIT_TEMPLATE.h);
}

/** Ink colours relative to the card face, for colour-based suit evidence. */
export function suitColorPrototypes(): Record<CardSuit, [number, number, number, number]> {
  const face = hexToRgb(FACE);
  const out = {} as Record<CardSuit, [number, number, number, number]>;
  for (const suit of CARD_SUITS) {
    out[suit] = colorFeature(hexToRgb(CARD_SPEC.ink[suit]), face);
  }
  return out;
}

/** [r, g, b chromaticity, relative luma] of an ink colour white-balanced against the face. */
export function colorFeature(
  rgb: readonly number[],
  face: readonly number[],
): [number, number, number, number] {
  const r = rgb[0]! / Math.max(1, face[0]!);
  const g = rgb[1]! / Math.max(1, face[1]!);
  const b = rgb[2]! / Math.max(1, face[2]!);
  const s = r + g + b + 1e-6;
  return [r / s, g / s, b / s, 0.299 * r + 0.587 * g + 0.114 * b];
}
