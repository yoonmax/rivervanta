import { motion, useReducedMotion } from 'motion/react';
import { cn } from '@rivervanta/ui';

/** Stacked win / tie / lose bar. */
export function EquityBar({
  win,
  tie,
  lose,
  className,
}: {
  readonly win: number;
  readonly tie: number;
  readonly lose: number;
  readonly className?: string;
}) {
  const reduce = useReducedMotion();
  const seg = (w: number, color: string, label: string) => (
    <motion.div
      className={cn('h-full', color)}
      initial={false}
      animate={{ width: `${w * 100}%` }}
      transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 220, damping: 30 }}
      aria-label={`${label} ${(w * 100).toFixed(1)}%`}
    />
  );
  return (
    <div
      className={cn('flex h-2 w-full overflow-hidden rounded-full bg-line', className)}
      role="img"
      aria-label="Win, tie and lose probabilities"
    >
      {seg(win, 'bg-success', 'Win')}
      {seg(tie, 'bg-accent-2', 'Tie')}
      {seg(lose, 'bg-error/70', 'Lose')}
    </div>
  );
}

/** Horizontal bar chart (values 0..1). */
export function BarList({
  items,
  format,
}: {
  readonly items: readonly { label: string; value: number; highlight?: boolean; hint?: string }[];
  readonly format: (v: number) => string;
}) {
  const reduce = useReducedMotion();
  const max = Math.max(1e-9, ...items.map((i) => i.value));
  return (
    <ul className="space-y-2">
      {items.map((it) => (
        <li
          key={it.label}
          className="grid grid-cols-[minmax(0,7.5rem)_1fr_auto] items-center gap-3 text-[12px]"
        >
          <span className={cn('truncate', it.highlight ? 'text-text' : 'text-muted')}>
            {it.label}
          </span>
          <div className="h-1.5 overflow-hidden rounded-full bg-line">
            <motion.div
              className={cn('h-full rounded-full', it.highlight ? 'bg-accent' : 'bg-accent/45')}
              initial={false}
              animate={{ width: `${(it.value / max) * 100}%` }}
              transition={
                reduce ? { duration: 0 } : { type: 'spring', stiffness: 200, damping: 28 }
              }
            />
          </div>
          <span className="w-14 text-right font-mono tabular-nums text-text" title={it.hint}>
            {format(it.value)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Line chart with optional ±2 SE band, used for assumption sensitivity. */
export function LineChart({
  points,
  xLabel,
  yLabel,
  marker,
  height = 160,
}: {
  readonly points: readonly { x: number; y: number; se?: number }[];
  readonly xLabel: string;
  readonly yLabel: string;
  readonly marker?: number;
  readonly height?: number;
}) {
  const W = 320;
  const H = height;
  const pad = { l: 34, r: 8, t: 10, b: 24 };
  if (points.length === 0) return null;
  const xs = points.map((p) => p.x);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const X = (x: number) => pad.l + ((x - x0) / Math.max(1e-9, x1 - x0)) * (W - pad.l - pad.r);
  const Y = (y: number) => pad.t + (1 - y) * (H - pad.t - pad.b);
  const d = points
    .map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`)
    .join(' ');
  const band =
    points.some((p) => p.se) &&
    `${points.map((p, i) => `${i ? 'L' : 'M'}${X(p.x)},${Y(Math.min(1, p.y + 2 * (p.se ?? 0)))}`).join(' ')} ${[
      ...points,
    ]
      .reverse()
      .map((p) => `L${X(p.x)},${Y(Math.max(0, p.y - 2 * (p.se ?? 0)))}`)
      .join(' ')} Z`;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full"
      role="img"
      aria-label={`${yLabel} by ${xLabel}`}
    >
      {[0, 0.25, 0.5, 0.75, 1].map((g) => (
        <g key={g}>
          <line x1={pad.l} x2={W - pad.r} y1={Y(g)} y2={Y(g)} stroke="#222B3C" strokeWidth={1} />
          <text
            x={pad.l - 6}
            y={Y(g) + 3}
            textAnchor="end"
            className="fill-faint font-mono text-[9px]"
          >
            {Math.round(g * 100)}
          </text>
        </g>
      ))}
      {marker !== undefined && (
        <line
          x1={pad.l}
          x2={W - pad.r}
          y1={Y(marker)}
          y2={Y(marker)}
          stroke="#F2BC63"
          strokeDasharray="3 3"
          strokeWidth={1}
        />
      )}
      {band && <path d={band} fill="rgba(86,126,244,0.12)" />}
      <path d={d} fill="none" stroke="#567EF4" strokeWidth={2} strokeLinejoin="round" />
      {points.map((p) => (
        <circle key={p.x} cx={X(p.x)} cy={Y(p.y)} r={2.5} fill="#B4CBFF" />
      ))}
      <text x={(W + pad.l) / 2} y={H - 4} textAnchor="middle" className="fill-faint text-[9px]">
        {xLabel}
      </text>
    </svg>
  );
}
