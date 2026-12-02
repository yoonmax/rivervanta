import {
  CARD_RANKS,
  makeConfidence,
  type BoundingBox,
  type Card,
  type CardSuit,
} from '@rivervanta/shared';
import { connectedComponents, histogram, type Component } from '../image/ops';
import type { RgbaImage } from '../image/types';
import type { TinyCnn } from '../nn/tiny-cnn';

/**
 * Retrospective reader for third-party card designs (no controlled scene required).
 *
 * Supports the two common digital designs observed in the reference media:
 *  1. **Coloured faces** (four-colour decks): white glyphs on red / green / blue / near-black
 *     faces. Suit comes from the face colour (the four-colour convention), cross-checked
 *     against pip shapes; rank from GlyphNet.
 *  2. **White faces**: dark or coloured glyphs on a light face. Rank from GlyphNet (inverted
 *     polarity); suit from pip shape, constrained by ink colour (red vs. black).
 *
 * Pipeline: glyph components → uniform face region growing → geometry gates → glyph
 * classification → one card per rank glyph. Every gate exists to *decline* rather than guess.
 */

export interface FaceCard {
  readonly card: Card;
  readonly box: BoundingBox;
  readonly glyphBox: BoundingBox;
  readonly confidence: number;
  readonly components: { readonly rank: number; readonly suit: number; readonly geometry: number };
  readonly style: 'coloured-face' | 'white-face';
  readonly suitSource: 'face-colour' | 'pip' | 'pip+colour';
}

export interface FaceReaderResult {
  readonly cards: readonly FaceCard[];
  readonly glyphCandidates: number;
  readonly regions: number;
  readonly classified: number;
  /** Stage timings in ms (planes, glyph components, face regions, classification). */
  readonly timings: { planes: number; components: number; regions: number; classify: number };
}

const RANK_CODES = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] as const;
const PIP_SUITS: readonly CardSuit[] = ['s', 'h', 'd', 'c'];
const GLYPH = 32;
/**
 * GlyphNet input plane per face: min-RGB gives the most glyph/face contrast on saturated or
 * dark faces; on pale faces (slate lavender, min channel ≈ 140) luma keeps the contrast that
 * min-RGB loses against cream or white glyphs.
 */
const PALE_FACE_MIN = 100;
const TINT_LUM_FACTOR = 0.75;

type FaceColour = CardSuit | 'white' | 'other' | null;

/**
 * Classifies a card-face colour (RGB). Four-colour decks follow a convention — hearts red,
 * clubs green, diamonds blue, spades black — but every theme picks its own shades (pure blue
 * or slate lavender, emerald or lime) and cameras shift them further, so the mapping is by
 * broad hue sector rather than by tuned RGB ratios. A saturated face whose hue fits no sector
 * is `'other'`: the suit then has to come from the pip shape alone. Null means "not a face".
 */
export function faceColour(r: number, g: number, b: number): { suit: FaceColour; score: number } {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = max - min;
  if (min > 165 && chroma < 45) return { suit: 'white', score: Math.min(1, (min - 165) / 40) };
  // Near-black faces: cameras lift and tint them (e.g. RGB 54,55,79), so allow some cast.
  if (max < 100 && chroma < 42) return { suit: 's', score: Math.min(1, (100 - max) / 40) };
  if (chroma < 30) return { suit: null, score: 0 };
  let hue: number;
  if (max === r) hue = (60 * (g - b)) / chroma;
  else if (max === g) hue = 120 + (60 * (b - r)) / chroma;
  else hue = 240 + (60 * (r - g)) / chroma;
  if (hue < 0) hue += 360;
  const sat = chroma / max;
  const score = Math.min(1, (sat - 0.12) / 0.4);
  if ((hue < 25 || hue >= 335) && chroma >= 60 && r > 90) return { suit: 'h', score };
  if (hue >= 50 && hue < 170 && chroma >= 40 && g > 70) return { suit: 'c', score };
  // Dim blue-grey is how cameras render black faces (e.g. 57,55,98): not a diamond face.
  if (hue >= 185 && hue < 275 && b > 120) return { suit: 'd', score };
  if (max < 110) return { suit: null, score: 0 };
  return { suit: 'other', score: score * 0.5 };
}

