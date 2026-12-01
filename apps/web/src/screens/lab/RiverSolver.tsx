import { Loader2, Sigma } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Panel, PanelHeader, SectionLabel, Segmented, cn } from '@rivervanta/ui';
import { solveRiverSpot } from '../../lib/equity-client';
import { chips, ms, pct } from '../../lib/format';
import type { RiverResponse } from '../../workers/equity.worker';

const SIZES = [
  { value: '0.5', label: '½ pot' },
  { value: '0.75', label: '¾ pot' },
  { value: '1', label: 'Pot' },
  { value: '1.5', label: '1.5×' },
] as const;

function Freq({ label, value }: { readonly label: string; readonly value: number }) {
  return (
    <div className="flex items-center gap-3 text-[12.5px]">
      <span className="w-40 shrink-0 text-muted">{label}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-300"
          style={{ width: `${Math.round(value * 100)}%` }}
        />
      </div>
      <span className="w-12 text-right font-mono tabular-nums text-text">{pct(value, 0)}</span>
    </div>
  );
}

/**
 * Experimental: approximate equilibrium of a simplified river game (CFR+), with measured
 * exploitability. Shown only for river spots against a single range in the controlled Lab.
 */
export function RiverSolver({
  board,
  hero,
  villainRange,
  pot,
  stack,
}: {
  readonly board: readonly number[];
  readonly hero: readonly number[];
  readonly villainRange: string;
  readonly pot: number;
  readonly stack: number;
}) {
  const [position, setPosition] = useState<'oop' | 'ip'>('oop');
  const [size, setSize] = useState<(typeof SIZES)[number]['value']>('0.75');
  const [heroRange, setHeroRange] = useState('top 45%');
  const [res, setRes] = useState<RiverResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const solve = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      setRes(
        await solveRiverSpot({
          board,
          hero,
          heroRange,
          villainRange,
          heroPosition: position,
          pot: Math.max(1, pot),
          stack: Math.max(1, stack),
          betFraction: Number(size),
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel className="order-5 xl:order-none">
      <PanelHeader title="River equilibrium" meta={<Badge tone="warning">experimental</Badge>} />
      <div className="space-y-4 px-4 py-4">
        <p className="text-[12px] leading-relaxed text-muted">
          CFR+ on a simplified river game: one bet size, call or fold, no raises, both players
          holding ranges (card removal included). The result approximates an equilibrium of{' '}
          <em>this abstraction</em>; exploitability below shows how close it got.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <SectionLabel>Hero acts</SectionLabel>
            <Segmented
              className="mt-1.5 w-full"
              label="Hero position"
              value={position}
              onChange={setPosition}
              options={[
                { value: 'oop', label: 'First (OOP)' },
                { value: 'ip', label: 'Last (IP)' },
              ]}
            />
          </div>
          <div>
            <SectionLabel>Bet size</SectionLabel>
            <Segmented
              className="mt-1.5 w-full"
              label="Bet size"
              value={size}
              onChange={setSize}
              options={SIZES}
            />
          </div>
        </div>
        <div>
          <label
            htmlFor="hero-range"
            className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint"
          >
            Hero range (hero's hand is always included)
          </label>
          <input
            id="hero-range"
            value={heroRange}
            onChange={(e) => setHeroRange(e.target.value)}
            spellCheck={false}
            className="mt-1.5 h-10 w-full rounded-lg border border-line bg-bg px-3 font-mono text-[13px] text-text"
          />
        </div>
        <Button
          variant="primary"
          size="sm"
          icon={busy ? <Loader2 size={14} className="animate-spin" /> : <Sigma size={14} />}
          disabled={busy}
          onClick={() => void solve()}
        >
          {busy ? 'Solving…' : 'Solve spot'}
        </Button>
        {error && (
          <p className="text-[12.5px] text-error" role="alert">
            {error}
          </p>
        )}
        {res && (
          <div className="space-y-4" data-testid="river-solution">
            <div className="space-y-2">
              <SectionLabel>Hero's hand</SectionLabel>
              {res.heroPosition === 'oop' ? (
                <>
                  <Freq label={`Bet ${chips(res.bet)}`} value={res.hero.first} />
                  <Freq label="Call if checked then bet" value={res.hero.second} />
                </>
              ) : (
                <>
                  <Freq label={`Call a ${chips(res.bet)} bet`} value={res.hero.first} />
                  <Freq label={`Bet ${chips(res.bet)} when checked to`} value={res.hero.second} />
                </>
              )}
              <div className="grid grid-cols-2 gap-2 pt-1 text-[12px]">
                <div className="rounded-lg border border-line px-3 py-2">
                  <div className="text-faint">Equilibrium value</div>
                  <div className="font-mono text-text">
                    {chips(Math.round(res.hero.ev * 100) / 100)}
                  </div>
                </div>
                <div className="rounded-lg border border-line px-3 py-2">
                  <div className="text-faint">Check-down value</div>
                  <div className="font-mono text-text">
                    {chips(Math.round(res.hero.checkdownEv * 100) / 100)}
                  </div>
                </div>
              </div>
            </div>
            <div>
              <SectionLabel>Range strategy by hand strength</SectionLabel>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[320px] text-left text-[12px]">
                  <thead className="text-faint">
                    <tr className="border-b border-line">
                      <th className="py-1 font-medium">Strength</th>
                      <th className="py-1 font-medium">OOP bets</th>
                      <th className="py-1 font-medium">IP calls</th>
                      <th className="py-1 font-medium">IP bets</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-muted">
                    {res.buckets.map((b) => (
                      <tr key={b.label} className="border-b border-line/60">
                        <td className="py-1 font-sans text-text">{b.label}</td>
                        {[b.oopBet, b.ipCall, b.ipBet].map((v, i) => (
                          <td key={i} className={cn(Number.isNaN(v) && 'text-faint')}>
                            {Number.isNaN(v) ? '—' : pct(v, 0)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <p className="font-mono text-[11px] text-faint">
              exploitability {pct(res.exploitability, 2)} of pot · {res.iterations} iterations ·{' '}
              {res.combos.hero}×{res.combos.villain} combos · {ms(res.ms)}
            </p>
            <p className="text-[11px] leading-relaxed text-faint">
              Values are chips collected from the current pot. Real games allow more sizes and
              raises; treat this as a study aid, not a complete solution.
            </p>
          </div>
        )}
      </div>
    </Panel>
  );
}
