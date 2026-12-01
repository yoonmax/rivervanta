import { describe, expect, it } from 'vitest';
import { cardToCode } from '@rivervanta/shared';
import {
  computeHomography,
  applyHomography,
  decodeSessionBits,
  encodeSessionCode,
  recognizeFrame,
  simulateCapture,
  createRgba,
  readDigitsImage,
  numberPrimitives,
  rasterize,
  type CaptureOptions,
  type RgbaImage,
} from '../src';
import { randomScene, renderScene } from './fixtures';

async function accuracy(frame: RgbaImage, truth: Map<string, { rank: string; suit: string }>) {
  const res = await recognizeFrame(frame, { frameId: 1, timestamp: 0, source: 'synthetic' });
  let correct = 0;
  let wrong = 0;
  for (const [slot, card] of truth) {
    const o = res.cards.find((c) => c.slot === slot);
    if (!o || !o.card) continue;
    if (o.card.rank === card.rank && o.card.suit === card.suit) correct++;
    else wrong++;
  }
  return { res, correct, wrong, total: truth.size };
}

describe('geometry', () => {
  it('homography maps the four correspondences exactly', () => {
    const src = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 5 },
      { x: 0, y: 5 },
    ];
    const dst = [
      { x: 3, y: 2 },
      { x: 40, y: 6 },
      { x: 37, y: 30 },
      { x: 1, y: 25 },
    ];
    const H = computeHomography(src, dst)!;
    src.forEach((p, i) => {
      const q = applyHomography(H, p);
      expect(q.x).toBeCloseTo(dst[i]!.x, 6);
      expect(q.y).toBeCloseTo(dst[i]!.y, 6);
    });
  });
  it('session signature round-trips and rejects corrupted bits', () => {
    for (const code of [0, 1, 517, 1023])
      expect(decodeSessionBits(encodeSessionCode(code))).toBe(code);
    const bits = encodeSessionCode(517);
    bits[5] = bits[5] ? 0 : 1;
    expect(decodeSessionBits(bits)).toBeNull();
  });
});

describe('controlled-scene recognition (synthetic fixtures)', () => {
  it('reads every card, the pot and seat states from a direct render', async () => {
    const { scene, truth } = randomScene(7);
    const { res, correct, wrong, total } = await accuracy(renderScene(scene), truth);
    expect(res.screen.status).toBe('detected');
    expect(res.screen.controlledScene).toBe(true);
    expect(res.screen.sessionCode).toBe(7);
    expect(wrong).toBe(0);
    expect(correct).toBe(total);
    expect(res.table!.pot!.value).toBe(scene.pot);
    expect(res.table!.street.value).toBe('river');
    const seats = res.table!.players;
    expect(seats[1]!.status).toBe('folded');
    expect(seats[3]!.status).toBe('all-in');
    expect(seats[4]!.status).toBe('empty');
    expect(seats[2]!.holeCards.every((h) => h.status === 'face-down')).toBe(true);
    expect(res.status).toBe('ok');
  });

  const conditions: [string, Partial<CaptureOptions>][] = [
    ['perspective', { perspective: 0.05 }],
    ['dim lighting', { gain: 0.6, bias: 0 }],
    ['bright + low contrast', { gain: 0.8, bias: 45 }],
    ['warm white balance', { tint: [1.08, 1, 0.82] }],
    ['blur', { blur: 1 }],
    ['sensor noise', { noise: 7 }],
  ];
  it.each(conditions)('stays correct under %s (no confident misreads)', async (_name, opts) => {
    let correct = 0;
    let wrong = 0;
    let total = 0;
    for (const seed of [11, 12, 13]) {
      const { scene, truth } = randomScene(seed);
      const frame = simulateCapture(renderScene(scene), {
        width: 1280,
        height: 720,
        perspective: 0.02,
        seed,
        ...opts,
      });
      const r = await accuracy(frame, truth);
      expect(r.res.screen.status).toBe('detected');
      correct += r.correct;
      wrong += r.wrong;
      total += r.total;
    }
    expect(wrong).toBe(0);
    expect(correct / total).toBeGreaterThanOrEqual(0.85);
  });

  it('reports occluded cards as unknown rather than guessing', async () => {
    const { scene, truth } = randomScene(21);
    const display = renderScene(scene);
    // Cover board cards 1–2 entirely (canonical x≈641–959, y≈366–495 at 0.75 scale).
    const frame = simulateCapture(display, {
      width: 1200,
      height: 675,
      quad: [
        { x: 0, y: 0 },
        { x: 1200, y: 0 },
        { x: 1200, y: 675 },
        { x: 0, y: 675 },
      ],
      occlusions: [{ x: 476, y: 270, w: 180, h: 104 }],
    });
    const { res, wrong } = await accuracy(frame, truth);
    expect(wrong).toBe(0);
    const b1 = res.table!.board[1]!;
    expect(b1.card).toBeNull();
    expect(res.table!.street.value).not.toBe('river');
    expect(
      res.issues.some(
        (i) => i.code === 'invalid-board-count' || i.code === 'inconsistent-observation',
      ),
    ).toBe(true);
  });

  it('flags heavy blur in frame quality', async () => {
    const { scene } = randomScene(31);
    const frame = simulateCapture(renderScene(scene), {
      width: 960,
      height: 540,
      seed: 2,
      blur: 4,
    });
    const res = await recognizeFrame(frame, { frameId: 1, timestamp: 0, source: 'synthetic' });
    expect(res.quality.flags).toContain('blurry');
  });

  it('returns no-scene for frames without the controlled display', async () => {
    const { scene } = randomScene(41);
    const res = await recognizeFrame(renderScene({ ...scene, markers: false }), {
      frameId: 1,
      timestamp: 0,
      source: 'image',
    });
    expect(res.status).toBe('no-scene');
    expect(res.table).toBeNull();
    expect(res.cards.every((c) => c.slot.startsWith('free:'))).toBe(true);
  });

  it('returns unsupported for tiny inputs and handles blank frames', async () => {
    expect(
      (await recognizeFrame(createRgba(32, 32), { frameId: 1, timestamp: 0, source: 'image' }))
        .status,
    ).toBe('unsupported');
    const blank = createRgba(640, 360);
    const res = await recognizeFrame(blank, { frameId: 2, timestamp: 0, source: 'image' });
    expect(res.status).toBe('no-scene');
    expect(res.cards).toHaveLength(0);
  });
});

describe('numerical OCR', () => {
  it.each(['0', '7', '42.5', '187.25', '1096', '3.75'])('reads %s', (text) => {
    const img = rasterize(
      [
        { t: 'rect', x: 0, y: 0, w: 400, h: 60, r: 0, fill: '#151C29' },
        ...numberPrimitives(text, 200, 30, 26, '#E8EEFA'),
      ],
      400,
      60,
    );
    const r = readDigitsImage(img);
    expect(r.text).toBe(text);
    expect(r.value).toBe(Number(text));
  });
});

describe('card identity sanity', () => {
  it('labels alternatives for every identified card', async () => {
    const { scene } = randomScene(51);
    const res = await recognizeFrame(renderScene(scene), {
      frameId: 1,
      timestamp: 0,
      source: 'synthetic',
    });
    for (const c of res.cards) {
      expect(c.alternatives?.length).toBe(3);
      if (c.card) expect(cardToCode(c.alternatives![0]!.card)).toBe(cardToCode(c.card));
    }
  });
});
