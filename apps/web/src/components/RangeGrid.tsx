import { useMemo } from 'react';
import { gridClass, parseRange, type HandClass } from '@rivervanta/poker';
import { cn } from '@rivervanta/ui';

/** 13 × 13 starting-hand grid; suited above the diagonal, offsuit below. */
export function RangeGrid({
  range,
  onToggle,
  compact = false,
}: {
  readonly range: string;
  readonly onToggle?: (cls: HandClass) => void;
  readonly compact?: boolean;
}) {
  const selected = useMemo(() => {
    try {
      return parseRange(range).classes;
    } catch {
      return new Map<string, number>();
    }
  }, [range]);
  return (
    <div
      className="grid gap-px overflow-hidden rounded-lg border border-line bg-line"
      style={{ gridTemplateColumns: 'repeat(13, minmax(0, 1fr))' }}
      role="grid"
      aria-label="Range grid"
    >
      {Array.from({ length: 169 }, (_, i) => {
        const cls = gridClass(Math.floor(i / 13), i % 13);
        const w = selected.get(cls) ?? 0;
        return (
          <button
            key={cls}
            type="button"
            role="gridcell"
            aria-pressed={w > 0}
            disabled={!onToggle}
            onClick={() => onToggle?.(cls)}
            title={cls}
            className={cn(
              'aspect-square min-w-0 font-mono leading-none transition-colors',
              compact ? 'text-[7px]' : 'text-[8px] sm:text-[10px]',
              w > 0
                ? 'bg-accent/80 text-white'
                : cls.length === 2
                  ? 'bg-surface-2 text-faint'
                  : 'bg-bg-2 text-faint',
              onToggle && 'hover:bg-accent/50',
            )}
            style={w > 0 && w < 1 ? { opacity: 0.4 + 0.6 * w } : undefined}
          >
            {compact ? '' : cls.replace(/[so]$/, '')}
          </button>
        );
      })}
    </div>
  );
}
