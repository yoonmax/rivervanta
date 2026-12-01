import { memo } from 'react';
import type { Card } from '@rivervanta/shared';
import { cardBackPrimitives, cardPrimitives, type Primitive } from '@rivervanta/vision';
import { cn } from '@rivervanta/ui';
import { cardLabel } from '../lib/format';

function toSvg(p: Primitive, i: number) {
  switch (p.t) {
    case 'rect':
      return <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} rx={p.r} fill={p.fill} />;
    case 'rectStroke':
      return (
        <rect
          key={i}
          x={p.x}
          y={p.y}
          width={p.w}
          height={p.h}
          rx={p.r}
          fill="none"
          stroke={p.color}
          strokeWidth={p.width}
        />
      );
    case 'circle':
      return <circle key={i} cx={p.cx} cy={p.cy} r={p.r} fill={p.fill} />;
    case 'poly':
      return <polygon key={i} points={p.pts.join(' ')} fill={p.fill} />;
    case 'stroke':
      return (
        <polyline
          key={i}
          points={p.pts.join(' ')}
          fill="none"
          stroke={p.color}
          strokeWidth={p.width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    default:
      return null;
  }
}

export type CardSize = 'xs' | 'sm' | 'md' | 'lg';
const widths: Record<CardSize, string> = { xs: 'w-7', sm: 'w-10', md: 'w-14', lg: 'w-[72px]' };

/** Renders a card with the exact geometry the recogniser is built around. */
export const PlayingCard = memo(function PlayingCard({
  card,
  size = 'md',
  faceDown = false,
  dim = false,
  highlight = false,
  className,
}: {
  readonly card: Card | null;
  readonly size?: CardSize;
  readonly faceDown?: boolean;
  readonly dim?: boolean;
  readonly highlight?: boolean;
  readonly className?: string;
}) {
  const label = faceDown ? 'Face-down card' : card ? cardLabel(card) : 'Unknown card';
  if (!card && !faceDown) {
    return (
      <div
        role="img"
        aria-label={label}
        className={cn(
          'grid aspect-[5/7] place-items-center rounded-[7px] border border-dashed border-line-strong bg-bg/60 font-mono text-xs text-faint',
          widths[size],
          className,
        )}
      >
        ?
      </div>
    );
  }
  const prims = faceDown ? cardBackPrimitives(0, 0, 1) : cardPrimitives(card!, 0, 0, 1);
  return (
    <svg
      viewBox="0 0 100 140"
      role="img"
      aria-label={label}
      className={cn(
        'h-auto shrink-0 drop-shadow-[0_2px_6px_rgba(0,0,0,0.35)] transition-[opacity,transform] duration-200',
        widths[size],
        dim && 'opacity-35',
        highlight && 'ring-2 ring-accent ring-offset-2 ring-offset-bg rounded-[8px]',
        className,
      )}
    >
      {prims.map(toSvg)}
    </svg>
  );
});

export function CardSlot({
  children,
  label,
  className,
}: {
  readonly children: React.ReactNode;
  readonly label?: string;
  readonly className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center gap-1', className)}>
      {children}
      {label && <span className="font-mono text-[10px] text-faint">{label}</span>}
    </div>
  );
}