interface Plane {
  readonly w: number;
  readonly h: number;
  readonly min: Uint8Array;
  readonly chroma: Uint8Array;
  /** Rec.601 luma: separates light glyphs from saturated faces whatever their tint. */
  readonly lum: Uint8Array;
}

function planes(img: RgbaImage): Plane {
  const n = img.width * img.height;
  const min = new Uint8Array(n);
  const chroma = new Uint8Array(n);
  const lum = new Uint8Array(n);
  const d = img.data;
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    const r = d[i]!;
    const g = d[i + 1]!;
    const b = d[i + 2]!;
    const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
    const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
    min[j] = mn;
    chroma[j] = mx - mn;
    lum[j] = (r * 77 + g * 150 + b * 29) >> 8;
  }
  return { w: img.width, h: img.height, min, chroma, lum };
}

/** Median of the three channels over sampled ring pixels plus uniformity. */
function ringStats(
  img: RgbaImage,
  box: BoundingBox,
  pad: number,
  exclude: Uint8Array,
): { rgb: [number, number, number]; uniform: number } | null {
  // Rank glyphs sit in the top-left corner, so the face interior lies to the right and below;
  // sampling only a thin margin on the left/top avoids picking up the table at the card edge.
  const x0 = Math.max(0, Math.floor(box.x - pad * 0.25));
  const y0 = Math.max(0, Math.floor(box.y - pad * 0.25));
  const x1 = Math.min(img.width - 1, Math.ceil(box.x + box.width + pad));
  const y1 = Math.min(img.height - 1, Math.ceil(box.y + box.height + pad));
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const step = Math.max(1, Math.round(pad / 4));
  for (let y = y0; y <= y1; y += step) {
    for (let x = x0; x <= x1; x += step) {
      const inside =
        x >= box.x - 1 && x <= box.x + box.width && y >= box.y - 1 && y <= box.y + box.height;
      if (inside) continue;
      const k = y * img.width + x;
      if (exclude[k]) continue;
      rs.push(img.data[k * 4]!);
      gs.push(img.data[k * 4 + 1]!);
      bs.push(img.data[k * 4 + 2]!);
    }
  }
  if (rs.length < 8) return null;
  const med = (a: number[]): number => a.sort((p, q) => p - q)[a.length >> 1]!;
  const rgb: [number, number, number] = [med([...rs]), med([...gs]), med([...bs])];
  let near = 0;
  for (let i = 0; i < rs.length; i++)
    if (Math.abs(rs[i]! - rgb[0]) + Math.abs(gs[i]! - rgb[1]) + Math.abs(bs[i]! - rgb[2]) < 75)
      near++;
  return { rgb, uniform: near / rs.length };
}

/**
 * Grows the uniform face region around a glyph. Glyph pixels are passable. Returns null when
 * the region leaks to the search window border (felt, backgrounds) — not a card.
 */
