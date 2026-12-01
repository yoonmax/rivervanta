import { createRng, type Point, type Quad } from '@rivervanta/shared';
import { computeHomography, invert3, warpPerspective } from '../image/ops';
import { createRgba, type RgbaImage } from '../image/types';

/**
 * Synthetic "camera capture" of a rendered display: perspective, lighting, blur, noise,
 * glare and occlusion. Every transform is seeded so fixtures are reproducible.
 */

export interface CaptureOptions {
  readonly width: number;
  readonly height: number;
  /** Where the display's corners land in the camera frame (TL, TR, BR, BL). */
  readonly quad?: Quad;
  /** Random perspective jitter as a fraction of frame size, used when `quad` is omitted. */
  readonly perspective?: number;
  /** Multiplicative gain (1 = unchanged). */
  readonly gain?: number;
  /** Additive offset in 0..255 units. */
  readonly bias?: number;
  /** Gamma applied after gain/bias (1 = unchanged). */
  readonly gamma?: number;
  /** Per-channel white-balance multipliers. */
  readonly tint?: readonly [number, number, number];
  /** Box-blur radius in pixels (0 = none). Applied twice ≈ Gaussian. */
  readonly blur?: number;
  /** Gaussian-ish noise standard deviation in 0..255 units. */
  readonly noise?: number;
  /** Specular glare blob. */
  readonly glare?: {
    readonly x: number;
    readonly y: number;
    readonly radius: number;
    readonly strength: number;
  };
  /** Opaque occluding rectangles in output coordinates. */
  readonly occlusions?: readonly {
    x: number;
    y: number;
    w: number;
    h: number;
    color?: readonly [number, number, number];
  }[];
  readonly background?: readonly [number, number, number];
  readonly seed?: number;
  /** Display margin used for the random quad (fraction of frame; default 0.08). */
  readonly margin?: number;
  /** Camera roll in degrees applied to the display quad (about the frame centre). */
  readonly rotation?: number;
  /** Directional motion blur length in pixels (horizontal shake). */
  readonly motionBlur?: number;
  /** Radial exposure fall-off strength (0 = none, 0.5 = corners at half brightness). */
  readonly vignette?: number;
}

export function randomQuad(
  width: number,
  height: number,
  jitter: number,
  seed: number,
  margin = 0.08,
): Quad {
  const rng = createRng(seed);
  const j = (): number => (rng.next() * 2 - 1) * jitter;
  const mx = width * margin;
  const my = height * margin;
  const pts: Point[] = [
    { x: mx + j() * width, y: my + j() * height },
    { x: width - mx + j() * width, y: my + j() * height },
    { x: width - mx + j() * width, y: height - my + j() * height },
    { x: mx + j() * width, y: height - my + j() * height },
  ];
  return [pts[0]!, pts[1]!, pts[2]!, pts[3]!];
}

export function boxBlur(img: RgbaImage, radius: number): RgbaImage {
  if (radius <= 0) return img;
  const r = Math.round(radius);
  const { width: w, height: h } = img;
  const tmp = new Float32Array(w * h * 3);
  const out = createRgba(w, h);
  const d = img.data;
  const win = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    for (let c = 0; c < 3; c++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += d[(y * w + Math.min(w - 1, Math.max(0, k))) * 4 + c]!;
      for (let x = 0; x < w; x++) {
        tmp[(y * w + x) * 3 + c] = acc / win;
        const add = Math.min(w - 1, x + r + 1);
        const sub = Math.max(0, x - r);
        acc += d[(y * w + add) * 4 + c]! - d[(y * w + sub) * 4 + c]!;
      }
    }
  }
  const o = out.data;
  for (let x = 0; x < w; x++) {
    for (let c = 0; c < 3; c++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += tmp[(Math.min(h - 1, Math.max(0, k)) * w + x) * 3 + c]!;
      for (let y = 0; y < h; y++) {
        o[(y * w + x) * 4 + c] = acc / win;
        const add = Math.min(h - 1, y + r + 1);
        const sub = Math.max(0, y - r);
        acc += tmp[(add * w + x) * 3 + c]! - tmp[(sub * w + x) * 3 + c]!;
      }
    }
  }
  for (let i = 3; i < o.length; i += 4) o[i] = 255;
  return out;
}

