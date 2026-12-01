import {
  makeConfidence,
  type BoundingBox,
  type NumericObservation,
  type PlayerStatus,
} from '@rivervanta/shared';
import {
  connectedComponents,
  cropResize,
  histogram,
  otsu,
  toLuma,
  warpPerspective,
  type Component,
  type Mat3,
} from '../image/ops';
import type { RgbaImage } from '../image/types';
import { CODE_STRIP, SCENE_COLORS, decodeSessionBits, hexToRgb } from '../spec';
import { DIGIT_ASPECTS, DIGIT_TEMPLATE, getTemplates, inkMap, normalise } from './templates';

/**
 * Readers that operate on a *rectified* controlled scene, where `scale` maps canonical
 * 1600 × 900 coordinates to rectified pixels.
 */

function scaleBox(b: BoundingBox, s: number): BoundingBox {
  return { x: b.x * s, y: b.y * s, width: b.width * s, height: b.height * s };
}

function meanRgb(img: RgbaImage, box: BoundingBox): [number, number, number] {
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(img.width, Math.ceil(box.x + box.width));
  const y1 = Math.min(img.height, Math.ceil(box.y + box.height));
  const acc = [0, 0, 0];
  let n = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * 4;
      acc[0]! += img.data[i]!;
      acc[1]! += img.data[i + 1]!;
      acc[2]! += img.data[i + 2]!;
      n++;
    }
  return n ? [acc[0]! / n, acc[1]! / n, acc[2]! / n] : [0, 0, 0];
}

/* ------------------------------------------------------------------ */
/* Session signature                                                   */
/* ------------------------------------------------------------------ */

export interface SessionCodeReading {
  readonly code: number | null;
  readonly bits: readonly number[];
  /** Separation between on/off cell brightness (0..1). */
  readonly contrast: number;
}

export function readSessionCode(rect: RgbaImage, scale: number): SessionCodeReading {
  const { x, y, cell, cells } = CODE_STRIP;
  const lumas: number[] = [];
  for (let i = 0; i < cells; i++) {
    const box = scaleBox(
      { x: x + i * cell + cell * 0.3, y: y + cell * 0.3, width: cell * 0.4, height: cell * 0.4 },
      scale,
    );
    const [r, g, b] = meanRgb(rect, box);
    lumas.push(0.299 * r + 0.587 * g + 0.114 * b);
  }
  const sorted = [...lumas].sort((a, b) => a - b);
  const lo = sorted[1]!;
  const hi = sorted[sorted.length - 2]!;
  const mid = (lo + hi) / 2;
  const bits = lumas.map((l) => (l > mid ? 1 : 0));
  const contrast = Math.max(0, (hi - lo) / 255);
  return { code: contrast > 0.15 ? decodeSessionBits(bits) : null, bits, contrast };
}

/* ------------------------------------------------------------------ */
/* Seat status                                                         */
/* ------------------------------------------------------------------ */

const STATUS_PROTOTYPES: { status: PlayerStatus; rgb: [number, number, number] }[] = [
  { status: 'active', rgb: hexToRgb(SCENE_COLORS.statusActive) },
  { status: 'folded', rgb: hexToRgb(SCENE_COLORS.statusFolded) },
  { status: 'all-in', rgb: hexToRgb(SCENE_COLORS.statusAllIn) },
];

export interface StatusReading {
  readonly status: PlayerStatus;
  readonly confidence: number;
}

/**
 * Classifies the plate status strip by chromaticity (robust to exposure changes).
 * Returns `empty` when the strip region looks like table felt.
 */
