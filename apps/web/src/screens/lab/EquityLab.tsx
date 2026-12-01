import { Loader2, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  compareDecisions,
  potOdds,
  rangePercent,
  parseRange,
  topPercentRange,
  formatRange,
  type HandClass,
} from '@rivervanta/poker';
import { cardToInt, type Card } from '@rivervanta/shared';
import {
  Badge,
  Button,
  Panel,
  PanelHeader,
  SectionLabel,
  Segmented,
  Slider,
  cn,
} from '@rivervanta/ui';
import { CardPicker } from '../../components/CardPicker';
import { PlayingCard } from '../../components/PlayingCard';
import { RangeGrid } from '../../components/RangeGrid';
import { BarList, EquityBar, LineChart } from '../../components/charts';
import { analyseLab, sensitivity } from '../../lib/equity-client';
import { RiverSolver } from './RiverSolver';
import { cardLabel, chips, ms, pct } from '../../lib/format';
import type { LabResponse } from '../../workers/equity.worker';

export interface LabPreset {
  readonly hero: (Card | null)[];
  readonly board: (Card | null)[];
  readonly pot: number;
  readonly toCall: number;
  readonly opponents: number;
}

interface Villain {
  label: string;
  range: string;
  hand: (Card | null)[] | null;
}

const RANGE_PRESETS = [
  { label: 'Random', value: 'random' },
  { label: 'Top 5%', value: 'top 5%' },
  { label: 'Top 15%', value: 'top 15%' },
  { label: 'Top 30%', value: 'top 30%' },
  { label: 'Top 50%', value: 'top 50%' },
  { label: 'Premium', value: 'QQ+, AKs, AKo' },
];

type Target =
  { kind: 'hero' | 'board'; index: number } | { kind: 'villain'; v: number; index: number };