/** Box filter along x only: approximates horizontal camera shake. */
export function horizontalBlur(img: RgbaImage, length: number): RgbaImage {
  const { width: w, height: h } = img;
  const out = createRgba(w, h);
  const d = img.data;
  const o = out.data;
  const r = Math.floor(length / 2);
  for (let y = 0; y < h; y++) {
    for (let c = 0; c < 3; c++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += d[(y * w + Math.min(w - 1, Math.max(0, k))) * 4 + c]!;
      for (let x = 0; x < w; x++) {
        o[(y * w + x) * 4 + c] = acc / (2 * r + 1);
        acc +=
          d[(y * w + Math.min(w - 1, x + r + 1)) * 4 + c]! -
          d[(y * w + Math.max(0, x - r)) * 4 + c]!;
      }
    }
  }
  for (let i = 3; i < o.length; i += 4) o[i] = 255;
  return out;
}

/** Simulates photographing `display` with a camera. */
export function simulateCapture(display: RgbaImage, opts: CaptureOptions): RgbaImage {
  const seed = opts.seed ?? 1;
  const rng = createRng(seed ^ 0x9e3779b9);
  let quad =
    opts.quad ??
    randomQuad(opts.width, opts.height, opts.perspective ?? 0.03, seed, opts.margin ?? 0.08);
  if (opts.rotation) {
    const a = (opts.rotation * Math.PI) / 180;
    const cx = opts.width / 2;
    const cy = opts.height / 2;
    const rot = (p: Point): Point => ({
      x: cx + (p.x - cx) * Math.cos(a) - (p.y - cy) * Math.sin(a),
      y: cy + (p.x - cx) * Math.sin(a) + (p.y - cy) * Math.cos(a),
    });
    quad = [rot(quad[0]), rot(quad[1]), rot(quad[2]), rot(quad[3])];
  }
  const srcCorners: Point[] = [
    { x: 0, y: 0 },
    { x: display.width, y: 0 },
    { x: display.width, y: display.height },
    { x: 0, y: display.height },
  ];
  const H = computeHomography(srcCorners, quad);
  const Hinv = H && invert3(H);
  if (!Hinv) throw new Error('Degenerate capture quad');
  let img = warpPerspective(
    display,
    Hinv,
    opts.width,
    opts.height,
    opts.background ?? [18, 18, 20],
  );

  if (opts.occlusions?.length) {
    const d = img.data;
    for (const occ of opts.occlusions) {
      const color = occ.color ?? [30, 30, 34];
      for (let y = Math.max(0, Math.floor(occ.y)); y < Math.min(img.height, occ.y + occ.h); y++) {
        for (let x = Math.max(0, Math.floor(occ.x)); x < Math.min(img.width, occ.x + occ.w); x++) {
          const k = (y * img.width + x) * 4;
          d[k] = color[0];
          d[k + 1] = color[1];
          d[k + 2] = color[2];
        }
      }
    }
  }

  if (opts.blur && opts.blur > 0) img = boxBlur(boxBlur(img, opts.blur), opts.blur);
  if (opts.motionBlur && opts.motionBlur > 1)
    img = horizontalBlur(img, Math.round(opts.motionBlur));

  const gain = opts.gain ?? 1;
  const bias = opts.bias ?? 0;
  const gamma = opts.gamma ?? 1;
  const tint = opts.tint ?? [1, 1, 1];
  const noise = opts.noise ?? 0;
  const glare = opts.glare;
  const d = img.data;
  const needsPixelPass =
    !!opts.vignette ||
    gain !== 1 ||
    bias !== 0 ||
    gamma !== 1 ||
    noise > 0 ||
    glare ||
    tint.some((t) => t !== 1);
  if (needsPixelPass) {
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const k = (y * img.width + x) * 4;
        let g = 0;
        const vig = opts.vignette
          ? 1 -
            (opts.vignette *
              (((x - img.width / 2) / (img.width / 2)) ** 2 +
                ((y - img.height / 2) / (img.height / 2)) ** 2)) /
              2
          : 1;
        if (glare) {
          const dist2 = ((x - glare.x) ** 2 + (y - glare.y) ** 2) / (glare.radius * glare.radius);
          g = glare.strength * Math.exp(-dist2 * 2);
        }
        for (let c = 0; c < 3; c++) {
          let v = (d[k + c]! * gain * vig * tint[c]! + bias) / 255;
          v = Math.max(0, v) ** gamma * 255;
          if (noise > 0) {
            // Sum of uniforms ≈ normal (Irwin–Hall, n = 3).
            v += (rng.next() + rng.next() + rng.next() - 1.5) * 2 * noise;
          }
          v += g * (255 - v);
          d[k + c] = v;
        }
      }
    }
  }
  return img;
}
