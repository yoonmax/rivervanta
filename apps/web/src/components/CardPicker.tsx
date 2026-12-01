import { CARD_RANKS, CARD_SUITS, cardToInt, SUIT_SYMBOLS, type Card } from '@rivervanta/shared';
import { cn } from '@rivervanta/ui';
import { Sheet } from './Sheet';

const SUIT_COLOR = {
  s: 'text-[#C9D3E6]',
  h: 'text-[#EF6F86]',
  d: 'text-[#6F94FF]',
  c: 'text-[#42D6A4]',
} as const;

export function CardPicker({
  open,
  onOpenChange,
  used,
  onPick,
  onClear,
  title = 'Select a card',
}: {
  readonly open: boolean;
  readonly onOpenChange: (o: boolean) => void;
  readonly used: ReadonlySet<number>;
  readonly onPick: (card: Card) => void;
  readonly onClear?: () => void;
  readonly title?: string;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description="Cards already in use are disabled to prevent duplicates."
    >
      <div className="grid gap-1.5" style={{ gridTemplateColumns: 'repeat(13, minmax(0, 1fr))' }}>
        {CARD_SUITS.map((suit) =>
          [...CARD_RANKS].reverse().map((rank) => {
            const card = { rank, suit };
            const disabled = used.has(cardToInt(card));
            return (
              <button
                key={`${rank}${suit}`}
                type="button"
                disabled={disabled}
                onClick={() => {
                  onPick(card);
                  onOpenChange(false);
                }}
                aria-label={`${rank}${suit}`}
                className={cn(
                  'flex aspect-[5/7] min-h-11 flex-col items-center justify-center rounded-md border border-line bg-surface text-[13px] font-semibold leading-none transition-colors hover:border-accent sm:text-sm',
                  SUIT_COLOR[suit],
                  disabled && 'cursor-not-allowed opacity-20 hover:border-line',
                )}
              >
                <span className="font-mono">{rank === 'T' ? '10' : rank}</span>
                <span className="mt-0.5 text-[11px]">{SUIT_SYMBOLS[suit]}</span>
              </button>
            );
          }),
        )}
      </div>
      {onClear && (
        <button
          type="button"
          onClick={() => {
            onClear();
            onOpenChange(false);
          }}
          className="mt-4 h-11 w-full rounded-xl border border-line text-sm text-muted hover:text-text"
        >
          Clear this slot
        </button>
      )}
    </Sheet>
  );
}
