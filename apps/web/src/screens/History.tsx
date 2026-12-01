import { ChevronDown, Download, FileUp, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Panel, SectionLabel, Segmented, cn } from '@rivervanta/ui';
import { PageHeader } from '../components/AppShell';
import { PlayingCard } from '../components/PlayingCard';
import { deleteSession, exportSessionJson, saveSession, type SessionRecord } from '../lib/db';
import { dateTime, downloadText, pct } from '../lib/format';
import { useSessions } from '../lib/hooks';
import { navigate, useSearchParam } from '../lib/router';

const STATUS_TONE = { complete: 'success', partial: 'warning', insufficient: 'default' } as const;
type Filter = 'all' | SessionRecord['kind'];

function SessionDetail({ s }: { readonly s: SessionRecord }) {
  const hand = s.hand;
  return (
    <div className="space-y-4 border-t border-line px-4 py-4">
      {hand ? (
        <>
          <div className="flex flex-wrap gap-6">
            <div>
              <SectionLabel>Board</SectionLabel>
              <div className="mt-2 flex gap-1">
                {hand.board.length ? (
                  hand.board.map((b) => <PlayingCard key={b.slot} card={b.card} size="sm" />)
                ) : (
                  <span className="text-[12px] text-faint">none</span>
                )}
              </div>
            </div>
            {hand.players
              .filter((p) => p.holeCards.some((h) => h.card || h.status === 'face-down'))
              .map((p) => (
                <div key={p.seat}>
                  <SectionLabel>{p.isHero ? 'Hero' : `Seat ${p.seat}`}</SectionLabel>
                  <div className="mt-2 flex gap-1">
                    {p.holeCards.map((h) => (
                      <PlayingCard
                        key={h.slot}
                        card={h.card}
                        faceDown={h.status === 'face-down'}
                        size="sm"
                      />
                    ))}
                  </div>
                </div>
              ))}
          </div>
          <div className="grid gap-x-6 gap-y-1 text-[12px] text-muted sm:grid-cols-2">
            <div>
              Streets: <span className="text-text">{hand.streetsObserved.join(' → ') || '—'}</span>
            </div>
            <div>
              Final pot: <span className="font-mono text-text">{hand.finalPot ?? '—'}</span>
            </div>
            <div>
              Provenance:{' '}
              <span className="text-text">
                {[
                  ...new Set(
                    [...hand.board, ...hand.players.flatMap((p) => p.holeCards)].map(
                      (c) => c.provenance,
                    ),
                  ),
                ].join(', ') || '—'}
              </span>
            </div>
            <div>
              Observations: <span className="font-mono text-text">{s.observations}</span>
            </div>
          </div>
          {hand.missing.length > 0 && (
            <div>
              <SectionLabel>Missing information</SectionLabel>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[12px] text-muted">
                {hand.missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
          {hand.timeline.length > 0 && (
            <details>
              <summary className="cursor-pointer text-[12.5px] text-muted hover:text-text">
                Timeline ({hand.timeline.length} events)
              </summary>
              <ol className="mt-2 max-h-64 space-y-1 overflow-y-auto border-l border-line pl-3 font-mono text-[11.5px]">
                {hand.timeline.map((e, i) => (
                  <li key={i} className="text-muted">
                    <span className="text-faint">
                      {e.mediaTime != null ? `${e.mediaTime.toFixed(2)}s` : `#${i + 1}`}
                    </span>{' '}
                    {e.label} <span className="text-faint">· {e.provenance}</span>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </>
      ) : (
        <p className="text-[12.5px] text-muted">No hand could be reconstructed for this session.</p>
      )}
    </div>
  );
}

export default function HistoryScreen() {
  const focusId = useSearchParam('id');
  const { sessions, reload, error } = useSessions(500);
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<string | null>(focusId);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusId) setOpen(focusId);
  }, [focusId]);

  const shown = (sessions ?? []).filter((s) => filter === 'all' || s.kind === filter);

  const importFile = async (f: File): Promise<void> => {
    try {
      const { parseSessionExport } = await import('../lib/session-import');
      const rec = parseSessionExport(await f.text());
      await saveSession(rec);
      setImportMsg(`Imported "${rec.title}".`);
      reload();
    } catch (e) {
      setImportMsg(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div>
      <PageHeader
        title="Hand History"
        description="Completed analyses and simulation sessions stored in this browser (IndexedDB). Export or delete them at any time."
        actions={
          <>
            <input
              ref={inputRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              aria-label="Import session file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importFile(f);
                e.target.value = '';
              }}
            />
            <Button
              variant="secondary"
              icon={<FileUp size={16} />}
              onClick={() => inputRef.current?.click()}
            >
              Import
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented<Filter>
          label="Filter sessions"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'recording', label: 'Recordings' },
            { value: 'camera', label: 'Camera' },
            { value: 'simulation', label: 'Simulation' },
            { value: 'demo', label: 'Demo' },
          ]}
        />
        {importMsg && <span className="text-[12.5px] text-muted">{importMsg}</span>}
      </div>
      {error && <p className="text-error">{error}</p>}
      {sessions === null ? (
        <div className="h-32 animate-pulse rounded-2xl bg-bg-2/60" />
      ) : shown.length === 0 ? (
        <Panel className="px-6 py-12 text-center">
          <p className="text-[13.5px] text-muted">
            No sessions {filter !== 'all' ? `of type "${filter}" ` : ''}yet.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => navigate('/analyzer?demo=1')}>
              Run demo
            </Button>
            <Button size="sm" variant="secondary" onClick={() => navigate('/lab')}>
              Open Simulation Lab
            </Button>
          </div>
        </Panel>
      ) : (
        <ul className="space-y-2">
          {shown.map((s) => (
            <li key={s.id}>
              <Panel className={cn(open === s.id && 'border-line-strong')}>
                <div className="flex items-center gap-3 px-4 py-3">
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    aria-expanded={open === s.id}
                    onClick={() => setOpen((o) => (o === s.id ? null : s.id))}
                  >
                    <ChevronDown
                      size={16}
                      className={cn(
                        'shrink-0 text-faint transition-transform',
                        open === s.id && 'rotate-180',
                      )}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-[13.5px] text-text">{s.title}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11.5px] text-faint">
                        <span>{dateTime(s.createdAt)}</span>
                        <span>{s.kind}</span>
                        <span>{s.variant.toUpperCase()}</span>
                        {s.recognizedCards.length > 0 && (
                          <span className="font-mono text-muted">
                            {s.recognizedCards.slice(0, 7).join(' ')}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                  <div className="hidden shrink-0 items-center gap-2 sm:flex">
                    {s.meanConfidence !== null && (
                      <span className="font-mono text-[11px] text-muted">
                        conf {pct(s.meanConfidence, 0)}
                      </span>
                    )}
                    <Badge tone={STATUS_TONE[s.status]}>{s.status}</Badge>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Export ${s.title}`}
                    onClick={() =>
                      downloadText(`rivervanta-session-${s.id}.json`, exportSessionJson(s))
                    }
                  >
                    <Download size={15} />
                  </Button>
                  {confirmDelete === s.id ? (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() =>
                        void deleteSession(s.id).then(() => {
                          setConfirmDelete(null);
                          reload();
                        })
                      }
                    >
                      Confirm
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete ${s.title}`}
                      onClick={() => setConfirmDelete(s.id)}
                    >
                      <Trash2 size={15} />
                    </Button>
                  )}
                </div>
                {open === s.id && <SessionDetail s={s} />}
              </Panel>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
