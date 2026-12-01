import {
  advanceBots,
  applyAction,
  createHand,
  heuristicDecision,
  type EngineState,
} from '@rivervanta/game-state';
import {
  SCENE_HEIGHT,
  SCENE_WIDTH,
  buildScene,
  drawPrimitives,
  randomQuad,
  sceneFromSimulation,
  simulateCapture,
} from '@rivervanta/vision';

/**
 * Deterministic synthetic "recording" for the public demo: a seeded simulated hand whose
 * states are rendered as the controlled display and then passed through a simulated camera
 * (perspective, exposure, sensor noise, mild blur). The recognition pipeline runs on these
 * frames for real — only the input imagery is synthetic.
 */

export const DEMO_SEED = 20261201;
export const DEMO_SESSION_CODE = 417;

export function demoHandStates(seed = DEMO_SEED): EngineState[] {
  let s = createHand({
    seed,
    handNumber: 7,
    players: [
      { label: 'Hero', stack: 400, isHero: true },
      { label: 'Ada', stack: 360 },
      { label: 'Bram', stack: 520 },
      { label: 'Cleo', stack: 290 },
      { label: 'Dev', stack: 410 },
      { label: 'Esme', stack: 335 },
    ],
    dealerSeat: 4,
    smallBlind: 2,
    bigBlind: 4,
  });
  const states: EngineState[] = [s];
  let guard = 0;
  while (!s.isComplete && guard++ < 120) {
    s = s.toAct === 0 ? applyAction(s, heuristicDecision(s, 99).action) : advanceBots(s, 0);
    if (states[states.length - 1] !== s) states.push(s);
  }
  return states;
}

export interface DemoFrame {
  readonly image: ImageData;
  readonly state: EngineState;
  readonly index: number;
}

/** Renders demo frames (browser only; needs a canvas). */
export function renderDemoFrames(
  states: readonly EngineState[],
  width = 1280,
  height = 720,
): DemoFrame[] {
  const canvas = document.createElement('canvas');
  const dw = 1440;
  const dh = Math.round((dw * SCENE_HEIGHT) / SCENE_WIDTH);
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  return states.map((state, index) => {
    drawPrimitives(
      ctx,
      buildScene(sceneFromSimulation(state, DEMO_SESSION_CODE)),
      dw / SCENE_WIDTH,
    );
    const display = ctx.getImageData(0, 0, dw, dh);
    const seed = 1000 + index;
    const captured = simulateCapture(display, {
      width,
      height,
      quad: randomQuad(width, height, 0.025, seed, 0.06),
      gain: 0.9 + (index % 3) * 0.04,
      bias: 6,
      noise: 3.5,
      blur: index % 4 === 3 ? 1 : 0,
      background: [14, 15, 18],
      seed,
    });
    return {
      image: new ImageData(new Uint8ClampedArray(captured.data), width, height),
      state,
      index,
    };
  });
}
