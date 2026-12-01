import type { BoundingBox, Point, Quad } from '@rivervanta/shared';
import { createGray, createRgba, type GrayImage, type RgbaImage } from './types';

/* ------------------------------------------------------------------ */
/* Channel conversions                                                 */
/* ------------------------------------------------------------------ */

/** Rec. 601 luma, 0..255. */
export function toLuma(img: RgbaImage): GrayImage {
  const out = createGray(img.width, img.height);
  const d = img.data;
  const o = out.data;
  for (let i = 0, j = 0; j < o.length; i += 4, j++)
    o[j] = 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
  return out;
}

/** Per-pixel minimum of R, G, B — robust "inkness" signal for coloured ink on a light face. */
export function minChannel(img: RgbaImage): GrayImage {
  const out = createGray(img.width, img.height);
  const d = img.data;
  const o = out.data;
  for (let i = 0, j = 0; j < o.length; i += 4, j++) o[j] = Math.min(d[i]!, d[i + 1]!, d[i + 2]!);
  return out;
}

/* ------------------------------------------------------------------ */
/* Resampling                                                          */
/* ------------------------------------------------------------------ */

export function sampleBilinear(
  img: RgbaImage,
  x: number,
  y: number,
  out: number[] | Float32Array,
  offset = 0,
): void {
  const w = img.width;
  const h = img.height;
  const xf = Math.min(Math.max(x - 0.5, 0), w - 1);
  const yf = Math.min(Math.max(y - 0.5, 0), h - 1);
  const x0 = Math.floor(xf);
  const y0 = Math.floor(yf);
  const x1 = Math.min(x0 + 1, w - 1);
  const y1 = Math.min(y0 + 1, h - 1);
  const ax = xf - x0;
  const ay = yf - y0;
  const d = img.data;
  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;
  for (let c = 0; c < 3; c++) {
    const top = d[i00 + c]! + (d[i10 + c]! - d[i00 + c]!) * ax;
    const bot = d[i01 + c]! + (d[i11 + c]! - d[i01 + c]!) * ax;
    out[offset + c] = top + (bot - top) * ay;
  }
}

/** Area-averaging downscale (box filter) or bilinear upscale. */
export function resize(img: RgbaImage, width: number, height: number): RgbaImage {
  const out = createRgba(width, height);
  const sx = img.width / width;
  const sy = img.height / height;
  const d = img.data;
  const o = out.data;
  if (sx >= 1.5 || sy >= 1.5) {
    for (let y = 0; y < height; y++) {
      const y0 = Math.floor(y * sy);
      const y1 = Math.max(y0 + 1, Math.min(img.height, Math.floor((y + 1) * sy)));
      for (let x = 0; x < width; x++) {
        const x0 = Math.floor(x * sx);
        const x1 = Math.max(x0 + 1, Math.min(img.width, Math.floor((x + 1) * sx)));
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (let yy = y0; yy < y1; yy++) {
          let i = (yy * img.width + x0) * 4;
          for (let xx = x0; xx < x1; xx++, i += 4) {
            r += d[i]!;
            g += d[i + 1]!;
            b += d[i + 2]!;
            n++;
          }
        }
        const k = (y * width + x) * 4;
        o[k] = r / n;
        o[k + 1] = g / n;
        o[k + 2] = b / n;
        o[k + 3] = 255;
      }
    }
    return out;
  }
  const px = [0, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      sampleBilinear(img, (x + 0.5) * sx, (y + 0.5) * sy, px);
      const k = (y * width + x) * 4;
      o[k] = px[0]!;
      o[k + 1] = px[1]!;
      o[k + 2] = px[2]!;
      o[k + 3] = 255;
    }
  }
  return out;
}

