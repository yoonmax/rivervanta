import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cardToCode, parseCards } from '@rivervanta/shared';
import {
  TinyCnn,
  PASTEL_THEME,
  colouredTable,
  faceColour,
  inferLayout,
  rasterize,
  readFaceCards,
  recognizeFrame,
  simulateCapture,
  type TinyModelJson,
} from '../src';

const net = new TinyCnn(
  JSON.parse(
    readFileSync(
      new URL('../../../apps/web/public/models/glyphnet-v1.json', import.meta.url),
      'utf8',
    ),
  ) as TinyModelJson,
);

describe('face colour classification (four-colour convention)', () => {
  it.each([
    [[220, 40, 52], 'h'],
    [[40, 110, 230], 'd'],
    [[40, 160, 60], 'c'],
    [[20, 22, 28], 's'],
    [[54, 55, 79], 's'],
    // Dim blue-grey (a camera-lifted black face): declined rather than called a diamond.
    [[57, 55, 98], null],
    // Other shades of the same convention (camera samples of a pastel theme).
    [[145, 140, 185], 'd'],
    [[173, 190, 0], 'c'],
    [[245, 20, 15], 'h'],
    [[50, 34, 40], 's'],
    [[230, 120, 20], 'other'],
    [[240, 242, 246], 'white'],
    [[120, 120, 120], null],
  ] as const)('%j → %s', (rgb, suit) => {
    expect(faceColour(rgb[0], rgb[1], rgb[2]).suit).toBe(suit);
  });
});

describe('retrospective reader on an original synthetic coloured-face table', () => {
  const board = parseCards('Qd 9c 2h 3s Ah');
  const hero = parseCards('Kd Jc');
  const img = rasterize(colouredTable(board, hero), 1080, 1500, 1);

  it('reads cards with no confident misreads', () => {
    const res = readFaceCards(img, net);
    const got = res.cards.map((c) => cardToCode(c.card));
    const truth = [...board, ...hero].map(cardToCode);
    const wrong = got.filter((g) => !truth.includes(g));
    expect(wrong).toEqual([]);
    expect(got.length).toBeGreaterThanOrEqual(5);
  });

  it('infers the board row and hero pair', () => {
    const res = readFaceCards(img, net);
    const layout = inferLayout(res.cards, img);
    expect(layout.board.filter(Boolean).length).toBeGreaterThanOrEqual(3);
    expect(layout.hero.length).toBe(2);
  });

  it('runs through recognizeFrame in retrospective mode without enabling live analysis', async () => {
    const cam = simulateCapture(img, {
      width: 900,
      height: 1250,
      perspective: 0.015,
      noise: 3,
      seed: 4,
    });
    const res = await recognizeFrame(
      cam,
      { frameId: 1, timestamp: 0, source: 'image' },
      { retrospective: net },
    );
    expect(res.sceneMode).toBe('retrospective');
    expect(res.screen.controlledScene).toBe(false);
    expect(res.table?.variant.value).toBe('unknown');
    expect(res.issues.some((i) => i.message.includes('Third-party layout'))).toBe(true);
  });

  it('declines to read a blank or felt-only frame', () => {
    const felt = rasterize(colouredTable([], []), 540, 750, 0.5);
    expect(readFaceCards(felt, net).cards).toEqual([]);
  });
});

describe('retrospective reader on a pastel theme (tinted ink, lavender and lime faces)', () => {
  const board = parseCards('Ah 4d 7h Ac 4s');
  const hero = parseCards('Qc 6d');
  const img = rasterize(colouredTable(board, hero, 1080, 1500, PASTEL_THEME), 1080, 1500, 1);

  it('reads cream glyphs on pale faces with no misreads', () => {
    const got = readFaceCards(img, net).cards.map((c) => cardToCode(c.card));
    const truth = [...board, ...hero].map(cardToCode);
    expect(got.filter((g) => !truth.includes(g))).toEqual([]);
    expect(got.length).toBeGreaterThanOrEqual(5);
  });

  it('never reports the same card twice', () => {
    const got = readFaceCards(img, net).cards.map((c) => cardToCode(c.card));
    expect(new Set(got).size).toBe(got.length);
  });
});