function growFace(
  img: RgbaImage,
  glyphMask: Uint8Array,
  seedBox: BoundingBox,
  rgb: readonly [number, number, number],
  gh: number,
  regionId: Int32Array,
  id: number,
): { box: BoundingBox; area: number } | null {
  const W = img.width;
  const H = img.height;
  const wx0 = Math.max(0, Math.floor(seedBox.x - 5 * gh));
  const wx1 = Math.min(W - 1, Math.ceil(seedBox.x + seedBox.width + 6 * gh));
  const wy0 = Math.max(0, Math.floor(seedBox.y - 1.6 * gh));
  const wy1 = Math.min(H - 1, Math.ceil(seedBox.y + seedBox.height + 6 * gh));
  // Tuned on the labelled camera footage (sweep 50/60/70): tight enough that blue faces rarely
  // leak into blue felt, loose enough for glare. Leaks fall back to scanFace().
  const tol = 70;
  const match = (k: number): boolean => {
    if (glyphMask[k]) return true;
    const d = img.data;
    return (
      Math.abs(d[k * 4]! - rgb[0]) +
        Math.abs(d[k * 4 + 1]! - rgb[1]) +
        Math.abs(d[k * 4 + 2]! - rgb[2]) <
      tol
    );
  };
  const stack: number[] = [];
  // Seed just right of the glyph at mid-height: always inside the card face.
  const sx = Math.min(wx1, Math.round(seedBox.x + seedBox.width + Math.max(1, gh * 0.25)));
  const sy = Math.min(wy1, Math.round(seedBox.y + seedBox.height * 0.5));
  const seed = sy * W + sx;
  if (!match(seed) || regionId[seed]) return null;
  stack.push(seed);
  regionId[seed] = id;
  let area = 0;
  let x0 = sx;
  let x1 = sx;
  let y0 = sy;
  let y1 = sy;
  let leaked = false;
  const limit = (wx1 - wx0 + 1) * (wy1 - wy0 + 1);
  while (stack.length) {
    const k = stack.pop()!;
    const x = k % W;
    const y = (k - x) / W;
    area++;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (x <= wx0 || x >= wx1 || y <= wy0 || y >= wy1 || area > limit * 0.6) {
      leaked = true;
      break;
    }
    const nb = [k - 1, k + 1, k - W, k + W];
    for (const q of nb) {
      if (regionId[q] || !match(q)) continue;
      regionId[q] = id;
      stack.push(q);
    }
  }
  if (leaked) return null;
  return { box: { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }, area };
}

/**
 * Fallback when region growing leaks (face colour close to the table): measure the face
 * extent with short scanlines from the glyph, stopping at the first sustained colour step.
 * Local measurement is immune to similar colours elsewhere on the table.
 */
function scanFace(
  img: RgbaImage,
  glyphMask: Uint8Array,
  g: BoundingBox,
  rgb: readonly [number, number, number],
): BoundingBox | null {
  const W = img.width;
  const H = img.height;
  const gh = g.height;
  const step = 42;
  const differs = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= W || y >= H) return true;
    const k = y * W + x;
    if (glyphMask[k]) return false;
    const d = img.data;
    return (
      Math.abs(d[k * 4]! - rgb[0]) +
        Math.abs(d[k * 4 + 1]! - rgb[1]) +
        Math.abs(d[k * 4 + 2]! - rgb[2]) >
      step
    );
  };
  const walk = (x: number, y: number, dx: number, dy: number, max: number): number | null => {
    let run = 0;
    for (let i = 0; i < max; i++) {
      const px = Math.round(x + dx * i);
      const py = Math.round(y + dy * i);
      if (differs(px, py)) {
        if (++run >= 3) return i - 2;
      } else run = 0;
    }
    return null;
  };
  const midY = g.y + g.height / 2;
  const right = walk(g.x + g.width + 1, midY, 1, 0, Math.round(gh * 7));
  const left = walk(g.x - 1, midY, -1, 0, Math.round(gh * 1.5));
  const top = walk(g.x + g.width / 2, g.y - 1, 0, -1, Math.round(gh * 1.5));
  const colX = g.x + g.width + Math.max(2, gh * 0.4);
  const bottom = walk(colX, g.y + g.height + 1, 0, 1, Math.round(gh * 7));
  if (right === null || left === null || top === null || bottom === null) return null;
  const x0 = g.x - 1 - left;
  const y0 = g.y - 1 - top;
  const x1 = g.x + g.width + 1 + right;
  const y1 = g.y + g.height + 1 + bottom;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Exactly mirrors research/rivervanta_research/glyphs.py::preprocess. */