/** Crops (and resamples) a box into a `width × height` image. */
export function cropResize(
  img: RgbaImage,
  box: BoundingBox,
  width: number,
  height: number,
): RgbaImage {
  const out = createRgba(width, height);
  const o = out.data;
  const px = [0, 0, 0];
  // Pre-blur proportional to the downscale factor reduces aliasing for small crops.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      sampleBilinear(
        img,
        box.x + ((x + 0.5) / width) * box.width,
        box.y + ((y + 0.5) / height) * box.height,
        px,
      );
      const k = (y * width + x) * 4;
      o[k] = px[0]!;
      o[k + 1] = px[1]!;
      o[k + 2] = px[2]!;
      o[k + 3] = 255;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Statistics                                                          */
/* ------------------------------------------------------------------ */

export function histogram(gray: GrayImage, step = 1): Uint32Array {
  const h = new Uint32Array(256);
  const d = gray.data;
  for (let i = 0; i < d.length; i += step) h[Math.min(255, Math.max(0, d[i]! | 0))]!++;
  return h;
}

/** Otsu's threshold on a 256-bin histogram. */
export function otsu(hist: Uint32Array): number {
  let total = 0;
  let sum = 0;
  for (let i = 0; i < 256; i++) {
    total += hist[i]!;
    sum += i * hist[i]!;
  }
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]!;
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t]!;
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
}

export function meanStd(gray: GrayImage): { mean: number; std: number } {
  let s = 0;
  let s2 = 0;
  const d = gray.data;
  for (let i = 0; i < d.length; i++) {
    s += d[i]!;
    s2 += d[i]! * d[i]!;
  }
  const mean = s / d.length;
  return { mean, std: Math.sqrt(Math.max(0, s2 / d.length - mean * mean)) };
}

/** Variance of the 4-neighbour Laplacian (a standard focus / blur measure). */
export function laplacianVariance(gray: GrayImage): number {
  const { width: w, height: h, data: d } = gray;
  let s = 0;
  let s2 = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = d[i - 1]! + d[i + 1]! + d[i - w]! + d[i + w]! - 4 * d[i]!;
      s += v;
      s2 += v * v;
      n++;
    }
  }
  if (n === 0) return 0;
  const mean = s / n;
  return s2 / n - mean * mean;
}

/* ------------------------------------------------------------------ */
/* Connected components                                                */
/* ------------------------------------------------------------------ */

export interface Component {
  readonly id: number;
  readonly area: number;
  readonly box: BoundingBox;
  readonly centroid: Point;
  /** area / (box area) */
  readonly fill: number;
}

/** 4-connected components of a binary mask using an explicit stack (no recursion). */
export function connectedComponents(
  mask: Uint8Array,
  width: number,
  height: number,
  minArea = 1,
): Component[] {
  const labels = new Int32Array(width * height);
  const stack = new Int32Array(width * height);
  const comps: Component[] = [];
  let next = 1;
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || labels[start]) continue;
    let sp = 0;
    stack[sp++] = start;
    labels[start] = next;
    let area = 0;
    let sx = 0;
    let sy = 0;
    let x0 = width;
    let y0 = height;
    let x1 = 0;
    let y1 = 0;
    while (sp > 0) {
      const i = stack[--sp]!;
      const x = i % width;
      const y = (i - x) / width;
      area++;
      sx += x;
      sy += y;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && mask[i - 1] && !labels[i - 1]) {
        labels[i - 1] = next;
        stack[sp++] = i - 1;
      }
      if (x < width - 1 && mask[i + 1] && !labels[i + 1]) {
        labels[i + 1] = next;
        stack[sp++] = i + 1;
      }
      if (y > 0 && mask[i - width] && !labels[i - width]) {
        labels[i - width] = next;
        stack[sp++] = i - width;
      }
      if (y < height - 1 && mask[i + width] && !labels[i + width]) {
        labels[i + width] = next;
        stack[sp++] = i + width;
      }
    }
    if (area >= minArea) {
      const bw = x1 - x0 + 1;
      const bh = y1 - y0 + 1;
      comps.push({
        id: next,
        area,
        box: { x: x0, y: y0, width: bw, height: bh },
        centroid: { x: sx / area + 0.5, y: sy / area + 0.5 },
        fill: area / (bw * bh),
      });
    }
    next++;
  }
  return comps;
}

