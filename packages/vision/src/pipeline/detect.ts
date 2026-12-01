import {
  makeConfidence,
  type BoundingBox,
  type FrameQuality,
  type Point,
  type Quad,
} from '@rivervanta/shared';
import {
  applyHomography,
  computeHomography,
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
import { CODE_STRIP, MARKER_CENTERS, MARKER_INNER_RATIO, decodeSessionBits } from '../spec';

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
  /** Number of corners estimated rather than observed (0 or 1). */
  readonly estimatedCorners?: number;
  /** True when the session signature decoded through this quad. */
  readonly verified?: boolean;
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
  // Keystone and camera roll turn the square ring into a skewed quadrilateral.
  if (c.area < minArea || aspect < 0.6 || aspect > 1.7) return 0;
  const expectedFill = 1 - MARKER_INNER_RATIO * MARKER_INNER_RATIO;
  if (c.fill < expectedFill - 0.3 || c.fill > expectedFill + 0.13) return 0;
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
  // Robust statistics: under keystone some fixed sample points land off the ring.
  const ringMedian = [...ring].sort((p, q) => p - q)[ring.length >> 1]!;
  const innerMean = inner.reduce((p, q) => p + q, 0) / inner.length;
  if (ring.filter((v) => v >= threshold * 0.9).length < 5 || innerMean > ringMedian * 0.6) return 0;
  return (1 - Math.abs(Math.log(aspect)) * 2) * (1 - Math.abs(c.fill - expectedFill) * 2);
}

/**
 * Completes a display quad from three visible markers (one hidden by a finger, glare or the
 * frame edge) by parallelogram completion. The estimate is only accepted when the result is
 * convex with a plausible 16:9-ish shape; the session signature then verifies it.
 */
export function completeQuad(
  points: readonly Point[],
  areas: readonly number[],
  frame: { width: number; height: number },
): Quad | null {
  if (points.length !== 3) return null;
  if (Math.min(...areas) / Math.max(...areas) < 0.25) return null;
  let best: { quad: Quad; err: number } | null = null;
  for (let k = 0; k < 3; k++) {
    // points[k] is the vertex opposite the missing corner.
    const b = points[k]!;
    const a = points[(k + 1) % 3]!;
    const c = points[(k + 2) % 3]!;
    const d = { x: a.x + c.x - b.x, y: a.y + c.y - b.y };
    if (
      d.x < -frame.width * 0.25 ||
      d.y < -frame.height * 0.25 ||
      d.x > frame.width * 1.25 ||
      d.y > frame.height * 1.25
    )
      continue;
    const quad = orderQuad([a, b, c, d]);
    if (!isConvexQuad(quad)) continue;
    const top = Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y);
    const left = Math.hypot(quad[3].x - quad[0].x, quad[3].y - quad[0].y);
    const ratio = top / Math.max(1, left);
    const err = Math.abs(Math.log(ratio / (16 / 9)));
    if (err > 0.5) continue;
    if (!best || err < best.err) best = { quad, err };
  }
  return best?.quad ?? null;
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

  // Enumerate geometric hypotheses (4 observed markers, or 3 + one completed corner), rank
  // them, and accept the first whose checksummed session signature decodes. Verification
  // makes the search robust to false marker candidates (cards, glare, fingers).
  const pool = [...scored]
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((x) => x.c);
  const hypotheses: { quad: Quad; score: number; estimated: number }[] = [];
  for (let a = 0; a < pool.length; a++)
    for (let b = a + 1; b < pool.length; b++)
      for (let c = b + 1; c < pool.length; c++) {
        const tri = [pool[a]!, pool[b]!, pool[c]!];
        const est = completeQuad(
          tri.map((t) => t.centroid),
          tri.map((t) => t.area),
          work,
        );
        if (est) hypotheses.push({ quad: est, score: quadArea(est) * 0.6, estimated: 1 });
        for (let d = c + 1; d < pool.length; d++) {
          const set = [...tri, pool[d]!];
          const areas = set.map((s) => s.area);
          const sizeRatio = Math.min(...areas) / Math.max(...areas);
          if (sizeRatio < 0.25) continue;
          const quad = orderQuad(set.map((s) => s.centroid));
          if (!isConvexQuad(quad)) continue;
          hypotheses.push({ quad, score: quadArea(quad) * (0.5 + 0.5 * sizeRatio), estimated: 0 });
        }
      }
  hypotheses.sort((p, q) => q.score - p.score);
  for (const h of hypotheses.slice(0, 40)) {
    if (signatureFromQuad(work, h.quad) !== null) {
      return {
        quad: h.quad.map(toFull) as unknown as Quad,
        candidates: cands,
        confidence: h.estimated ? 0.7 : 0.95,
        threshold,
        estimatedCorners: h.estimated,
        verified: true,
      };
    }
  }
  // No verified hypothesis: fall back to the best fully observed quad (unverified display).
  const best = hypotheses.find((h) => h.estimated === 0);
  if (!best) return { quad: null, candidates: cands, confidence: 0, threshold };
  const coverage = quadArea(best.quad) / (work.width * work.height);
  return {
    quad: best.quad.map(toFull) as unknown as Quad,
    candidates: cands,
    confidence: Math.min(1, 0.5 + coverage) * 0.6,
    threshold,
    verified: false,
  };
}

/**
 * Decodes the session signature directly through the homography implied by `quad`
 * (16 point samples; no image warp). Returns the code or null.
 */
export function signatureFromQuad(img: RgbaImage, quad: Quad): number | null {
  const H = computeHomography(MARKER_CENTERS, quad);
  if (!H) return null;
  const { x, y, cell, cells } = CODE_STRIP;
  const lumas: number[] = [];
  for (let i = 0; i < cells; i++) {
    let acc = 0;
    let n = 0;
    for (const dx of [-0.15, 0, 0.15])
      for (const dy of [-0.15, 0, 0.15]) {
        const p = applyHomography(H, { x: x + (i + 0.5 + dx) * cell, y: y + (0.5 + dy) * cell });
        const px = Math.round(p.x);
        const py = Math.round(p.y);
        if (px < 0 || py < 0 || px >= img.width || py >= img.height) return null;
        const k = (py * img.width + px) * 4;
        acc += 0.299 * img.data[k]! + 0.587 * img.data[k + 1]! + 0.114 * img.data[k + 2]!;
        n++;
      }
    lumas.push(acc / n);
  }
  const sorted = [...lumas].sort((p, q) => p - q);
  const lo = sorted[1]!;
  const hi = sorted[sorted.length - 2]!;
  if (hi - lo < 35) return null;
  const mid = (lo + hi) / 2;
  return decodeSessionBits(lumas.map((l) => (l > mid ? 1 : 0)));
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
