import {
  makeConfidence,
  type BoundingBox,
  type FrameQuality,
  type Point,
  type Quad,
} from '@rivervanta/shared';
import {
  connectedComponents,
  histogram,
  isConvexQuad,
  laplacianVariance,
  meanStd,
  minChannel,
  orderQuad,
  otsu,
  quadArea,
  resize,
  toLuma,
  type Component,
} from '../image/ops';
import type { RgbaImage } from '../image/types';
import { MARKER_INNER_RATIO } from '../spec';

/* ------------------------------------------------------------------ */
/* Stage 2 — frame quality                                             */
/* ------------------------------------------------------------------ */

export const QUALITY_THRESHOLDS = {
  /** 95th-percentile luma below this → no bright content (under-exposed). */
  dark: 90,
  /** 5th-percentile luma above this → washed out. */
  bright: 170,
  lowContrast: 18,
  blurry: 60,
  glare: 0.04,
} as const;

/** Computes brightness, contrast, sharpness and glare on a ≤ 320 px proxy image. */
export function assessQuality(img: RgbaImage): FrameQuality {
  const scale = Math.min(1, 320 / Math.max(img.width, img.height));
  const proxy =
    scale < 1
      ? resize(
          img,
          Math.max(8, Math.round(img.width * scale)),
          Math.max(8, Math.round(img.height * scale)),
        )
      : img;
  const luma = toLuma(proxy);
  const { mean, std } = meanStd(luma);
  const hist = histogram(luma);
  const pct = (q: number): number => {
    const target = q * luma.data.length;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i]!;
      if (acc >= target) return i;
    }
    return 255;
  };
  const p05 = pct(0.05);
  const p95 = pct(0.95);
  const sharpness = laplacianVariance(luma);
  let glare = 0;
  const d = proxy.data;
  for (let i = 0; i < d.length; i += 4)
    if (d[i]! > 250 && d[i + 1]! > 250 && d[i + 2]! > 250) glare++;
  const glareFraction = glare / (proxy.width * proxy.height);
  const flags: FrameQuality['flags'][number][] = [];
  if (p95 < QUALITY_THRESHOLDS.dark) flags.push('dark');
  if (p05 > QUALITY_THRESHOLDS.bright) flags.push('bright');
  if (std < QUALITY_THRESHOLDS.lowContrast) flags.push('low-contrast');
  if (sharpness < QUALITY_THRESHOLDS.blurry) flags.push('blurry');
  if (glareFraction > QUALITY_THRESHOLDS.glare) flags.push('glare');
  return {
    brightness: Math.round(mean * 10) / 10,
    contrast: Math.round(std * 10) / 10,
    sharpness: Math.round(sharpness),
    glareFraction: Math.round(glareFraction * 10000) / 10000,
    flags,
  };
}

/* ------------------------------------------------------------------ */
/* Stage 3a — fiducial marker / screen detection                       */
/* ------------------------------------------------------------------ */

export interface MarkerDetection {
  readonly quad: Quad | null;
  readonly candidates: readonly Component[];
  readonly confidence: number;
  /** Threshold used on the min-channel image. */
  readonly threshold: number;
}

/** Binary "bright, low-chroma" mask from the min-channel with an Otsu threshold. */
export function brightMask(img: RgbaImage, floor = 90): { mask: Uint8Array; threshold: number } {
  const mc = minChannel(img);
  const t = Math.max(floor, otsu(histogram(mc, 3)));
  const mask = new Uint8Array(mc.data.length);
  for (let i = 0; i < mask.length; i++) mask[i] = mc.data[i]! > t ? 1 : 0;
  return { mask, threshold: t };
}

function lumaAt(img: RgbaImage, x: number, y: number): number {
  const xi = Math.min(img.width - 1, Math.max(0, Math.round(x)));
  const yi = Math.min(img.height - 1, Math.max(0, Math.round(y)));
  const i = (yi * img.width + xi) * 4;
  return Math.min(img.data[i]!, img.data[i + 1]!, img.data[i + 2]!);
}

/**
 * A marker is a bright square ring around a dark square: near-square bounding box,
 * ring-like fill ratio, dark samples across the inner square and bright samples in the ring.
 * Returns a score in [0, 1] (0 = reject).
 */
