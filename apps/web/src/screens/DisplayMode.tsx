import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  advanceBots,
  applyAction,
  createHand,
  heuristicDecision,
  type EngineState,
} from '@rivervanta/game-state';
import { sceneFromSimulation } from '@rivervanta/vision';
import { SceneCanvas } from '../components/SceneCanvas';
import { navigate, useSearchParam } from '../lib/router';

const SESSION_CODE = 517;

function handStates(seed: number, handNumber: number): EngineState[] {
  let s = createHand({
    seed,
    handNumber,
    players: ['Hero', 'Ada', 'Bram', 'Cleo', 'Dev', 'Esme'].map((label, i) => ({
      label,
      stack: 200 + ((seed + i * 37) % 7) * 25,
      isHero: i === 0,
    })),
    dealerSeat: handNumber % 6,
    smallBlind: 1,
    bigBlind: 2,
  });
  const out = [s];
  let guard = 0;
  while (!s.isComplete && guard++ < 150) {
    s = s.toAct === 0 ? applyAction(s, heuristicDecision(s, 3).action) : advanceBots(s, 0);
    out.push(s);
  }
  // Keep only states where something visible changed (street, folds, showdown).
  return out.filter(
    (st, i) =>
      i === 0 ||
      st.street !== out[i - 1]!.street ||
      st.players.some((p, j) => p.status !== out[i - 1]!.players[j]!.status) ||
      i === out.length - 1,
  );
}

/** Full-screen controlled display for Device A in the two-device demonstration. */
export default function DisplayMode() {
  const seed = Number(useSearchParam('seed') ?? 2026) || 2026;
  const [hand, setHand] = useState(1);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [chrome, setChrome] = useState(true);
  const hideTimer = useRef<number | undefined>(undefined);
  const states = useMemo(() => handStates(seed, hand), [seed, hand]);
  const state = states[Math.min(step, states.length - 1)]!;

  useEffect(() => {
    if (!playing) return;
    const id = window.setTimeout(
      () => {
        if (step < states.length - 1) setStep((s) => s + 1);
        else {
          setHand((h) => h + 1);
          setStep(0);
        }
      },
      step === states.length - 1 ? 6000 : 3500,
    );
    return () => clearTimeout(id);
  }, [playing, step, states.length]);

  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    void nav.wakeLock
      ?.request('screen')
      .then((l) => (lock = l))
      .catch(() => undefined);
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'ArrowRight') setStep((s) => Math.min(states.length - 1, s + 1));
      if (e.key === 'ArrowLeft') setStep((s) => Math.max(0, s - 1));
      if (e.key === ' ') setPlaying((p) => !p);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      void lock?.release();
    };
  }, [states.length]);

  const poke = (): void => {
    setChrome(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setChrome(false), 3000);
  };
  useEffect(() => {
    poke();
    return () => window.clearTimeout(hideTimer.current);
  }, []);

  return (
    <div className="fixed inset-0 bg-[#090C12]" onPointerMove={poke} onPointerDown={poke}>
      <SceneCanvas
        scene={sceneFromSimulation(state, SESSION_CODE)}
        label="RiverVanta controlled display"
      />
      <div
        className={`pb-safe pt-safe pointer-events-none absolute inset-x-0 bottom-0 flex justify-center p-4 transition-opacity duration-300 ${chrome ? 'opacity-100' : 'opacity-0'}`}
      >
        <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-line bg-bg/90 p-1 backdrop-blur">
          <button
            type="button"
            aria-label="Exit display mode"
            className="grid size-10 place-items-center rounded-lg text-muted hover:text-text"
            onClick={() => navigate('/lab')}
          >
            <X size={18} />
          </button>
          <button
            type="button"
            aria-label="Previous step"
            className="grid size-10 place-items-center rounded-lg text-muted hover:text-text"
            onClick={() => setStep((s) => Math.max(0, s - 1))}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            aria-label={playing ? 'Pause' : 'Play'}
            className="grid size-10 place-items-center rounded-lg text-text"
            onClick={() => setPlaying((p) => !p)}
          >
            {playing ? <Pause size={18} /> : <Play size={18} />}
          </button>
          <button
            type="button"
            aria-label="Next step"
            className="grid size-10 place-items-center rounded-lg text-muted hover:text-text"
            onClick={() => setStep((s) => Math.min(states.length - 1, s + 1))}
          >
            <ChevronRight size={18} />
          </button>
          <span className="px-2 font-mono text-[11px] text-faint">
            hand {hand} · {step + 1}/{states.length} · session {SESSION_CODE}
          </span>
        </div>
      </div>
    </div>
  );
}
