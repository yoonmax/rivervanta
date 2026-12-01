import { hexToRgb } from '../spec';
import { createRgba, type RgbaImage } from '../image/types';
import type { Primitive } from './scene';

/**
 * Deterministic software rasteriser for the synthetic display list.
 * 4× supersampled coverage (2 × 2) gives anti-aliased edges comparable to Canvas 2D.
 * Text primitives are intentionally skipped (decorative only).
 */

const SAMPLES: readonly [number, number][] = [
  [0.25, 0.25],
  [0.75, 0.25],
  [0.25, 0.75],
  [0.75, 0.75],
];

function insideRoundRect(
  px: number,
  py: number,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): boolean {
  if (px < x || py < y || px > x + w || py > y + h) return false;
  const rr = Math.min(r, w / 2, h / 2);
  if (rr <= 0) return true;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const dx = Math.max(Math.abs(px - cx) - (w / 2 - rr), 0);
  const dy = Math.max(Math.abs(py - cy) - (h / 2 - rr), 0);
  return dx * dx + dy * dy <= rr * rr;
}

function insidePoly(px: number, py: number, pts: readonly number[]): boolean {
  let inside = false;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[2 * i]!;
    const yi = pts[2 * i + 1]!;
    const xj = pts[2 * j]!;
    const yj = pts[2 * j + 1]!;
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToSegmentSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  let t = len > 0 ? ((px - ax) * dx + (py - ay) * dy) / len : 0;
  t = Math.max(0, Math.min(1, t));
  const qx = ax + t * dx - px;
  const qy = ay + t * dy - py;
  return qx * qx + qy * qy;
}

function bounds(p: Primitive): [number, number, number, number] | null {
  switch (p.t) {
    case 'rect':
      return [p.x, p.y, p.x + p.w, p.y + p.h];
    case 'rectStroke':
      return [p.x - p.width, p.y - p.width, p.x + p.w + p.width, p.y + p.h + p.width];
    case 'circle':
      return [p.cx - p.r, p.cy - p.r, p.cx + p.r, p.cy + p.r];
    case 'poly':
    case 'stroke': {
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (let i = 0; i < p.pts.length; i += 2) {
        x0 = Math.min(x0, p.pts[i]!);
        x1 = Math.max(x1, p.pts[i]!);
        y0 = Math.min(y0, p.pts[i + 1]!);
        y1 = Math.max(y1, p.pts[i + 1]!);
      }
      const pad = p.t === 'stroke' ? p.width / 2 + 1 : 0;
      return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
    }
    default:
      return null;
  }
}

function makeTest(p: Primitive): ((x: number, y: number) => boolean) | null {
  switch (p.t) {
    case 'rect':
      return (x, y) => insideRoundRect(x, y, p.x, p.y, p.w, p.h, p.r);
    case 'rectStroke': {
      const hw = p.width / 2;
      return (x, y) =>
        insideRoundRect(x, y, p.x - hw, p.y - hw, p.w + 2 * hw, p.h + 2 * hw, p.r + hw) &&
        !insideRoundRect(
          x,
          y,
          p.x + hw,
          p.y + hw,
          p.w - 2 * hw,
          p.h - 2 * hw,
          Math.max(0, p.r - hw),
        );
    }
    case 'circle':
      return (x, y) => (x - p.cx) ** 2 + (y - p.cy) ** 2 <= p.r * p.r;
    case 'poly':
      return (x, y) => insidePoly(x, y, p.pts);
    case 'stroke': {
      const r2 = (p.width / 2) ** 2;
      const pts = p.pts;
      return (x, y) => {
        for (let i = 0; i + 3 < pts.length; i += 2) {
          if (distToSegmentSq(x, y, pts[i]!, pts[i + 1]!, pts[i + 2]!, pts[i + 3]!) <= r2)
            return true;
        }
        return pts.length === 2 && (x - pts[0]!) ** 2 + (y - pts[1]!) ** 2 <= r2;
      };
    }
    default:
      return null;
  }
}

function colorOf(p: Primitive): string {
  switch (p.t) {
    case 'rect':
    case 'poly':
    case 'circle':
      return p.fill;
    case 'rectStroke':
    case 'stroke':
    case 'text':
      return p.color;
  }
}

/**
 * Renders primitives (canonical coordinates) into a new RGBA image.
 * `scale` maps canonical units to output pixels; `offsetX/Y` shift in canonical units.
 */
export function rasterize(
  prims: readonly Primitive[],
  width: number,
  height: number,
  scale = 1,
  offsetX = 0,
  offsetY = 0,
  target?: RgbaImage,
): RgbaImage {
  const img = target ?? createRgba(width, height);
  const d = img.data;
  if (!target) for (let i = 3; i < d.length; i += 4) d[i] = 255;
  for (const p of prims) {
    const b = bounds(p);
    const test = makeTest(p);
    if (!b || !test) continue;
    const [r, g, bl] = hexToRgb(colorOf(p));
    const x0 = Math.max(0, Math.floor((b[0] - offsetX) * scale));
    const y0 = Math.max(0, Math.floor((b[1] - offsetY) * scale));
    const x1 = Math.min(width - 1, Math.ceil((b[2] - offsetX) * scale));
    const y1 = Math.min(height - 1, Math.ceil((b[3] - offsetY) * scale));
    const inv = 1 / scale;
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        let cov = 0;
        for (const [sx, sy] of SAMPLES)
          if (test((px + sx) * inv + offsetX, (py + sy) * inv + offsetY)) cov++;
        if (cov === 0) continue;
        const a = cov / 4;
        const i = (py * width + px) * 4;
        d[i] = d[i]! + (r - d[i]!) * a;
        d[i + 1] = d[i + 1]! + (g - d[i + 1]!) * a;
        d[i + 2] = d[i + 2]! + (bl - d[i + 2]!) * a;
        d[i + 3] = 255;
      }
    }
  }
  return img;
}