function markerScore(c: Component, img: RgbaImage, threshold: number, minArea: number): number {
  const { box } = c;
  const aspect = box.width / box.height;
  if (c.area < minArea || aspect < 0.7 || aspect > 1.45) return 0;
  const expectedFill = 1 - MARKER_INNER_RATIO * MARKER_INNER_RATIO;
  if (c.fill < expectedFill - 0.2 || c.fill > expectedFill + 0.13) return 0;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const inner: number[] = [];
  const ring: number[] = [];
  for (const fx of [-0.12, 0, 0.12])
    for (const fy of [-0.12, 0, 0.12])
      inner.push(lumaAt(img, cx + fx * box.width, cy + fy * box.height));
  for (const [fx, fy] of [
    [-0.38, 0],
    [0.38, 0],
    [0, -0.38],
    [0, 0.38],
    [-0.38, -0.38],
    [0.38, 0.38],
    [-0.38, 0.38],
    [0.38, -0.38],
  ] as const) {
    ring.push(lumaAt(img, cx + fx * box.width, cy + fy * box.height));
  }
  // Contrast is judged locally (ring vs. centre) so that glare does not break detection.
  const ringMin = Math.min(...ring);
  const innerMax = Math.max(...inner);
  if (ring.filter((v) => v >= threshold * 0.9).length < 7 || innerMax > ringMin * 0.7) return 0;
  return (1 - Math.abs(Math.log(aspect)) * 2) * (1 - Math.abs(c.fill - expectedFill) * 2);
}

/**
 * Finds the four corner markers of a RiverVanta controlled display and returns the
 * display quad (marker centres, TL/TR/BR/BL). Works on a downscaled copy for speed.
 */
export function detectMarkers(img: RgbaImage, maxSide = 640): MarkerDetection {
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const work =
    scale < 1 ? resize(img, Math.round(img.width * scale), Math.round(img.height * scale)) : img;
  const { mask, threshold } = brightMask(work);
  const minArea = Math.max(12, work.width * work.height * 0.00025);
  const comps = connectedComponents(mask, work.width, work.height, minArea);
  const scored = comps
    .map((c) => ({ c, score: markerScore(c, work, threshold, minArea) }))
    .filter((x) => x.score > 0);
  const cands = scored.map((x) => x.c);
  const inv = 1 / scale;
  const toFull = (p: Point): Point => ({ x: p.x * inv, y: p.y * inv });

  if (cands.length < 4) {
    return { quad: null, candidates: cands, confidence: 0, threshold };
  }
  // Choose the 4 candidates with similar size forming the largest convex quad.
  const pool = [...scored]
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((x) => x.c);
  let best: { quad: Quad; score: number } | null = null;
  for (let a = 0; a < pool.length; a++)
    for (let b = a + 1; b < pool.length; b++)
      for (let c = b + 1; c < pool.length; c++)
        for (let d = c + 1; d < pool.length; d++) {
          const set = [pool[a]!, pool[b]!, pool[c]!, pool[d]!];
          const areas = set.map((s) => s.area);
          const sizeRatio = Math.min(...areas) / Math.max(...areas);
          if (sizeRatio < 0.25) continue;
          const quad = orderQuad(set.map((s) => s.centroid));
          if (!isConvexQuad(quad)) continue;
          const area = quadArea(quad);
          const score = area * (0.5 + 0.5 * sizeRatio);
          if (!best || score > best.score) best = { quad, score };
        }
  if (!best) return { quad: null, candidates: cands, confidence: 0, threshold };
  const fullQuad = best.quad.map(toFull) as unknown as Quad;
  const coverage = quadArea(best.quad) / (work.width * work.height);
  const confidence = Math.min(1, 0.5 + coverage) * (cands.length === 4 ? 1 : 0.85);
  return { quad: fullQuad, candidates: cands, confidence, threshold };
}

/* ------------------------------------------------------------------ */
/* Stage 3b — card candidate detection                                 */
/* ------------------------------------------------------------------ */

export interface CardCandidate {
  readonly box: BoundingBox;
  readonly area: number;
  readonly fill: number;
  readonly aspect: number;
  /** Plausibility of being a single upright card (shape only). */
  readonly shapeScore: number;
  readonly kind: 'card' | 'merged';
}

export const CARD_ASPECT = 100 / 140;

/**
 * Finds bright card-face regions. Returns single-card candidates and "merged" regions
 * (e.g. overlapping or fanned cards) that cannot be resolved by this baseline.
 */
export function detectCardCandidates(img: RgbaImage, minAreaFraction = 0.0008): CardCandidate[] {
  const { mask } = brightMask(img, 110);
  const minArea = Math.max(40, img.width * img.height * minAreaFraction);
  const comps = connectedComponents(mask, img.width, img.height, minArea);
  const out: CardCandidate[] = [];
  for (const c of comps) {
    const aspect = c.box.width / c.box.height;
    if (c.fill < 0.55) continue;
    const aspectErr = Math.abs(Math.log(aspect / CARD_ASPECT));
    if (aspectErr < 0.22 && c.fill > 0.62) {
      const shapeScore =
        makeConfidence(1 - aspectErr * 2.5).score * Math.min(1, (c.fill - 0.55) / 0.25);
      out.push({ box: c.box, area: c.area, fill: c.fill, aspect, shapeScore, kind: 'card' });
    } else if (aspect > 1.15 && aspect < 6 && c.fill > 0.6 && c.box.height > Math.sqrt(minArea)) {
      out.push({ box: c.box, area: c.area, fill: c.fill, aspect, shapeScore: 0, kind: 'merged' });
    }
  }
  return out;
}