export function glyphInput(
  min: Uint8Array,
  w: number,
  h: number,
  box: BoundingBox,
  invert: boolean,
  out: Float32Array,
): void {
  const side = Math.max(box.width, box.height) * 1.3;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const s = side / GLYPH;
  const vals = new Float32Array(GLYPH * GLYPH);
  for (let y = 0; y < GLYPH; y++) {
    for (let x = 0; x < GLYPH; x++) {
      // Pixel-centre sampling identical to cv2.warpAffine with INTER_LINEAR.
      let fx = cx - side / 2 + x * s;
      let fy = cy - side / 2 + y * s;
      fx = Math.min(Math.max(fx, 0), w - 1);
      fy = Math.min(Math.max(fy, 0), h - 1);
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = Math.min(x0 + 1, w - 1);
      const y1 = Math.min(y0 + 1, h - 1);
      const ax = fx - x0;
      const ay = fy - y0;
      const top = min[y0 * w + x0]! + (min[y0 * w + x1]! - min[y0 * w + x0]!) * ax;
      const bot = min[y1 * w + x0]! + (min[y1 * w + x1]! - min[y1 * w + x0]!) * ax;
      const v = top + (bot - top) * ay;
      vals[y * GLYPH + x] = invert ? 255 - v : v;
    }
  }
  const sorted = Float32Array.from(vals).sort();
  const lo = sorted[Math.floor(0.03 * (sorted.length - 1))]!;
  const hi = sorted[Math.floor(0.97 * (sorted.length - 1))]!;
  const range = Math.max(1, hi - lo);
  for (let i = 0; i < vals.length; i++) {
    const v = Math.min(1, Math.max(0, (vals[i]! - lo) / range));
    out[i] = (v - 0.5) / 0.5;
  }
}

interface Classified {
  readonly comp: BoundingBox;
  readonly probs: Float32Array;
  readonly rank: number;
  readonly rankP: number;
  readonly pip: number;
  readonly pipP: number;
}

function classify(
  net: TinyCnn,
  p: Plane,
  box: BoundingBox,
  invert: boolean,
  buf: Float32Array,
  plane: 'min' | 'lum',
): Classified {
  glyphInput(plane === 'lum' ? p.lum : p.min, p.w, p.h, box, invert, buf);
  const probs = net.predict(buf);
  let rank = 0;
  for (let i = 1; i < 13; i++) if (probs[i]! > probs[rank]!) rank = i;
  let pip = 13;
  for (let i = 14; i < 17; i++) if (probs[i]! > probs[pip]!) pip = i;
  return { comp: box, probs, rank, rankP: probs[rank]!, pip: pip - 13, pipP: probs[pip]! };
}

function union(a: BoundingBox, b: BoundingBox): BoundingBox {
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  return {
    x: x0,
    y: y0,
    width: Math.max(a.x + a.width, b.x + b.width) - x0,
    height: Math.max(a.y + a.height, b.y + b.height) - y0,
  };
}

export interface FaceReaderOptions {
  /** Minimum rank probability to report a card. */
  readonly minRankProbability?: number;
  /** Optional diagnostics: called with the reason each glyph or region was rejected. */
  readonly trace?: (event: { box: BoundingBox; reason: string; detail?: unknown }) => void;
}

/**
 * Reads coloured-face and white-face cards from an arbitrary frame (no layout assumptions).
 */