export function EquityLab({ preset }: { readonly preset?: LabPreset | null }) {
  const [variant, setVariant] = useState<'nlhe' | 'plo4'>('nlhe');
  const [hero, setHero] = useState<(Card | null)[]>(
    preset?.hero ?? [
      { rank: 'A', suit: 'h' },
      { rank: 'K', suit: 'h' },
    ],
  );
  const [board, setBoard] = useState<(Card | null)[]>(
    preset?.board ?? [
      { rank: 'Q', suit: 'h' },
      { rank: '7', suit: 'c' },
      { rank: '2', suit: 'h' },
      null,
      null,
    ],
  );
  const [villains, setVillains] = useState<Villain[]>(
    Array.from({ length: preset?.opponents ?? 1 }, (_, i) => ({
      label: `Villain ${i + 1}`,
      range: i === 0 ? 'top 30%' : 'random',
      hand: null,
    })),
  );
  const [selectedVillain, setSelectedVillain] = useState(0);
  const [pot, setPot] = useState(preset?.pot ?? 100);
  const [toCall, setToCall] = useState(preset?.toCall ?? 50);
  const [stack, setStack] = useState(600);
  const [foldEquity, setFoldEquity] = useState(0.35);
  const [foldModel, setFoldModel] = useState<'indifference' | 'fixed'>('indifference');
  const [mode, setMode] = useState<'auto' | 'exact' | 'monte-carlo'>('auto');
  const [trials, setTrials] = useState(50_000);
  const [seed, setSeed] = useState(42);
  const [picker, setPicker] = useState<Target | null>(null);
  const [res, setRes] = useState<LabResponse | null>(null);
  const [sens, setSens] = useState<{ percent: number; equity: number; se: number }[] | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const runId = useRef(0);

  useEffect(() => {
    setHero((h) =>
      variant === 'plo4'
        ? [...h.slice(0, 4), ...Array(Math.max(0, 4 - h.length)).fill(null)]
        : h.slice(0, 2),
    );
    if (variant === 'plo4')
      setVillains((vs) => vs.map((v) => ({ ...v, range: 'random', hand: null })));
  }, [variant]);

  const used = useMemo(() => {
    const s = new Set<number>();
    [...hero, ...board, ...villains.flatMap((v) => v.hand ?? [])].forEach(
      (c) => c && s.add(cardToInt(c)),
    );
    return s;
  }, [hero, board, villains]);

  const boardCards = board.filter((c): c is Card => !!c);
  const heroCards = hero.filter((c): c is Card => !!c);
  const boardValid = [0, 3, 4, 5].includes(boardCards.length);
  const ready =
    heroCards.length === hero.length &&
    [0, 3, 4, 5].includes(boardCards.length) &&
    villains.every((v) => !v.hand || v.hand.every(Boolean));

  const rangeError = useMemo(() => {
    for (const v of villains) {
      if (v.hand) continue;
      try {
        if (!/^(random|any)$/i.test(v.range.trim()) && rangePercent(parseRange(v.range)) === 0)
          return `${v.label}: range is empty`;
      } catch (e) {
        return `${v.label}: ${e instanceof Error ? e.message : 'invalid range'}`;
      }
    }
    return null;
  }, [villains]);

  const sizes = useMemo(
    () => [
      ...new Set(
        (toCall > 0
          ? [toCall * 3, toCall + pot + toCall, stack]
          : [Math.round(pot * 0.33), Math.round(pot * 0.66), pot, stack]
        )
          .map((x) => Math.min(x, stack))
          .filter((x) => x > toCall),
      ),
    ],
    [pot, toCall, stack],
  );
  const sizesKey = sizes.join(',');

  // Serialised inputs: recompute only when the situation actually changes.
  const heroKey = JSON.stringify(hero);
  const boardKey = JSON.stringify(board);
  const villainsKey = JSON.stringify(villains);

  useEffect(() => {
    if (!ready || rangeError) return;
    const id = ++runId.current;
    setRunning(true);
    setError(null);
    const req = {
      variant,
      hero: heroCards.map(cardToInt),
      board: boardCards.map(cardToInt),
      villains: villains.map((v) => ({
        label: v.label,
        range: v.range,
        hand: v.hand ? v.hand.map((c) => cardToInt(c!)) : null,
      })),
      trials,
      seed,
      mode,
      foldEquity,
      foldModel,
      pot,
      sizes,
    };
    const t = setTimeout(() => {
      analyseLab(req)
        .then((r) => id === runId.current && setRes(r))
        .catch(
          (e: unknown) =>
            id === runId.current && setError(e instanceof Error ? e.message : String(e)),
        )
        .finally(() => id === runId.current && setRunning(false));
      if (variant === 'nlhe' && villains.length === 1 && !villains[0]!.hand) {
        sensitivity({
          hero: req.hero,
          board: req.board,
          percents: [5, 10, 20, 30, 50, 75, 100],
          seed,
          trials: 6000,
        })
          .then((s) => id === runId.current && setSens(s))
          .catch(() => id === runId.current && setSens(null));
      } else setSens(null);
    }, 150);
    return () => clearTimeout(t);
    // Card arrays are compared through their serialised keys above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    ready,
    rangeError,
    variant,
    heroKey,
    boardKey,
    villainsKey,
    trials,
    seed,
    mode,
    foldEquity,
    foldModel,
    pot,
    sizesKey,
  ]);

  const heroEq = res?.equity.players[0];
  const odds = potOdds(pot, toCall);
  const decisions = heroEq
    ? compareDecisions({
        pot,
        toCall,
        heroStack: stack,
        equity: heroEq.equity,
        sizes,
        foldEquity: villains.length === 1 && foldModel === 'fixed' ? foldEquity : 0,
        equityWhenCalled: res?.equityWhenCalled?.players[0]?.equity,
        perSize: villains.length === 1 ? res?.perSize : undefined,
        foldModel:
          villains.length > 1
            ? 'Multi-way: no fold equity is modelled for aggressive actions.'
            : foldModel === 'indifference'
              ? 'Folds follow the indifference model: the opponent folds amount/(pot+amount) of the time (a pure bluff breaks even) and continues with the strongest remainder of the range by expected hand strength.'
              : `Fixed model: the opponent folds ${Math.round(foldEquity * 100)}% to every size and continues with the strongest remainder by expected hand strength.`,
      })
    : null;

  const pick = (card: Card): void => {
    if (!picker) return;
    if (picker.kind === 'villain') {
      const t = picker;
      setVillains((vs) =>
        vs.map((v, i) =>
          i === t.v ? { ...v, hand: v.hand!.map((c, j) => (j === t.index ? card : c)) } : v,
        ),
      );
    } else if (picker.kind === 'hero')
      setHero((h) => h.map((c, i) => (i === picker.index ? card : c)));
    else setBoard((b) => b.map((c, i) => (i === picker.index ? card : c)));
  };
  const clear = (): void => {
    if (!picker) return;
    if (picker.kind === 'villain') {
      const t = picker;
      setVillains((vs) =>
        vs.map((v, i) =>
          i === t.v ? { ...v, hand: v.hand!.map((c, j) => (j === t.index ? null : c)) } : v,
        ),
      );
    } else if (picker.kind === 'hero')
      setHero((h) => h.map((c, i) => (i === picker.index ? null : c)));
    else setBoard((b) => b.map((c, i) => (i >= picker.index ? null : c)));
  };

  const toggleClass = (cls: HandClass): void => {
    setVillains((vs) =>
      vs.map((v, i) => {
        if (i !== selectedVillain) return v;
        let r;
        try {
          r = /^(random|any)$/i.test(v.range.trim()) ? topPercentRange(100) : parseRange(v.range);
        } catch {
          r = parseRange('');
        }
        const classes = new Map(r.classes);
        if (classes.get(cls)) classes.delete(cls);
        else classes.set(cls, 1);
        return { ...v, range: formatRange({ classes, specific: r.specific }) };
      }),
    );
  };

  const slot = (card: Card | null, onClick: () => void, label: string, disabled = false) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={card ? `${label}: ${cardLabel(card)}` : `${label}: empty`}
      className="rounded-[8px] transition-transform hover:-translate-y-0.5 disabled:opacity-40"
    >
      {card ? (
        <PlayingCard card={card} size="md" />
      ) : (
        <div className="grid aspect-[5/7] w-14 place-items-center rounded-[7px] border border-dashed border-line-strong text-faint">
          <Plus size={16} />
        </div>
      )}
    </button>
  );

  const sv = villains[selectedVillain] ?? villains[0]!;

  return (
    <div className="flex flex-col gap-4 xl:grid xl:grid-cols-[minmax(0,1fr)_420px] xl:items-start">
      <div className="contents xl:block xl:space-y-4">
        <Panel className="order-1 xl:order-none">
          <PanelHeader
            title="Situation"
            meta={
              <Segmented
                label="Variant"
                value={variant}
                onChange={setVariant}
                options={[
                  { value: 'nlhe', label: "Hold'em" },
                  { value: 'plo4', label: 'Omaha · exp.' },
                ]}
              />
            }
          />
          <div className="space-y-5 px-4 py-4">
            <div className="flex flex-wrap gap-x-8 gap-y-4">
              <div>
                <SectionLabel>Hero</SectionLabel>
                <div className="mt-2 flex gap-1.5">
                  {hero.map((c, i) => (
                    <span key={i}>
                      {slot(c, () => setPicker({ kind: 'hero', index: i }), `Hero card ${i + 1}`)}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <SectionLabel>Board</SectionLabel>
                <div className="mt-2 flex gap-1.5">
                  {board.map((c, i) => (
                    <span key={i}>
                      {slot(
                        c,
                        () => setPicker({ kind: 'board', index: i }),
                        `Board card ${i + 1}`,
                        i > 0 && !board[i - 1] && !c,
                      )}
                    </span>
                  ))}
                </div>
              </div>
            </div>
            {!boardValid && (
              <p className="text-[12px] text-warning">Board must have 0, 3, 4 or 5 cards.</p>
            )}

            <div>
              <div className="flex items-center justify-between">
                <SectionLabel>Opponents</SectionLabel>
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Plus size={14} />}
                    disabled={villains.length >= 5}
                    onClick={() =>
                      setVillains((v) => [
                        ...v,
                        { label: `Villain ${v.length + 1}`, range: 'random', hand: null },
                      ])
                    }
                  >
                    Add
                  </Button>
                </div>
              </div>
              <div className="mt-2 space-y-2">
                {villains.map((v, i) => (
                  <div
                    key={i}
                    className={cn(
                      'rounded-xl border p-3',
                      i === selectedVillain ? 'border-accent/50 bg-accent/5' : 'border-line',
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedVillain(i)}
                        className="text-[13px] font-medium text-text"
                      >
                        {v.label}
                      </button>
                      {res && (
                        <span className="font-mono text-[11px] text-faint">
                          {res.villainCombos[i] ?? 0} combos
                        </span>
                      )}
                      <div className="ml-auto flex gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setVillains((vs) =>
                              vs.map((x, j) =>
                                j === i
                                  ? {
                                      ...x,
                                      hand: x.hand
                                        ? null
                                        : Array(variant === 'plo4' ? 4 : 2).fill(null),
                                    }
                                  : x,
                              ),
                            )
                          }
                        >
                          {v.hand ? 'Use range' : 'Exact hand'}
                        </Button>
                        {villains.length > 1 && (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Remove ${v.label}`}
                            onClick={() => {
                              setVillains((vs) => vs.filter((_, j) => j !== i));
                              setSelectedVillain(0);
                            }}
                          >
                            <Trash2 size={14} />
                          </Button>
                        )}
                      </div>
                    </div>
                    {v.hand ? (
                      <div className="mt-2 flex gap-1.5">
                        {v.hand.map((c, j) => (
                          <span key={j}>
                            {slot(
                              c,
                              () => setPicker({ kind: 'villain', v: i, index: j }),
                              `${v.label} card ${j + 1}`,
                            )}
                          </span>
                        ))}
                      </div>
                    ) : variant === 'plo4' ? (
                      <p className="mt-1.5 text-[12px] text-muted">
                        Omaha opponents are modelled with uniformly random hands.
                      </p>
                    ) : (
                      <div className="mt-2 space-y-2">
                        <div className="scrollbar-none -mx-1 flex gap-1 overflow-x-auto px-1">
                          {RANGE_PRESETS.map((p) => (
                            <button
                              key={p.value}
                              type="button"
                              onClick={() =>
                                setVillains((vs) =>
                                  vs.map((x, j) => (j === i ? { ...x, range: p.value } : x)),
                                )
                              }
                              className={cn(
                                'h-8 shrink-0 rounded-lg border px-2.5 text-[12px]',
                                v.range === p.value
                                  ? 'border-accent text-text'
                                  : 'border-line text-muted hover:text-text',
                              )}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                        <label className="sr-only" htmlFor={`range-${i}`}>
                          {v.label} range
                        </label>
                        <input
                          id={`range-${i}`}
                          value={v.range}
                          onChange={(e) =>
                            setVillains((vs) =>
                              vs.map((x, j) => (j === i ? { ...x, range: e.target.value } : x)),
                            )
                          }
                          spellCheck={false}
                          className="h-10 w-full rounded-lg border border-line bg-bg px-3 font-mono text-[13px] text-text"
                          placeholder="e.g. QQ+, AKs, A5s-A2s, top 20%"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {rangeError && <p className="mt-2 text-[12px] text-error">{rangeError}</p>}
            </div>
          </div>
        </Panel>

        {variant === 'nlhe' && !sv.hand && (
          <Panel className="order-6 xl:order-none">
            <PanelHeader
              title={`${sv.label} range`}
              meta={(() => {
                try {
                  return `${pct(/^(random|any)$/i.test(sv.range.trim()) ? 1 : rangePercent(parseRange(sv.range)), 1)} of hands`;
                } catch {
                  return 'invalid';
                }
              })()}
            />
            <div className="px-4 py-4">
              <RangeGrid
                range={/^(random|any)$/i.test(sv.range.trim()) ? 'top 100%' : sv.range}
                onToggle={toggleClass}
              />
              <p className="mt-2 text-[11.5px] text-faint">
                "Top X%" orders hands by all-in equity against a random hand — a heuristic, not a
                solver range.
              </p>
            </div>
          </Panel>
        )}

        <Panel className="order-4 xl:order-none">
          <PanelHeader title="Betting situation (virtual chips)" />
          <div className="grid gap-x-6 px-4 py-3 sm:grid-cols-2">
            <Slider
              id="pot"
              label="Pot before hero acts"
              value={pot}
              min={0}
              max={1000}
              step={5}
              onValueChange={setPot}
              format={chips}
            />
            <Slider
              id="call"
              label="Amount to call"
              value={toCall}
              min={0}
              max={500}
              step={5}
              onValueChange={setToCall}
              format={chips}
            />
            <Slider
              id="stack"
              label="Hero stack behind"
              value={stack}
              min={10}
              max={2000}
              step={10}
              onValueChange={setStack}
              format={chips}
            />
            <div className="py-2">
              <div className="mb-2 text-[13px] text-muted">Opponent folds to aggression</div>
              <Segmented
                label="Fold model"
                className="w-full"
                value={foldModel}
                onChange={setFoldModel}
                options={[
                  { value: 'indifference', label: 'Indifference (by size)' },
                  { value: 'fixed', label: 'Fixed %' },
                ]}
              />
              {foldModel === 'fixed' ? (
                <Slider
                  id="fe"
                  label="Fold frequency (all sizes)"
                  value={foldEquity}
                  min={0}
                  max={0.9}
                  step={0.05}
                  onValueChange={setFoldEquity}
                  format={(v) => pct(v, 0)}
                />
              ) : (
                <p className="mt-2 text-[11.5px] leading-relaxed text-faint">
                  Folds amount/(pot+amount) of the time, so larger bets face stronger continuing
                  ranges.
                </p>
              )}
            </div>
          </div>
        </Panel>
      </div>

      <div className="contents xl:block xl:space-y-4">
        <Panel className="order-2 xl:order-none">
          <PanelHeader
            title="Equity"
            meta={
              running ? (
                <span className="flex items-center gap-1.5">
                  <Loader2 size={13} className="animate-spin" /> computing
                </span>
              ) : res ? (
                <Badge tone="accent">{res.equity.method}</Badge>
              ) : null
            }
          />
          <div className="space-y-4 px-4 py-4">
            {error && (
              <p className="text-[12.5px] text-error" role="alert">
                {error}
              </p>
            )}
            {!ready && (
              <p className="text-[13px] text-muted">
                Select hero cards and a board of 0, 3, 4 or 5 cards.
              </p>
            )}
            {res && heroEq && (
              <>
                <div className="flex items-end justify-between">
                  <div>
                    <div
                      className="font-mono text-4xl tabular-nums tracking-tight text-text"
                      data-testid="hero-equity"
                    >
                      {pct(heroEq.equity)}
                    </div>
                    <div className="mt-1 text-[12px] text-muted">
                      win {pct(heroEq.win)} · tie {pct(heroEq.tie)} · lose {pct(heroEq.lose)}
                    </div>
                  </div>
                  <div className="text-right font-mono text-[11px] text-faint">
                    {res.equity.method === 'exact'
                      ? `${res.equity.trials.toLocaleString()} outcomes`
                      : `±${pct(heroEq.standardError * 1.96, 2)} (95%)`}
                    <br />
                    {ms(res.equity.durationMs)}
                  </div>
                </div>
                <EquityBar win={heroEq.win} tie={heroEq.tie} lose={heroEq.lose} />
                {res.equity.players.length > 2 && (
                  <BarList
                    items={res.equity.players.map((p, i) => ({
                      label: p.label,
                      value: p.equity,
                      highlight: i === 0,
                    }))}
                    format={(v) => pct(v)}
                  />
                )}
              </>
            )}
            <div className="grid grid-cols-3 gap-2 border-t border-line pt-3">
              <Segmented
                label="Method"
                value={mode}
                onChange={setMode}
                className="col-span-3"
                options={[
                  { value: 'auto', label: 'Auto' },
                  { value: 'exact', label: 'Exact' },
                  { value: 'monte-carlo', label: 'Monte Carlo' },
                ]}
              />
              <label className="col-span-2 flex items-center gap-2 text-[12px] text-muted">
                Trials
                <select
                  value={trials}
                  onChange={(e) => setTrials(Number(e.target.value))}
                  className="h-9 flex-1 rounded-lg border border-line bg-bg px-2 font-mono text-[12px] text-text"
                >
                  {[10_000, 50_000, 200_000].map((t) => (
                    <option key={t} value={t}>
                      {t.toLocaleString()}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                size="sm"
                variant="ghost"
                icon={<RotateCcw size={13} />}
                onClick={() => setSeed((s) => s + 1)}
                title="Re-seed the Monte Carlo generator"
              >
                seed {seed}
              </Button>
            </div>
          </div>
        </Panel>

        {decisions && heroEq && (
          <Panel className="order-3 xl:order-none">
            <PanelHeader title="Decision comparison" meta={<Badge>model, not advice</Badge>} />
            <div className="space-y-3 px-4 py-4">
              {toCall > 0 && (
                <div className="grid grid-cols-2 gap-3 text-[12px]">
                  <div className="rounded-lg border border-line px-3 py-2">
                    <div className="text-faint">Pot odds</div>
                    <div className="font-mono text-text">{odds.ratio.toFixed(2)} : 1</div>
                  </div>
                  <div className="rounded-lg border border-line px-3 py-2">
                    <div className="text-faint">Required equity</div>
                    <div
                      className={cn(
                        'font-mono',
                        heroEq.equity >= odds.requiredEquity ? 'text-success' : 'text-warning',
                      )}
                    >
                      {pct(odds.requiredEquity)}
                    </div>
                  </div>
                </div>
              )}
              <ul className="divide-y divide-line rounded-lg border border-line">
                {decisions.options.map((o) => (
                  <li
                    key={o.id}
                    className={cn(
                      'flex items-start justify-between gap-3 px-3 py-2.5',
                      o.id === decisions.best.id && 'bg-accent/8',
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[13px] text-text">
                        {o.label}
                        {o.id === decisions.best.id && <Badge tone="accent">highest EV here</Badge>}
                      </div>
                      <div className="mt-0.5 text-[11.5px] leading-snug text-faint">{o.detail}</div>
                    </div>
                    <div
                      className={cn(
                        'shrink-0 font-mono text-[13px] tabular-nums',
                        o.ev >= 0 ? 'text-success' : 'text-error',
                      )}
                    >
                      {o.ev >= 0 ? '+' : ''}
                      {o.ev.toFixed(1)}
                    </div>
                  </li>
                ))}
              </ul>
              {res && res.perSize.length > 0 && (
                <p className="text-[11.5px] text-muted">
                  Equity when called is computed separately for each size against the strongest
                  continuing part of the range (expected hand strength).
                </p>
              )}
              <details className="text-[11.5px] text-faint">
                <summary className="cursor-pointer text-muted">Assumptions and limitations</summary>
                <ul className="mt-2 list-disc space-y-1 pl-4">
                  {[...decisions.assumptions, ...res!.equity.assumptions].map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                  {villains.length > 1 && (
                    <li>Fold equity is not modelled multi-way; aggressive EVs assume no folds.</li>
                  )}
                </ul>
              </details>
            </div>
          </Panel>
        )}

        {res?.draws && (
          <Panel className="order-7 xl:order-none">
            <PanelHeader
              title="Drawing probabilities"
              meta={`${res.draws.outs.length} improving cards / ${res.draws.unseen} unseen`}
            />
            <div className="space-y-3 px-4 py-4">
              <div className="grid grid-cols-2 gap-3 text-[12px]">
                <div className="rounded-lg border border-line px-3 py-2">
                  <div className="text-faint">Next card improves</div>
                  <div className="font-mono text-text">
                    {pct(res.draws.nextCardImproveProbability)}
                  </div>
                </div>
                <div className="rounded-lg border border-line px-3 py-2">
                  <div className="text-faint">Improves by river</div>
                  <div className="font-mono text-text">
                    {pct(res.draws.riverImproveProbability)}
                  </div>
                </div>
              </div>
              <BarList
                items={res.draws.riverDistribution
                  .filter((d) => d.probability > 0)
                  .reverse()
                  .map((d) => ({
                    label: d.category,
                    value: d.probability,
                    highlight: d.category === res.draws!.currentCategory,
                  }))}
                format={(v) => pct(v)}
              />
              <p className="text-[11px] text-faint">
                Exact enumeration over unseen cards; counts category improvements (including board
                pairs), which is not the same as "outs to win".
              </p>
            </div>
          </Panel>
        )}

        {variant === 'nlhe' &&
          boardCards.length === 5 &&
          heroCards.length === 2 &&
          villains.length === 1 &&
          !villains[0]!.hand && (
            <RiverSolver
              board={boardCards.map(cardToInt)}
              hero={heroCards.map(cardToInt)}
              villainRange={villains[0]!.range}
              pot={pot}
              stack={stack}
            />
          )}

        {sens && (
          <Panel className="order-8 xl:order-none">
            <PanelHeader title="Assumption sensitivity" meta="equity vs top-X% range" />
            <div className="px-4 py-4">
              <LineChart
                points={sens.map((s) => ({ x: s.percent, y: s.equity, se: s.se }))}
                xLabel="Villain range width (top % of hands)"
                yLabel="Hero equity"
                marker={toCall > 0 ? odds.requiredEquity : undefined}
              />
              <p className="mt-1 text-[11px] text-faint">
                Dashed line: equity required by the current pot odds. Shaded band: ±2 standard
                errors where sampled.
              </p>
            </div>
          </Panel>
        )}
      </div>

      <CardPicker
        open={picker !== null}
        onOpenChange={(o) => !o && setPicker(null)}
        used={used}
        onPick={pick}
        onClear={clear}
      />
    </div>
  );
}