export function readSeatStatus(
  rect: RgbaImage,
  strip: BoundingBox,
  plate: BoundingBox,
  scale: number,
): StatusReading {
  const inner = scaleBox(
    { x: strip.x + 2, y: strip.y + 6, width: strip.width - 4, height: strip.height - 12 },
    scale,
  );
  const rgb = meanRgb(rect, inner);
  const plateRgb = meanRgb(
    rect,
    scaleBox({ x: plate.x + 40, y: plate.y + 4, width: 120, height: 8 }, scale),
  );
  const feltRgb = hexToRgb(SCENE_COLORS.felt);
  const sum = (c: readonly number[]): number => c[0]! + c[1]! + c[2]! + 1e-6;
  const chroma = (c: readonly number[]): number[] => [
    c[0]! / sum(c),
    c[1]! / sum(c),
    c[2]! / sum(c),
  ];
  const stripVsPlate = Math.abs(sum(rgb) - sum(plateRgb)) / 765;
  const plateVsFelt = Math.hypot(...chroma(plateRgb).map((v, i) => v - chroma(feltRgb)[i]!));
  if (stripVsPlate < 0.03 && plateVsFelt < 0.02) return { status: 'empty', confidence: 0.6 };
  const c = chroma(rgb);
  const scored = STATUS_PROTOTYPES.map((p) => {
    const pc = chroma(p.rgb);
    const dc = Math.hypot(c[0]! - pc[0]!, c[1]! - pc[1]!, c[2]! - pc[2]!);
    // Folded strip is low-saturation and darker; use relative brightness to the plate as well.
    const brightness = sum(rgb) / Math.max(1, sum(plateRgb));
    const pb = sum(p.rgb) / sum(hexToRgb(SCENE_COLORS.plate));
    const db = Math.abs(Math.log(Math.max(0.05, brightness) / pb)) * 0.08;
    return { status: p.status, d: dc + db };
  }).sort((a, b) => a.d - b.d);
  const best = scored[0]!;
  const second = scored[1]!;
  const confidence =
    Math.min(1, Math.max(0, (second.d - best.d) / 0.06)) * Math.max(0, 1 - best.d / 0.2);
  return { status: best.status, confidence };
}

/** Fraction of "card-back line" pixels (saturated blue) in a seat card slot. */
export function cardBackEvidence(rect: RgbaImage, slot: BoundingBox, scale: number): number {
  const b = scaleBox(slot, scale);
  const x0 = Math.max(0, Math.floor(b.x));
  const y0 = Math.max(0, Math.floor(b.y));
  const x1 = Math.min(rect.width, Math.ceil(b.x + b.width));
  const y1 = Math.min(rect.height, Math.ceil(b.y + b.height));
  let hits = 0;
  let n = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * rect.width + x) * 4;
      const r = rect.data[i]!;
      const g = rect.data[i + 1]!;
      const bl = rect.data[i + 2]!;
      if (bl > 70 && bl > r * 1.5 && bl > g * 1.15) hits++;
      n++;
    }
  return n ? hits / n : 0;
}

/* ------------------------------------------------------------------ */
/* Numerical OCR (stroke-glyph digits)                                 */
/* ------------------------------------------------------------------ */

export interface DigitReading extends NumericObservation {
  readonly glyphs: readonly { ch: string; score: number; box: BoundingBox }[];
}

/** Warps a canonical-space region out of the source frame at `regionScale` px per unit. */
export function warpRegion(
  frame: RgbaImage,
  canonicalToFrame: Mat3,
  region: BoundingBox,
  regionScale: number,
): RgbaImage {
  const w = Math.max(4, Math.round(region.width * regionScale));
  const h = Math.max(4, Math.round(region.height * regionScale));
  // dst (u, v) → canonical (region.x + u / k, region.y + v / k) → frame via H.
  const k = regionScale;
  const T: Mat3 = [1 / k, 0, region.x, 0, 1 / k, region.y, 0, 0, 1];
  return warpPerspective(frame, mul3(canonicalToFrame, T), w, h, [9, 12, 18]);
}

function mul3(a: Mat3, b: Mat3): Mat3 {
  const r = new Array<number>(9).fill(0);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      for (let q = 0; q < 3; q++) r[i * 3 + j]! += a[i * 3 + q]! * b[q * 3 + j]!;
  return r as Mat3;
}

function splitWide(
  comp: Component,
  mask: Uint8Array,
  maskW: number,
  expectedW: number,
): BoundingBox[] {
  const { box } = comp;
  const n = Math.round(box.width / expectedW);
  if (n <= 1) return [box];
  const cols = new Float32Array(box.width);
  for (let x = 0; x < box.width; x++)
    for (let y = 0; y < box.height; y++) cols[x]! += mask[(box.y + y) * maskW + box.x + x]!;
  const cuts: number[] = [];
  for (let k = 1; k < n; k++) {
    const centre = Math.round((k * box.width) / n);
    const span = Math.max(1, Math.round(expectedW * 0.35));
    let best = centre;
    for (let x = Math.max(1, centre - span); x < Math.min(box.width - 1, centre + span); x++)
      if (cols[x]! < cols[best]!) best = x;
    cuts.push(best);
  }
  const edges = [0, ...cuts, box.width];
  const out: BoundingBox[] = [];
  for (let i = 0; i < edges.length - 1; i++) {
    out.push({
      x: box.x + edges[i]!,
      y: box.y,
      width: Math.max(1, edges[i + 1]! - edges[i]!),
      height: box.height,
    });
  }
  return out;
}