/* ------------------------------------------------------------------ */
/* Projective geometry                                                 */
/* ------------------------------------------------------------------ */

export type Mat3 = [number, number, number, number, number, number, number, number, number];

/** Solves A·x = b (n×n) by Gaussian elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r]![col]!) > Math.abs(M[piv]![col]!)) piv = r;
    if (Math.abs(M[piv]![col]!) < 1e-12) return null;
    [M[col], M[piv]] = [M[piv]!, M[col]!];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r]![col]! / M[col]![col]!;
      for (let c = col; c <= n; c++) M[r]![c]! -= f * M[col]![c]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}

/** Homography H mapping src[i] → dst[i] (four correspondences, DLT with h33 = 1). */
export function computeHomography(src: readonly Point[], dst: readonly Point[]): Mat3 | null {
  if (src.length !== 4 || dst.length !== 4)
    throw new RangeError('Exactly four correspondences required');
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i]!;
    const { x: u, y: v } = dst[i]!;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solve(A, b);
  if (!h) return null;
  return [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!, 1];
}

export function applyHomography(H: Mat3, p: Point): Point {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w };
}

export function invert3(m: Mat3): Mat3 | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-15) return null;
  const k = 1 / det;
  return [
    A * k,
    -(b * i - c * h) * k,
    (b * f - c * e) * k,
    B * k,
    (a * i - c * g) * k,
    -(a * f - c * d) * k,
    C * k,
    -(a * h - b * g) * k,
    (a * e - b * d) * k,
  ];
}

/**
 * Warps `src` into a `width × height` output using `dstToSrc` (maps output pixel
 * centres to source coordinates). Pixels mapping outside the source use `fill`.
 */
export function warpPerspective(
  src: RgbaImage,
  dstToSrc: Mat3,
  width: number,
  height: number,
  fill: readonly [number, number, number] = [0, 0, 0],
): RgbaImage {
  const out = createRgba(width, height);
  const o = out.data;
  const px = [0, 0, 0];
  const [a, b, c, d, e, f, g, h, i] = dstToSrc;
  for (let y = 0; y < height; y++) {
    const yc = y + 0.5;
    for (let x = 0; x < width; x++) {
      const xc = x + 0.5;
      const w = g * xc + h * yc + i;
      const sx = (a * xc + b * yc + c) / w;
      const sy = (d * xc + e * yc + f) / w;
      const k = (y * width + x) * 4;
      if (sx < 0 || sy < 0 || sx >= src.width || sy >= src.height) {
        o[k] = fill[0];
        o[k + 1] = fill[1];
        o[k + 2] = fill[2];
      } else {
        sampleBilinear(src, sx, sy, px);
        o[k] = px[0]!;
        o[k + 1] = px[1]!;
        o[k + 2] = px[2]!;
      }
      o[k + 3] = 255;
    }
  }
  return out;
}

export function quadArea(q: Quad): number {
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!;
    const b = q[(i + 1) % 4]!;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

export function isConvexQuad(q: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!;
    const b = q[(i + 1) % 4]!;
    const c = q[(i + 2) % 4]!;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    const s = Math.sign(cross);
    if (s === 0) return false;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/** Orders four points as TL, TR, BR, BL (image coordinates, y down). */
export function orderQuad(points: readonly Point[]): Quad {
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
  const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
  const sorted = [...points].sort(
    (p, q) => Math.atan2(p.y - cy, p.x - cx) - Math.atan2(q.y - cy, q.x - cx),
  );
  // atan2 order from −π: TL (−3π/4), TR (−π/4), BR (π/4), BL (3π/4)
  return [sorted[0]!, sorted[1]!, sorted[2]!, sorted[3]!];
}
