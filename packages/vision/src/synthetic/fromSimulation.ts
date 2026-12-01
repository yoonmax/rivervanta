import type { SimulationState } from '@rivervanta/shared';
import type { SceneSeat, SceneState } from './scene';

/**
 * Converts a controlled-simulator state to a displayable scene. Opponent hole cards are
 * shown face-down until showdown (or when `revealAll` is set for teaching purposes).
 */
export function sceneFromSimulation(
  state: SimulationState,
  sessionCode: number,
  revealAll = false,
): SceneState {
  const seats: SceneSeat[] = state.players.map((p) => {
    const showdown = state.street === 'showdown' && p.status !== 'folded';
    let cards: SceneSeat['cards'];
    if (p.status === 'folded' || p.status === 'sitting-out' || p.status === 'empty') cards = 'none';
    else if (p.isHero || showdown || revealAll) cards = p.holeCards;
    else cards = 'hidden';
    return {
      seat: p.seat,
      status: p.status === 'sitting-out' ? 'empty' : p.status,
      stack: p.stack,
      cards,
      isDealer: p.seat === state.dealerSeat,
      label: p.isHero ? 'HERO' : p.label.toUpperCase(),
    };
  });
  const board = [0, 1, 2, 3, 4].map((i) => state.board[i] ?? null);
  return {
    sessionCode,
    board,
    pot: state.pot,
    seats,
    caption: `Hand ${state.handNumber} · ${state.street.toUpperCase()}`,
  };
}
