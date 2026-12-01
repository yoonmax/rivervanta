import {
  ArrowRight,
  Cpu,
  FilmIcon,
  FlaskConical,
  HardDrive,
  PlayCircle,
  ScanLine,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { motion } from 'motion/react';
import { Badge, Button, Logo, Panel, PanelHeader, StatusDot, Wordmark } from '@rivervanta/ui';
import { InstallCard } from '../components/InstallCard';
import { Link, navigate } from '../lib/router';
import { useSessions } from '../lib/hooks';
import { usePwa } from '../lib/pwa';
import { useSettings } from '../lib/settings';
import { dateTime, pct } from '../lib/format';

const STATUS_TONE = { complete: 'success', partial: 'warning', insufficient: 'default' } as const;

function ActionCard({
  href,
  icon,
  title,
  body,
  primary = false,
}: {
  readonly href: string;
  readonly icon: React.ReactNode;
  readonly title: string;
  readonly body: string;
  readonly primary?: boolean;
}) {
  return (
    <Link
      href={href}
      className={
        'group relative flex min-h-[104px] flex-col justify-between overflow-hidden rounded-[var(--radius-card)] border p-4 transition-colors ' +
        (primary
          ? 'border-accent/50 bg-gradient-to-b from-accent/15 to-accent/5 hover:border-accent'
          : 'border-line bg-bg-2/70 hover:border-line-strong hover:bg-surface/60')
      }
    >
      <div className="flex items-center justify-between">
        <span className={primary ? 'text-accent-2' : 'text-muted group-hover:text-text'}>
          {icon}
        </span>
        <ArrowRight
          size={16}
          className="text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-text"
        />
      </div>
      <div className="mt-4">
        <div className="text-[14px] font-medium text-text">{title}</div>
        <div className="mt-0.5 text-[12.5px] leading-snug text-muted">{body}</div>
      </div>
    </Link>
  );
}

export function Home() {
  const { sessions } = useSessions(5);
  const { online, swRegistered, offlineReady } = usePwa();
  const classifier = useSettings((s) => s.classifier);
  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl border border-line bg-bg-2/60 px-5 py-7 sm:px-8 sm:py-9">
        <div className="rv-grid-bg pointer-events-none absolute inset-0" aria-hidden />
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="relative"
        >
          <div className="flex items-center gap-3">
            <Logo size={40} />
            <Wordmark height={24} className="text-text" />
          </div>
          <p className="mt-4 text-[17px] font-medium tracking-[-0.015em] text-text sm:text-[19px]">
            A new dimension of poker intelligence.
          </p>
          <p className="mt-2 max-w-xl text-[13.5px] leading-relaxed text-muted">
            Point a second device at a poker display. RiverVanta finds the screen, reads cards and
            numbers with on-device computer vision, tracks the hand over time, and analyses it with
            exact probability.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Badge tone="accent">On-device processing</Badge>
            <Badge>No accounts · no tracking</Badge>
            <Badge>Live analysis only in the controlled simulator</Badge>
          </div>
        </motion.div>
      </section>

      <section className="grid gap-3 sm:grid-cols-3" aria-label="Primary actions">
        <ActionCard
          primary
          href="/scanner"
          icon={<ScanLine size={20} />}
          title="Start Scanner"
          body="Live camera recognition with diagnostics and calibration."
        />
        <ActionCard
          href="/analyzer"
          icon={<FilmIcon size={20} />}
          title="Import Recording"
          body="Analyse images or videos frame by frame, locally."
        />
        <ActionCard
          href="/lab"
          icon={<FlaskConical size={20} />}
          title="Simulation Lab"
          body="Controlled Hold'em sandbox with exact equity and EV."
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel>
          <PanelHeader
            title="Recent sessions"
            meta={
              <Link href="/history" className="hover:text-text">
                View all
              </Link>
            }
          />
          {sessions && sessions.length > 0 ? (
            <ul className="divide-y divide-line">
              {sessions.map((s) => (
                <li key={s.id}>
                  <Link
                    href={`/history?id=${encodeURIComponent(s.id)}`}
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface/40"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[13px] text-text">{s.title}</div>
                      <div className="mt-0.5 text-[11.5px] text-faint">
                        {dateTime(s.createdAt)} · {s.kind} · {s.variant.toUpperCase()}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {s.meanConfidence !== null && (
                        <span className="font-mono text-[11px] text-muted">
                          {pct(s.meanConfidence, 0)}
                        </span>
                      )}
                      <Badge tone={STATUS_TONE[s.status]}>{s.status}</Badge>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-4 py-8 text-center">
              <p className="text-[13px] text-muted">No sessions yet.</p>
              <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                icon={<PlayCircle size={15} />}
                onClick={() => navigate('/analyzer?demo=1')}
              >
                Run the synthetic demo
              </Button>
            </div>
          )}
        </Panel>

        <div className="space-y-4">
          <Panel>
            <PanelHeader title="Local processing" />
            <ul className="space-y-2.5 px-4 py-3.5 text-[12.5px]">
              <li className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-muted">
                  <Cpu size={14} /> Recognition
                </span>
                <span className="flex items-center gap-2 text-text">
                  <StatusDot tone="ok" />{' '}
                  {classifier === 'onnx' ? 'Learned CNN (ONNX/WASM)' : 'Classical CV (Web Worker)'}
                </span>
              </li>
              <li className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-muted">
                  <ShieldCheck size={14} /> Data leaves device
                </span>
                <span className="text-text">Never</span>
              </li>
              <li className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-muted">
                  <HardDrive size={14} /> Offline shell
                </span>
                <span className="flex items-center gap-2 text-text">
                  <StatusDot tone={swRegistered ? 'ok' : 'idle'} />{' '}
                  {offlineReady ? 'Cached' : swRegistered ? 'Active' : 'Not registered'}
                </span>
              </li>
              <li className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-muted">
                  {online ? <Wifi size={14} /> : <WifiOff size={14} />} Network
                </span>
                <span className="text-text">{online ? 'Online' : 'Offline'}</span>
              </li>
            </ul>
          </Panel>
          <InstallCard compact />
        </div>
      </div>

      <p className="max-w-3xl text-[12px] leading-relaxed text-faint">
        RiverVanta is a research and education tool. It does not connect to poker platforms, read
        their data, automate play, or handle real money. Third-party footage is supported for
        recognition research and retrospective review only.{' '}
        <Link
          href="/settings#privacy"
          className="text-muted underline decoration-line underline-offset-2 hover:text-text"
        >
          Privacy & scope
        </Link>
      </p>
    </div>
  );
}