/**
 * Reads a number rendered with the RiverVanta stroke glyphs in an upright crop
 * (bright glyphs on a dark plate). Segmentation: Otsu → connected components →
 * width-based splitting of touching glyphs; recognition: NCC against digit templates
 * plus an aspect-ratio prior.
 */
export function readDigitsImage(crop: RgbaImage): Omit<DigitReading, 'box'> {
  const { width: w, height: h } = crop;
  const luma = toLuma(crop);
  const t = Math.max(70, otsu(histogram(luma)));
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = luma.data[i]! > t ? 1 : 0;
  const comps = connectedComponents(mask, w, h, 2).filter(
    (c) => c.box.height >= h * 0.06 && c.box.y + c.box.height > h * 0.15,
  );
  if (comps.length === 0)
    return {
      value: null,
      text: null,
      confidence: makeConfidence(0),
      provenance: 'unknown',
      glyphs: [],
    };
  const maxH = Math.max(...comps.map((c) => c.box.height));
  const { digits } = getTemplates();
  const glyphs: { ch: string; score: number; box: BoundingBox }[] = [];
  const pieces: { box: BoundingBox; dot: boolean }[] = [];
  for (const c of comps) {
    if (c.box.height < maxH * 0.45) {
      if (c.box.y + c.box.height > h * 0.45 && c.box.width <= maxH * 0.45)
        pieces.push({ box: c.box, dot: true });
      continue;
    }
    for (const b of splitWide(c, mask, w, maxH * (DIGIT_ASPECT_NOMINAL + 0.1)))
      pieces.push({ box: b, dot: false });
  }
  pieces.sort((a, b) => a.box.x - b.box.x);
  for (const piece of pieces) {
    if (piece.dot) {
      glyphs.push({ ch: '.', score: 0.9, box: piece.box });
      continue;
    }
    const sub = cropResize(crop, piece.box, DIGIT_TEMPLATE.w, DIGIT_TEMPLATE.h);
    const ink = inkMap(sub).data;
    for (let i = 0; i < ink.length; i++) ink[i] = 1 - ink[i]!;
    const norm = normalise(ink);
    const aspect = piece.box.width / piece.box.height;
    let bestCh = '?';
    let best = -Infinity;
    let second = -Infinity;
    for (const tpl of digits) {
      let sc = 0;
      if (norm) for (let i = 0; i < norm.length; i++) sc += norm[i]! * tpl.norm[i]!;
      const ta = DIGIT_ASPECTS.get(tpl.label) ?? 0.6;
      sc -= Math.abs(Math.log(aspect / ta)) * 0.5;
      if (sc > best) {
        second = best;
        best = sc;
        bestCh = tpl.label;
      } else if (sc > second) second = sc;
    }
    const score =
      Math.min(1, Math.max(0, (best - 0.3) / 0.4)) *
      Math.min(1, Math.max(0, (best - second) / 0.08));
    glyphs.push({ ch: bestCh, score, box: piece.box });
  }
  const text = glyphs
    .map((g) => g.ch)
    .join('')
    .replace(/^\.+|\.+$/g, '');
  const numeric = /^\d+(\.\d+)?$/.test(text) ? Number(text) : null;
  const minScore = glyphs.length ? Math.min(...glyphs.map((g) => g.score)) : 0;
  return {
    value: numeric,
    text: text || null,
    confidence: makeConfidence(numeric === null ? 0 : minScore),
    provenance: numeric === null ? 'unknown' : 'observed',
    glyphs,
  };
}

const DIGIT_ASPECT_NOMINAL = 10 / 16;

/** Reads digits inside a canonical region of the source frame. */
export function readDigits(
  frame: RgbaImage,
  canonicalToFrame: Mat3,
  region: BoundingBox,
  frameBox: BoundingBox,
): DigitReading {
  const crop = warpRegion(frame, canonicalToFrame, region, 1.25);
  return { ...readDigitsImage(crop), box: frameBox };
}
