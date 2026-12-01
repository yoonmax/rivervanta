import { createRng, fullDeck, shuffleInPlace, type Card } from '@rivervanta/shared';
import { SCENE_HEIGHT, SCENE_WIDTH } from '../spec';
import type { RgbaImage } from '../image/types';
import { rasterize } from './raster';
import { buildScene, type SceneState } from './scene';

/** Deterministic random controlled scene with its ground truth (original synthetic data). */
export function randomScene(
  seed: number,
  boardCount = 5,
): { scene: SceneState; truth: Map<string, Card> } {
  const rng = createRng(seed);
  const deck = shuffleInPlace(fullDeck(), rng);
  const truth = new Map<string, Card>();
  const board = [0, 1, 2, 3, 4].map((i) => {
    if (i >= boardCount) return null;
    const c = deck.pop()!;
    truth.set(`board:${i}`, c);
    return c;
  });
  const hero = [deck.pop()!, deck.pop()!];
  hero.forEach((c, i) => truth.set(`hero:${i}`, c));
  const showdown = [deck.pop()!, deck.pop()!];
  showdown.forEach((c, i) => truth.set(`seat:3:${i}`, c));
  const pot = Math.round((5 + rng.next() * 400) * 4) / 4;
  return {
    truth,
    scene: {
      sessionCode: seed % 1024,
      board,
      pot,
      seats: [
        { seat: 0, status: 'active', stack: 100 + (seed % 300), cards: hero, isDealer: false },
        { seat: 1, status: 'folded', stack: 80 + (seed % 17), cards: 'none', isDealer: true },
        { seat: 2, status: 'active', stack: 210, cards: 'hidden', isDealer: false },
        { seat: 3, status: 'all-in', stack: 0, cards: showdown, isDealer: false },
        { seat: 4, status: 'empty', stack: null, cards: 'none', isDealer: false },
        { seat: 5, status: 'active', stack: 55.5, cards: 'hidden', isDealer: false },
      ],
    },
  };
}

export function renderScene(scene: SceneState, width = 1200): RgbaImage {
  const height = Math.round((width * SCENE_HEIGHT) / SCENE_WIDTH);
  return rasterize(buildScene(scene), width, height, width / SCENE_WIDTH);
}
