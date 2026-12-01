import type {
  CardObservation,
  RecognitionResult,
  TableObservation,
  ValidationIssue,
} from '@rivervanta/shared';
import { Badge, ConfidenceMeter, SectionLabel, cn } from '@rivervanta/ui';
import { AlertTriangle, Info, XCircle } from 'lucide-react';
import { PlayingCard } from './PlayingCard';
import { chips } from '../lib/format';

const STATUS_COPY: Record<
  RecognitionResult['status'],
  { label: string; tone: 'success' | 'warning' | 'error' | 'default' | 'accent' }
> = {
  ok: { label: 'Recognised', tone: 'success' },
  'low-confidence': { label: 'Low confidence', tone: 'warning' },
  'no-scene': { label: 'No calibrated display', tone: 'default' },
  unsupported: { label: 'Unsupported input', tone: 'error' },
  error: { label: 'Error', tone: 'error' },
};

export function StatusBadge({ status }: { readonly status: RecognitionResult['status'] }) {
  const s = STATUS_COPY[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

function CardObs({
  obs,
  size = 'sm',
}: {
  readonly obs: CardObservation;
  readonly size?: 'xs' | 'sm' | 'md';
}) {
  if (obs.status === 'not-visible')
    return (
      <div
        className={cn(
          'aspect-[5/7] rounded-[7px] border border-line/60',
          size === 'xs' ? 'w-7' : size === 'sm' ? 'w-10' : 'w-14',
        )}
        aria-label="Empty slot"
      />
    );
  return (
    <div className="flex flex-col items-center gap-1">
      <PlayingCard card={obs.card} faceDown={obs.status === 'face-down'} size={size} />
      {obs.status !== 'face-down' && (
        <ConfidenceMeter
          score={obs.confidence.score}
          level={obs.confidence.level}
          showValue={false}
          className="w-full"
        />
      )}
    </div>
  );
}

export function IssueList({ issues }: { readonly issues: readonly ValidationIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="space-y-1.5">
      {issues.map((i, k) => (
        <li key={k} className="flex gap-2 text-[12px] leading-snug text-muted">
          {i.severity === 'error' ? (
            <XCircle size={14} className="mt-px shrink-0 text-error" />
          ) : i.severity === 'warning' ? (
            <AlertTriangle size={14} className="mt-px shrink-0 text-warning" />
          ) : (
            <Info size={14} className="mt-px shrink-0 text-accent-2" />
          )}
          <span>{i.message}</span>
        </li>
      ))}
    </ul>
  );
}

export function TableSummary({
  table,
  compact = false,
  inferred = false,
}: {
  readonly table: TableObservation;
  readonly compact?: boolean;
  /** Third-party layout: positions are inferred and seats are unknown. */
  readonly inferred?: boolean;
}) {
  const hero = table.players.find((p) => p.isHero);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div>
          <SectionLabel>Board · {table.street.value}</SectionLabel>
          <div className="mt-2 flex gap-1.5">
            {table.board.map((b) => (
              <CardObs key={b.slot} obs={b} size={compact ? 'xs' : 'sm'} />
            ))}
          </div>
        </div>
        {hero && (
          <div>
            <SectionLabel>Hero</SectionLabel>
            <div className="mt-2 flex gap-1.5">
              {hero.holeCards.map((h) => (
                <CardObs key={h.slot} obs={h} size={compact ? 'xs' : 'sm'} />
              ))}
            </div>
          </div>
        )}
        <div>
          <SectionLabel>Pot</SectionLabel>
          <div className="mt-2 font-mono text-lg tabular-nums text-text">
            {table.pot?.value != null ? chips(table.pot.value) : '—'}
          </div>
          {table.pot && (
            <ConfidenceMeter
              score={table.pot.confidence.score}
              level={table.pot.confidence.level}
              className="w-20"
            />
          )}
        </div>
      </div>
      {!inferred && (
        <div>
          <SectionLabel>Seats</SectionLabel>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {table.players.map((p) => (
              <div
                key={p.seat}
                className={cn(
                  'flex items-center justify-between gap-2 rounded-lg border border-line bg-bg/40 px-2.5 py-2',
                  p.status === 'empty' && 'opacity-40',
                )}
              >
                <div className="min-w-0">
                  <div className="text-[11px] text-faint">
                    {p.isHero ? 'Hero' : `Seat ${p.seat}`}
                  </div>
                  <div className="truncate text-[12px] text-text">{p.status}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  {p.holeCards.filter((h) => h.status !== 'not-visible').length > 0 &&
                    !p.isHero && (
                      <div className="flex gap-0.5">
                        {p.holeCards.map((h) =>
                          h.status === 'not-visible' ? null : (
                            <PlayingCard
                              key={h.slot}
                              card={h.card}
                              faceDown={h.status === 'face-down'}
                              size="xs"
                            />
                          ),
                        )}
                      </div>
                    )}
                  <div className="text-right font-mono text-[12px] tabular-nums text-muted">
                    {p.stack?.value != null ? chips(p.stack.value) : '—'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-1.5 text-[11px]">
        {inferred ? (
          <Badge tone="warning">Third-party layout · positions inferred</Badge>
        ) : (
          <Badge tone={table.variant.value === 'unknown' ? 'default' : 'accent'}>
            {table.variant.value === 'nlhe'
              ? "No-Limit Hold'em"
              : table.variant.value === 'unknown'
                ? 'Variant not verified'
                : table.variant.value.toUpperCase()}
            {table.variant.provenance === 'inferred' ? ' · from display signature' : ''}
          </Badge>
        )}
      </div>
    </div>
  );
}
