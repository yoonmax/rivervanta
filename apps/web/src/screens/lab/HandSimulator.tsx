import { Bot, Play, Save, SkipForward } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  advanceBots,
  applyAction,
  completedHandFromSimulation,
  createHand,
  legalActions,
  type EngineState,
} from '@rivervanta/game-state';
import { calculateEquity, potOdds } from '@rivervanta/poker';
import { createId, formatCard } from '@rivervanta/shared';
import { sceneFromSimulation } from '@rivervanta/vision';
import { Badge, Button, Panel, PanelHeader, SectionLabel, Slider } from '@rivervanta/ui';
import { SceneCanvas } from '../../components/SceneCanvas';
import { EquityBar } from '../../components/charts';
import { saveSession } from '../../lib/db';
import { chips, pct } from '../../lib/format';
import type { LabPreset } from './EquityLab';

const NAMES = ['Hero', 'Ada', 'Bram', 'Cleo', 'Dev', 'Esme'];

export function HandSimulator({ onAnalyse }: { readonly onAnalyse: (p: LabPreset) => void }) {
  const [players, setPlayers] = useState(6);
  const [seed, setSeed] = useState(2026);
  const [handNo, setHandNo] = useState(1);
  const [stacks, setStacks] = useState<number[]>(() => Array(6).fill(200));
  const [state, setState] = useState<EngineState | null>(null);
  const [raiseTo, setRaiseTo] = useState(0);
  const [saved, setSaved] = useState(false);

  const deal = (n = handNo, st = stacks): void => {
    const funded = st.slice(0, players).map((s) => (s > 0 ? s : 200));
    const s = createHand({
      seed,
      handNumber: n,
      players: funded.map((stack, i) => ({ label: NAMES[i]!, stack, isHero: i === 0 })),
      dealerSeat: (n - 1) % players,
      smallBlind: 1,
      bigBlind: 2,
    });
    setState(advanceBots(s, 0));
    setSaved(false);
  };

  const legal = state ? legalActions(state) : null;
  const heroTurn = legal?.seat === 0;
  useEffect(() => {
    if (legal?.canBetOrRaise) setRaiseTo(legal.minTo);
  }, [legal?.minTo, legal?.canBetOrRaise]);

  const act = (a: Parameters<typeof applyAction>[1]): void => {
    if (!state) return;
    setState(advanceBots(applyAction(state, a), 0));
  };

  const heroEquity = useMemo(() => {
    if (!state || state.players[0]!.status === 'folded' || state.isComplete) return null;
    const opp = state.players.filter(
      (p) => p.seat !== 0 && (p.status === 'active' || p.status === 'all-in'),
    ).length;
    if (!opp) return null;
    const r = calculateEquity({
      players: [
        { label: 'Hero', kind: 'hand', cards: state.holeInts[0]! },
        ...Array.from({ length: opp }, (_, i) => ({ label: `o${i}`, kind: 'random' as const })),
      ],
      board: state.boardInts,
      mode: 'monte-carlo',
      trials: 4000,
      seed: state.actions.length,
    });
    return { ...r.players[0]!, opp };
  }, [state]);

  const next = (): void => {
    if (!state) return;
    const st = state.players.map((p) => p.stack);
    setStacks(st);
    setHandNo((n) => n + 1);
    deal(handNo + 1, st);
  };

  const save = async (): Promise<void> => {
    if (!state) return;
    const hand = completedHandFromSimulation(state);
    await saveSession({
      id: createId('session'),
      kind: 'simulation',
      createdAt: new Date().toISOString(),
      title: `Simulated hand #${state.handNumber} (seed ${state.seed})`,
      variant: 'nlhe',
      status: 'complete',
      meanConfidence: 1,
      recognizedCards: [...state.board, ...state.players[0]!.holeCards].map((c) => formatCard(c)),
      missing: [],
      observations: state.actions.length,
      hand,
      frames: [],
    });
    setSaved(true);
  };

  const scene = state ? sceneFromSimulation(state, seed % 1024) : null;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-3">
        <div className="aspect-video w-full overflow-hidden rounded-2xl border border-line bg-bg">
          {scene ? (
            <SceneCanvas scene={scene} />
          ) : (
            <div className="grid h-full place-items-center p-6 text-center">
              <div>
                <Bot className="mx-auto text-accent-2" size={26} />
                <p className="mt-2 max-w-sm text-[13px] text-muted">
                  Play No-Limit Hold'em hands against transparent heuristic opponents. Deterministic
                  for a given seed.
                </p>
                <Button
                  className="mt-4"
                  variant="primary"
                  icon={<Play size={16} />}
                  onClick={() => deal()}
                >
                  Deal hand
                </Button>
              </div>
            </div>
          )}
        </div>
        {state && (
          <Panel className="px-4 py-3">
            {heroTurn && legal ? (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {legal.canFold && (
                    <Button variant="danger" onClick={() => act({ type: 'fold' })}>
                      Fold
                    </Button>
                  )}
                  {legal.canCheck ? (
                    <Button variant="secondary" onClick={() => act({ type: 'check' })}>
                      Check
                    </Button>
                  ) : (
                    <Button variant="secondary" onClick={() => act({ type: 'call' })}>
                      Call {chips(legal.callAmount)}
                    </Button>
                  )}
                  {legal.canBetOrRaise && (
                    <Button
                      variant="primary"
                      onClick={() =>
                        act(
                          legal.isBet
                            ? { type: 'bet', to: raiseTo }
                            : { type: 'raise', to: raiseTo },
                        )
                      }
                    >
                      {legal.isBet ? 'Bet' : 'Raise to'} {chips(raiseTo)}
                    </Button>
                  )}
                </div>
                {legal.canBetOrRaise && legal.maxTo > legal.minTo && (
                  <Slider
                    id="raise"
                    label={legal.isBet ? 'Bet size' : 'Raise to'}
                    value={raiseTo}
                    min={legal.minTo}
                    max={legal.maxTo}
                    step={1}
                    onValueChange={setRaiseTo}
                    format={chips}
                  />
                )}
              </div>
            ) : state.isComplete ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-[13px] text-text">
                  {state.winners
                    .map(
                      (w) =>
                        `${NAMES[w.seat]} wins ${chips(w.amount)}${w.handLabel ? ` — ${w.handLabel}` : ''}`,
                    )
                    .join(' · ')}
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Save size={14} />}
                    disabled={saved}
                    onClick={() => void save()}
                  >
                    {saved ? 'Saved' : 'Save'}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<SkipForward size={14} />}
                    onClick={next}
                  >
                    Next hand
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-[13px] text-muted">
                Hero has folded — finish the hand to see the result.
              </p>
            )}
            {state && !state.isComplete && state.players[0]!.status === 'folded' && (
              <Button
                size="sm"
                className="mt-2"
                variant="secondary"
                onClick={() => setState(advanceBots(state, null))}
              >
                Run to completion
              </Button>
            )}
          </Panel>
        )}
      </div>

      <div className="space-y-4">
        <Panel>
          <PanelHeader title="Hero analysis" meta={<Badge tone="accent">controlled sim</Badge>} />
          <div className="space-y-3 px-4 py-4">
            {heroEquity ? (
              <>
                <SectionLabel>
                  Equity vs {heroEquity.opp} random hand{heroEquity.opp > 1 ? 's' : ''}
                </SectionLabel>
                <div className="font-mono text-3xl tabular-nums text-text">
                  {pct(heroEquity.equity)}
                </div>
                <EquityBar win={heroEquity.win} tie={heroEquity.tie} lose={heroEquity.lose} />
                {legal && heroTurn && legal.callAmount > 0 && (
                  <p className="text-[12px] text-muted">
                    Pot odds require {pct(potOdds(state!.pot, legal.callAmount).requiredEquity)}{' '}
                    equity to call {chips(legal.callAmount)} into {chips(state!.pot)}.
                  </p>
                )}
                {state && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      onAnalyse({
                        hero: [...state.players[0]!.holeCards],
                        board: [0, 1, 2, 3, 4].map((i) => state.board[i] ?? null),
                        pot: state.pot,
                        toCall: legal?.seat === 0 ? legal.callAmount : 0,
                        opponents: heroEquity.opp,
                      })
                    }
                  >
                    Open in equity lab
                  </Button>
                )}
              </>
            ) : (
              <p className="text-[13px] text-muted">
                {state ? 'No live decision for hero.' : 'Deal a hand to begin.'}
              </p>
            )}
            <p className="text-[11.5px] leading-relaxed text-faint">
              Equity against random hands ignores how opponents actually play. Opponents use a
              simple, exploitable heuristic (equity vs pot odds) and are not a model of optimal
              play.
            </p>
          </div>
        </Panel>
        <Panel>
          <PanelHeader
            title="Action log"
            meta={state ? `hand ${state.handNumber} · seed ${state.seed}` : undefined}
          />
          <ol className="max-h-72 space-y-1 overflow-y-auto px-4 py-3 font-mono text-[11.5px]">
            {state?.actions.map((a, i) => (
              <li key={i} className="flex justify-between gap-2 text-muted">
                <span>
                  <span className="text-faint">{a.street.slice(0, 4)}</span> {NAMES[a.seat]}{' '}
                  {a.type}
                  {a.allIn ? ' (all-in)' : ''}
                </span>
                {a.amount > 0 && <span className="text-text">{chips(a.amount)}</span>}
              </li>
            )) ?? <li className="text-faint">—</li>}
          </ol>
        </Panel>
        <Panel>
          <PanelHeader title="Table setup" />
          <div className="px-4 py-3">
            <Slider
              id="players"
              label="Players"
              value={players}
              min={2}
              max={6}
              step={1}
              onValueChange={setPlayers}
            />
            <div className="mt-2 flex items-center gap-2">
              <label htmlFor="seed" className="text-[13px] text-muted">
                Seed
              </label>
              <input
                id="seed"
                type="number"
                value={seed}
                onChange={(e) => setSeed(Number(e.target.value) || 0)}
                className="h-10 w-28 rounded-lg border border-line bg-bg px-3 font-mono text-[13px] text-text"
              />
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setHandNo(1);
                  setStacks(Array(6).fill(200));
                  deal(1, Array(6).fill(200));
                }}
              >
                Restart
              </Button>
            </div>
            <p className="mt-2 text-[11.5px] text-faint">
              Blinds 1/2 virtual chips, 100 big-blind stacks.
            </p>
          </div>
        </Panel>
      </div>
    </div>
  );
}