export function readFaceCards(
  img: RgbaImage,
  net: TinyCnn,
  opts: FaceReaderOptions = {},
): FaceReaderResult {
  const minRankP = opts.minRankProbability ?? 0.6;
  const clock = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const T0 = clock();
  const p = planes(img);
  const T1 = clock();
  const n = p.w * p.h;
  const maxSide = Math.max(p.w, p.h);
  const minH = Math.max(7, maxSide * 0.0045);
  const maxH = maxSide * 0.06;

  // 1. Light glyph components on coloured faces: neutral white glyphs, or tinted ones (themes
  //    and night-shift displays render them cream or peach) that are still much lighter than
  //    any saturated face.
  const p995 = (plane: Uint8Array): number => {
    const hist = histogram({ width: p.w, height: p.h, data: Float32Array.from(plane) }, 3);
    const total = hist.reduce((a, b) => a + b, 0);
    let acc = 0;
    for (let v = 255; v >= 0; v--) {
      acc += hist[v]!;
      if (acc >= total * 0.005) return v;
    }
    return 255;
  };
  const tWhite = Math.max(140, p995(p.min) * 0.72);
  const tLum = Math.max(150, p995(p.lum) * TINT_LUM_FACTOR);
  const white = new Uint8Array(n);
  const tinted = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    if (p.min[k]! >= tWhite && p.chroma[k]! <= 70) white[k] = 1;
    // Saturated faces have a low min channel, which keeps them out of this mask whatever
    // their luma; tinted glyphs keep a moderate min channel.
    if (p.lum[k]! >= tLum && p.min[k]! >= 70 && p.chroma[k]! <= 140) tinted[k] = 1;
  }
  const sizeOk = (c: Component): boolean =>
    c.box.height >= minH && c.box.height <= maxH && c.box.width <= c.box.height * 2.2;
  const neutral = connectedComponents(white, p.w, p.h, 10).filter(sizeOk);
  // Neutral components take precedence: the looser tinted mask can bridge a blurred glyph and
  // its pip, so it only contributes components where no neutral glyph exists.
  const overlapsNeutral = (b: BoundingBox): boolean =>
    neutral.some(
      (c) =>
        c.box.x < b.x + b.width &&
        b.x < c.box.x + c.box.width &&
        c.box.y < b.y + b.height &&
        b.y < c.box.y + c.box.height,
    );
  const extra = connectedComponents(tinted, p.w, p.h, 10).filter(
    (c) => sizeOk(c) && !overlapsNeutral(c.box),
  );
  for (const c of extra)
    for (let y = c.box.y; y < c.box.y + c.box.height; y++)
      for (let x = c.box.x; x < c.box.x + c.box.width; x++)
        if (tinted[y * p.w + x]) white[y * p.w + x] = 1;
  const comps = [...neutral, ...extra];

  const T2 = clock();
  const regionId = new Int32Array(n);
  const buf = new Float32Array(GLYPH * GLYPH);
  const cards: FaceCard[] = [];
  const regions = new Map<
    number,
    {
      box: BoundingBox;
      suit: CardSuit | 'other';
      plane: 'min' | 'lum';
      colourScore: number;
      glyphs: Component[];
      gh: number;
    }
  >();
  let nextId = 1;
  let classified = 0;

  for (const c of comps) {
    const gh = c.box.height;
    const ring = ringStats(img, c.box, Math.max(2, gh * 0.4), white);
    const tr = opts.trace;
    if (!ring || ring.uniform < 0.55) {
      tr?.({ box: c.box, reason: 'ring', detail: ring });
      continue;
    }
    const fc = faceColour(...ring.rgb);
    if (!fc.suit || fc.suit === 'white') {
      tr?.({ box: c.box, reason: 'colour', detail: ring.rgb });
      continue;
    }
    const cx = Math.round(c.box.x + c.box.width / 2);
    const cy = Math.round(c.box.y + c.box.height / 2);
    const existing =
      regionId[
        Math.min(p.h - 1, Math.round(c.box.y + c.box.height * 0.5)) * p.w +
          Math.min(p.w - 1, Math.round(c.box.x + c.box.width + Math.max(1, gh * 0.25)))
      ];
    if (existing && regions.has(existing)) {
      regions.get(existing)!.glyphs.push(c);
      continue;
    }
    const id = nextId++;
    void cx;
    void cy;
    let grown = growFace(img, white, c.box, ring.rgb, gh, regionId, id);
    if (!grown) {
      const scanned = scanFace(img, white, c.box, ring.rgb);
      if (!scanned) {
        tr?.({ box: c.box, reason: 'grow', detail: ring.rgb });
        continue;
      }
      // Mark the scanned face so later glyphs inside it join this region.
      for (let y = Math.max(0, scanned.y); y < Math.min(p.h, scanned.y + scanned.height); y++)
        for (let x = Math.max(0, scanned.x); x < Math.min(p.w, scanned.x + scanned.width); x++)
          if (!regionId[y * p.w + x]) regionId[y * p.w + x] = id;
      grown = { box: scanned, area: Math.round(scanned.width * scanned.height * 0.9) };
    }
    // Faces with a lighting gradient stop growing early and come out wider than a card; a
    // local scanline measurement is more reliable there when it yields a card shape.
    if (grown.box.width / grown.box.height > 1.05) {
      const scanned = scanFace(img, white, c.box, ring.rgb);
      if (scanned) {
        const a = scanned.width / scanned.height;
        const hr = scanned.height / gh;
        if (a >= 0.5 && a <= 1.05 && hr >= 2.2 && hr <= 8)
          grown = { box: scanned, area: Math.round(scanned.width * scanned.height * 0.9) };
      }
    }
    const { box } = grown;
    const fill = grown.area / (box.width * box.height);
    const aspect = box.width / box.height;
    const heightRatio = box.height / gh;
    if (fill < 0.5 || aspect < 0.45 || aspect > 2.1 || heightRatio < 2.2 || heightRatio > 8) {
      tr?.({ box: c.box, reason: 'geometry', detail: { box, fill, aspect, heightRatio } });
      continue;
    }
    // The rank glyph sits in the upper part of the card.
    if (c.box.y - box.y > box.height * 0.45) continue;
    regions.set(id, {
      box,
      suit: fc.suit,
      plane: Math.min(...ring.rgb) > PALE_FACE_MIN ? 'lum' : 'min',
      colourScore: fc.score,
      glyphs: [c],
      gh,
    });
  }

  // Attach remaining glyph components that fall inside accepted regions (pips, second digit).
  for (const c of comps) {
    for (const r of regions.values()) {
      const inside =
        c.box.x >= r.box.x - 2 &&
        c.box.y >= r.box.y - 2 &&
        c.box.x + c.box.width <= r.box.x + r.box.width + 2 &&
        c.box.y + c.box.height <= r.box.y + r.box.height + 2;
      if (inside && !r.glyphs.includes(c)) r.glyphs.push(c);
    }
  }

  const T3 = clock();
  for (const r of regions.values()) {
    // Rank candidates: glyphs in the upper 45 % of the region; merge adjacent pairs ("10").
    const top = r.glyphs
      .filter((g) => g.box.y - r.box.y <= r.box.height * 0.45)
      .sort((a, b) => a.box.x - b.box.x);
    const candidates: BoundingBox[] = top.map((g) => g.box);
    const pairs: { merged: BoundingBox; a: BoundingBox; b: BoundingBox }[] = [];
    // Any two candidates side by side (not only x-neighbours: a pip below can sit between them).
    for (let i = 0; i < top.length; i++)
      for (let j = i + 1; j < top.length; j++) {
        const a = top[i]!.box;
        const b = top[j]!.box;
        const gap = b.x - (a.x + a.width);
        const vOverlap = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        if (
          gap < Math.max(a.height, b.height) * 0.75 &&
          vOverlap > Math.min(a.height, b.height) * 0.6 &&
          Math.abs(a.height - b.height) < Math.max(a.height, b.height) * 0.3
        ) {
          candidates.push(union(a, b));
          pairs.push({ merged: union(a, b), a, b });
        }
      }
    const cache = new Map<BoundingBox, Classified>();
    const cls = (b: BoundingBox): Classified => {
      let hit = cache.get(b);
      if (!hit) {
        hit = classify(net, p, b, false, buf, r.plane);
        cache.set(b, hit);
        classified++;
      }
      return hit;
    };
    const results = candidates.map(cls);
    // Structural evidence for "10", the only two-glyph rank: a narrow "1" followed by a glyph of
    // similar height, where neither component reads as a rank on its own.
    for (const pair of pairs) {
      const merged = results.find((x) => x.comp === pair.merged);
      const ra = results.find((x) => x.comp === pair.a);
      const rb = results.find((x) => x.comp === pair.b);
      if (!merged || !ra || !rb) continue;
      const narrowOne = pair.a.width / pair.a.height < 0.7;
      const partsNotRanks = ra.rankP < 0.5 && rb.rankP < 0.5;
      const tIndex = 8;
      if (narrowOne && partsNotRanks && merged.probs[tIndex]! >= 0.15 && merged.rank === tIndex) {
        const boosted = Math.max(merged.rankP, 0.5 + 0.5 * merged.probs[tIndex]!);
        results[results.indexOf(merged)] = { ...merged, rankP: boosted };
      }
    }
    // Pip evidence (only needed when some rank is plausible); stop at the first pip that
    // agrees with the face colour.
    const pipVotes = [0, 0, 0, 0];
    if (results.some((x) => x.rankP >= minRankP * 0.4)) {
      const byArea = [...r.glyphs].sort((a, b) => b.area - a.area);
      for (const g of byArea) {
        const res = cls(g.box);
        if (res.pipP > 0.6) {
          pipVotes[res.pip]! += res.pipP;
          if (PIP_SUITS[res.pip] === r.suit) break;
        }
      }
    }
    const pipSuit = pipVotes.indexOf(Math.max(...pipVotes));
    // A face colour outside the four-colour sectors gives no suit; then one confident pip decides.
    const pipOnly = r.suit === 'other';
    const pipAgree = pipOnly
      ? pipVotes[pipSuit]! >= 0.85
      : pipVotes[pipSuit]! > 0
        ? PIP_SUITS[pipSuit] === r.suit
        : null;
    const suit: CardSuit = pipOnly ? PIP_SUITS[pipSuit]! : (r.suit as CardSuit);

    // Pick rank glyphs: highest-probability, non-overlapping, left-to-right; a fanned pair of
    // overlapping same-colour cards yields two ranks separated horizontally.
    const accepted: Classified[] = [];
    for (const res of [...results].sort((a, b) => b.rankP - a.rankP)) {
      if (res.rankP < minRankP) continue;
      const overlaps = accepted.some(
        (a) =>
          Math.min(a.comp.x + a.comp.width, res.comp.x + res.comp.width) -
            Math.max(a.comp.x, res.comp.x) >
          -r.gh * 0.6,
      );
      if (!overlaps) accepted.push(res);
    }
    const perCard = accepted.length;
    // A single rank needs a card-shaped region; wide regions are only valid as fanned pairs.
    const aspect = r.box.width / r.box.height;
    // A real card face carries at least one pip of the same suit as its colour.
    const requirePip = true;
    // With a matching pip as evidence, tolerate faces truncated by lighting gradients.
    const maxAspect = pipAgree === true ? 1.45 : 1.05;
    if (perCard === 0 || aspect / perCard > maxAspect || (requirePip && pipAgree !== true)) {
      opts.trace?.({
        box: r.box,
        reason: 'region',
        detail: {
          perCard,
          aspect,
          pipAgree,
          pipVotes,
          ranks: results.map((x) => [
            RANK_CODES[x.rank],
            +x.rankP.toFixed(2),
            Math.round(x.comp.x),
            Math.round(x.comp.y),
            Math.round(x.comp.height),
          ]),
        },
      });
      continue;
    }
    accepted
      .sort((a, b) => a.comp.x - b.comp.x)
      .forEach((res, i) => {
        const cardW = r.box.width / perCard;
        const box: BoundingBox =
          perCard === 1
            ? r.box
            : { x: r.box.x + i * cardW, y: r.box.y, width: cardW, height: r.box.height };
        const suitScore =
          pipAgree === false
            ? r.colourScore * 0.5
            : pipAgree
              ? Math.min(1, r.colourScore + 0.2)
              : r.colourScore;
        const geometry = Math.min(1, r.glyphs.length >= 2 ? 1 : 0.8);
        const confidence = Math.sqrt(res.rankP * Math.max(0.05, suitScore)) * geometry;
        cards.push({
          card: { rank: CARD_RANKS[RANK_CODES.indexOf(RANK_CODES[res.rank]!)]!, suit },
          box,
          glyphBox: res.comp,
          confidence: makeConfidence(confidence).score,
          components: { rank: res.rankP, suit: suitScore, geometry },
          style: 'coloured-face',
          suitSource: pipOnly ? 'pip' : pipAgree === null ? 'face-colour' : 'pip+colour',
        });
      });
  }
  // One deck: a card can appear only once per frame. Duplicates come from fragments of the
  // same face (or a pip read as a second region), so keep the most confident reading.
  const best = new Map<string, FaceCard>();
  for (const c of cards) {
    const key = `${c.card.rank}${c.card.suit}`;
    const prev = best.get(key);
    if (!prev || c.confidence > prev.confidence) best.set(key, c);
  }
  const unique = cards.filter((c) => best.get(`${c.card.rank}${c.card.suit}`) === c);
  const T4 = clock();
  return {
    cards: unique,
    glyphCandidates: comps.length,
    regions: regions.size,
    classified,
    timings: { planes: T1 - T0, components: T2 - T1, regions: T3 - T2, classify: T4 - T3 },
  };
}
